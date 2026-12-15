import { useState, useEffect, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { debugLog } from "../utils/debugLogger";

const PDF_SOURCE_EXTENSION = /\.(?:tex|sty|cls|bib|dtx|ins)$/i;

const toPdfPath = (path: string) =>
  PDF_SOURCE_EXTENSION.test(path)
    ? path.replace(PDF_SOURCE_EXTENSION, ".pdf")
    : null;

/** Local marker URL: the viewer renders through pdfium with the file path. */
export const localPdfUrl = (path: string) => `datatex-local-pdf:${path}`;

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
  const [syncTexCoords, setSyncTexCoords] = useState<{
    page: number;
    x: number;
    y: number;
    requestId?: number;
  } | null>(null);
  const syncTexRequestIdRef = useRef(0);

  // Object URLs are revoked only after React has committed their replacement.
  // This keeps the current document visible while a freshly compiled PDF is
  // being read, without leaking the previous Blob URL.
  useEffect(() => {
    if (!loadedPdf || !loadedPdf.url.startsWith("blob:")) return;
    return () => URL.revokeObjectURL(loadedPdf.url);
  }, [loadedPdf]);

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
      // The derived pdfUrl already hides a PDF owned by another tab before
      // this effect runs. Dropping it here releases its Blob after commit.
      setLoadedPdf((current) =>
        current?.path === pdfPath ? current : null,
      );

      try {
        // Only check that the file exists and is non-empty. The viewer opens
        // the path directly in pdfium, so reading the whole PDF into a Blob
        // here would duplicate the native read.
        const { stat } = await import("@tauri-apps/plugin-fs");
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

        setLoadedPdf({ path: pdfPath, url: localPdfUrl(pdfPath) });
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

  const handleSyncTexForward = useCallback(
    async (line: number, column: number) => {
      if (!activeTab || !activeTab.id || !isTexFile) return;

      try {
        const texPath = activeTab.id;
        const pdfPath = toPdfPath(texPath);
        if (!pdfPath) return;
        const lastSlash = texPath.lastIndexOf(
          texPath.includes("\\") ? "\\" : "/",
        );
        const cwd = texPath.substring(0, lastSlash);

        // Check if PDF file actually exists on disk
        const { exists } = await import("@tauri-apps/plugin-fs");
        const pdfExists = await exists(pdfPath);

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

        // Validate regex matches
        const pageMatch = result.match(/Page:(\d+)/);
        const xMatch = result.match(/x:([\d\.]+)/);
        const yMatch = result.match(/y:([\d\.]+)/);

        if (pageMatch) {
          const page = parseInt(pageMatch[1], 10);
          const x = xMatch ? parseFloat(xMatch[1]) : 0;
          const y = yMatch ? parseFloat(yMatch[1]) : 0;

          if (isNaN(page) || page < 1) {
            setCompileError("SyncTeX returned invalid page number.");
            return;
          }

          setSyncTexCoords({
            page,
            x,
            y,
            requestId: ++syncTexRequestIdRef.current,
          });
          onRequirePanelOpen?.();
        } else {
          setCompileError(
            "SyncTeX forward sync failed. Make sure you compiled with -synctex=1 flag.",
          );
        }
      } catch (e) {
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
    [activeTab?.id, isTexFile, setCompileError, onRequirePanelOpen],
  );

  const handleSyncTexInverse = useCallback(
    async (
      page: number,
      x: number,
      y: number,
    ): Promise<{ file: string; line: number } | null> => {
      if (!activeTab || !activeTab.id || !isTexFile) return null;

      try {
        const texPath = activeTab.id;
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
        const lineMatch = result.match(/Line:(\d+)/);
        const fileMatch = result.match(/^\s*(?:Input|File):(.+)$/m);

        if (lineMatch && fileMatch) {
          // synctex emits paths with `/./` segments (e.g. `dir/./main.tex`).
          // Collapse them so the path matches the open tab id.
          const file = fileMatch[1]
            .trim()
            .replace(/(^|\/)\.\//g, "$1");
          return {
            line: parseInt(lineMatch[1], 10),
            file,
          };
        }
        return null;
      } catch (e) {
        console.error("SyncTeX Inverse Failed:", e);
        return null;
      }
    },
    [activeTab?.id, isTexFile],
  );

  return {
    pdfPath: expectedPdfPath,
    pdfUrl,
    pdfLoading,
    syncTexCoords,
    setSyncTexCoords,
    handleSyncTexForward,
    handleSyncTexInverse,
  };
}
