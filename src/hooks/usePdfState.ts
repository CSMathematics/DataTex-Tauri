import { useState, useEffect, useCallback, useRef, useLayoutEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { exists, stat } from "@tauri-apps/plugin-fs";
import { debugLog } from "../utils/debugLogger";

const PDF_SOURCE_EXTENSION = /\.(?:tex|sty|cls|bib|dtx|ins)$/i;

function syncSourcePath(input: string, cwd: string) {
  const path = input.replace(/\\/g, "/");
  const absolute = /^(?:\/|[a-z]:\/)/i.test(path) ? path : `${cwd.replace(/\\/g, "/")}/${path}`;
  const root = absolute.match(/^(?:[a-z]:\/|\/\/|\/)/i)?.[0] ?? "";
  const parts: string[] = [];
  for (const part of absolute.slice(root.length).split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return root + parts.join("/");
}

const toPdfPath = (path: string) =>
  PDF_SOURCE_EXTENSION.test(path)
    ? path.replace(PDF_SOURCE_EXTENSION, ".pdf")
    : null;

/** The marker identifies an editor revision. PDFium always receives the raw path. */
export const localPdfUrl = (path: string, revision = 0) =>
  `datatex-local-pdf:${revision}:${path}`;

interface UsePdfStateOptions {
  activeTab: any;
  isTexFile: boolean;
  pdfRefreshTrigger: number;
  setCompileError: (error: string | null) => void;
  onRequirePanelOpen?: () => void;
}

interface UsePdfStateReturn {
  pdfPath: string | null;
  pdfUrl: string | null;
  pdfLoading: boolean;
  syncTexCoords: {
    page: number;
    x: number;
    y: number;
    requestId?: number;
  } | null;
  setSyncTexCoords: React.Dispatch<
    React.SetStateAction<{
      page: number;
      x: number;
      y: number;
      requestId?: number;
    } | null>
  >;
  handleSyncTexForward: (line: number, column: number) => Promise<void>;
  handleSyncTexInverse: (
    page: number,
    x: number,
    y: number,
  ) => Promise<{ file: string; line: number } | null>;
}

export function usePdfState({
  activeTab,
  isTexFile,
  pdfRefreshTrigger,
  setCompileError,
  onRequirePanelOpen,
}: UsePdfStateOptions): UsePdfStateReturn {
  const expectedPdfPath =
    activeTab?.id && isTexFile
      ? toPdfPath(activeTab.id)
      : null;
  const [loadedPdf, setLoadedPdf] = useState<{
    path: string;
    url: string;
  } | null>(null);
  const loadedPdfRef = useRef(loadedPdf);
  loadedPdfRef.current = loadedPdf;
  const [pdfLoadStatus, setPdfLoadStatus] = useState<{
    path: string;
    version: number;
    status: "loading" | "settled";
  } | null>(null);
  const pdfUrl =
    expectedPdfPath && loadedPdf?.path === expectedPdfPath
      ? loadedPdf.url
      : null;
  const pdfLoading =
    expectedPdfPath !== null &&
    (!pdfLoadStatus ||
      pdfLoadStatus.path !== expectedPdfPath ||
      pdfLoadStatus.version !== pdfRefreshTrigger ||
      pdfLoadStatus.status === "loading");
  useEffect(() => {
    let cancelled = false;

    const loadPdf = async () => {
      if (!expectedPdfPath) {
        setPdfLoadStatus(null);
        setLoadedPdf(null);
        return;
      }

      const pdfPath = expectedPdfPath;
      const isSamePathRefresh = loadedPdfRef.current?.path === pdfPath;
      setPdfLoadStatus({
        path: pdfPath,
        version: pdfRefreshTrigger,
        status: "loading",
      });
      // Keep the current revision mounted while the compiler replaces the file.
      setLoadedPdf((current) =>
        current?.path === pdfPath ? current : null,
      );

      try {
        // Only check that the file exists and is non-empty. The viewer opens
        // the path directly in pdfium, so reading the whole PDF into a Blob
        // here would duplicate the native read.
        const retryDelays = [0, 40, 80, 160, 240];
        let ready = false;
        let readError: unknown;

        for (const delay of retryDelays) {
          if (delay > 0) {
            await new Promise((resolve) => setTimeout(resolve, delay));
          }
          if (cancelled) return;

          try {
            const info = await stat(pdfPath);
            if (!info.isFile) {
              throw new Error("The generated PDF path is not a file.");
            }
            if (info.size <= 0) {
              throw new Error("The generated PDF is empty.");
            }
            ready = true;
            break;
          } catch (error) {
            readError = error;
          }
        }

        if (!ready) throw readError;
        if (cancelled) return;

        setLoadedPdf({ path: pdfPath, url: localPdfUrl(pdfPath, pdfRefreshTrigger) });
      } catch (e) {
        // Missing PDFs are expected before the first compilation. Reading
        // directly avoids a separate `exists` IPC round-trip on every load.
        // A transient post-compile read failure must not destroy a still valid
        // canvas. New paths have no stale document to preserve.
        if (!cancelled) {
          debugLog("warn", "PDF_STATE", "pdf-load-failed", {
            path: pdfPath,
            refresh: isSamePathRefresh,
            error: e,
          });
        }
        if (!cancelled && !isSamePathRefresh) setLoadedPdf(null);
      } finally {
        if (!cancelled) {
          setPdfLoadStatus({
            path: pdfPath,
            version: pdfRefreshTrigger,
            status: "settled",
          });
        }
      }
    };
    void loadPdf();
    return () => {
      cancelled = true;
    };
  }, [
    expectedPdfPath,
    pdfRefreshTrigger,
  ]);

  const sync = usePdfSync(
    isTexFile ? activeTab?.id : null, pdfRefreshTrigger, loadedPdfRef,
    setCompileError, onRequirePanelOpen,
  );
  return { pdfPath: expectedPdfPath, pdfUrl, pdfLoading, ...sync };
}

/** A native preview is already validated and needs no filesystem polling. */
export function usePdfSync(
  texPath: string | null,
  revision: number,
  loaded: React.RefObject<{ path: string } | null> | null,
  setCompileError: UsePdfStateOptions["setCompileError"],
  onRequirePanelOpen?: () => void,
) {
  const [syncTexCoords, setSyncTexCoords] = useState<UsePdfStateReturn["syncTexCoords"]>(null);
  const syncTexRequestIdRef = useRef(0);
  useLayoutEffect(() => {
    setSyncTexCoords(null);
    return () => { syncTexRequestIdRef.current++; };
  }, [texPath, revision]);

  const handleSyncTexForward = useCallback(
    async (line: number, column: number) => {
      if (!texPath) return;
      const requestId = ++syncTexRequestIdRef.current;

      try {
        const pdfPath = toPdfPath(texPath);
        if (!pdfPath) return;
        const lastSlash = texPath.lastIndexOf(
          texPath.includes("\\") ? "\\" : "/",
        );
        const cwd = texPath.substring(0, lastSlash);

        const pdfExists = !loaded || loaded.current?.path === pdfPath || await exists(pdfPath);
        if (requestId !== syncTexRequestIdRef.current) return;

        if (!pdfExists) {
          setCompileError(
            "PDF not available. Please compile your document first.",
          );
          return;
        }

        const args = [
          "view",
          "-i",
          `${line}:${column}:${texPath}`,
          "-o",
          pdfPath,
        ];

        const result = await invoke<string>("run_synctex_command", {
          args,
          cwd,
        });

        if (requestId !== syncTexRequestIdRef.current) return;
        // Never combine coordinates from different SyncTeX result blocks.
        const block = result.split(/^\s*Page:\s*/m)[1] ?? "";
        const page = Number(block.match(/^\d+/)?.[0]);
        const x = Number(block.match(/^\s*x:\s*([^\s]+)/m)?.[1]);
        const y = Number(block.match(/^\s*y:\s*([^\s]+)/m)?.[1]);
        if (Number.isInteger(page) && page >= 1 && Number.isFinite(x) && Number.isFinite(y)) {
          setSyncTexCoords({ page, x, y, requestId });
          onRequirePanelOpen?.();
        } else {
          setCompileError(
            "SyncTeX forward sync failed. Make sure you compiled with -synctex=1 flag.",
          );
        }
      } catch (e) {
        if (requestId !== syncTexRequestIdRef.current) return;
        console.error("SyncTeX Forward Failed:", e);
        const errorMsg = String(e);
        if (errorMsg.includes("synctex.gz")) {
          setCompileError(
            "SyncTeX file not found. Please recompile your document with SyncTeX enabled.",
          );
        } else {
          setCompileError("SyncTeX forward search failed: " + errorMsg);
        }
      }
    },
    [texPath, loaded, setCompileError, onRequirePanelOpen],
  );

  const handleSyncTexInverse = useCallback(
    async (
      page: number,
      x: number,
      y: number,
    ): Promise<{ file: string; line: number } | null> => {
      if (!texPath) return null;
      const requestId = ++syncTexRequestIdRef.current;

      try {
        const pdfPath = toPdfPath(texPath);
        if (!pdfPath) return null;
        const lastSlash = texPath.lastIndexOf(
          texPath.includes("\\") ? "\\" : "/",
        );
        const cwd = texPath.substring(0, lastSlash);

        // synctex edit -o page:x:y:file.pdf
        const args = ["edit", "-o", `${page}:${x}:${y}:${pdfPath}`];

        const result = await invoke<string>("run_synctex_command", {
          args,
          cwd,
        });

        // Output format (synctex prints `Input:`, some builds `File:`):
        // Line:10
        // Input:/path/to/file.tex
        if (requestId !== syncTexRequestIdRef.current) return null;
        const line = Number(result.match(/^\s*Line:\s*(\d+)/m)?.[1]);
        const file = result.match(/^\s*(?:Input|File):(.+)$/m)?.[1].trim();
        if (file && Number.isInteger(line) && line > 0) {
          return { line, file: syncSourcePath(file, cwd) };
        }
        return null;
      } catch (e) {
        console.error("SyncTeX Inverse Failed:", e);
        return null;
      }
    },
    [texPath],
  );

  return {
    syncTexCoords,
    setSyncTexCoords,
    handleSyncTexForward,
    handleSyncTexInverse,
  };
}
