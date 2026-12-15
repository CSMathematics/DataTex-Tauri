import { useState, useEffect, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useDatabaseStore } from "../stores/databaseStore";
import { useSettingsStore } from "../stores/settingsStore";
import { parseLatexLog, LogEntry } from "../utils/logParser";
import { latexEngineName, resolveLatexEngine } from "../data/preambles";

const PDF_SOURCE_EXTENSION = /\.(?:tex|sty|cls|bib|dtx|ins)$/i;

interface UsePdfAutoRefreshOptions {
  /** Source file of the most recent compilation (a ref, read once). */
  targetPath: React.MutableRefObject<string | null>;
  /** Called when the compiled PDF has been rebuilt on disk. */
  onPdfChanged: (sourcePath: string) => void;
  /** When false, nothing is watched and the viewer is never reloaded. */
  enabled: boolean;
}

/**
 * Reloads the compiled PDF as soon as it is rewritten on disk, i.e. the moment
 * the compiler finishes, even before the compile command returns. Supports a
 * Tauri backend that watches the file (`watch_compiled_pdf_cmd` emitting
 * "compiled-pdf-changed") and falls back to polling the PDF's mtime otherwise.
 */
function usePdfAutoRefresh({
  targetPath,
  onPdfChanged,
  enabled,
}: UsePdfAutoRefreshOptions) {
  const onPdfChangedRef = useRef(onPdfChanged);
  onPdfChangedRef.current = onPdfChanged;

  useEffect(() => {
    if (!enabled) {
      void invoke("unwatch_compiled_pdf_cmd").catch(() => {});
      return;
    }
    let disposed = false;
    let unlisten: (() => void) | null = null;
    let watchedSource: string | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let lastMtime: number | null = null;
    let lastPolledSource: string | null = null;

    const currentSource = () => targetPath.current;

    const watchSource = (sourcePath: string | null) => {
      if (disposed || watchedSource === sourcePath) return;
      watchedSource = sourcePath;
      lastPolledSource = null;
      lastMtime = null;
      if (unlisten) {
        unlisten();
        unlisten = null;
      }
      const token = sourcePath;
      void listen<string>("compiled-pdf-changed", (event) => {
        if (disposed || !token || event.payload !== token) return;
        onPdfChangedRef.current(token);
      })
        .then((stop) => {
          if (disposed || watchedSource !== token) stop();
          else unlisten = stop;
        })
        .catch(() => {
          // Event bridge unavailable outside Tauri; polling covers it.
        });
      void invoke("watch_compiled_pdf_cmd", { sourcePath })
        .catch(() => {
          // Older backend without the watcher: polling covers it.
        });
    };

    const poll = async () => {
      const sourcePath = currentSource();
      if (!sourcePath || !PDF_SOURCE_EXTENSION.test(sourcePath)) return;
      watchSource(sourcePath);
      const pdfPath = sourcePath.replace(PDF_SOURCE_EXTENSION, ".pdf");
      try {
        const { stat } = await import("@tauri-apps/plugin-fs");
        const info = await stat(pdfPath);
        const mtime = info.mtime instanceof Date ? info.mtime.getTime() : null;
        if (currentSource() !== sourcePath || mtime === null) return;
        if (lastPolledSource !== sourcePath) {
          // First observation of this PDF: record it, never reload for it.
          lastPolledSource = sourcePath;
          lastMtime = mtime;
          return;
        }
        if (lastMtime !== null && mtime <= lastMtime) return;
        lastMtime = mtime;
        onPdfChangedRef.current(sourcePath);
      } catch {
        // No PDF yet (or it is mid-write); the next tick retries.
      }
    };

    // The watcher is bound to the latest compiled source, which is only known
    // after a compile; the poll tick binds it without an extra subscription.
    watchSource(currentSource());
    void poll();
    pollTimer = setInterval(() => void poll(), 1000);

    return () => {
      disposed = true;
      if (pollTimer) clearInterval(pollTimer);
      unlisten?.();
      void invoke("unwatch_compiled_pdf_cmd").catch(() => {});
    };
  }, [enabled, targetPath]);
}

interface UseCompilationOptions {
  activeTab: any; // Type should be imported if available
  isTexFile: boolean;
  onSave: (id: string) => Promise<boolean>;
  setCompileError: (error: string | null) => void;
}

interface UseCompilationReturn {
  isCompiling: boolean;
  logEntries: LogEntry[];
  showLogPanel: boolean;
  setShowLogPanel: React.Dispatch<React.SetStateAction<boolean>>;
  pdfRefreshTrigger: number;
  handleCompile: (engine?: string) => Promise<void>;
  handleStopCompile: () => Promise<void>;
  handleCloseLogPanel: () => void;
}

export function useCompilation({
  activeTab,
  isTexFile,
  onSave,
  setCompileError,
}: UseCompilationOptions): UseCompilationReturn {
  const [isCompiling, setIsCompiling] = useState(false);
  // compileError managed externally
  const [logEntries, setLogEntries] = useState<LogEntry[]>([]);
  const [showLogPanel, setShowLogPanel] = useState(false);
  const [pdfRefreshVersions, setPdfRefreshVersions] = useState<
    Record<string, number>
  >({});
  const pdfRefreshTrigger = activeTab?.id
    ? (pdfRefreshVersions[activeTab.id] ?? 0)
    : 0;
  const compilationBusyRef = useRef(false);
  const activeCompilationIdRef = useRef<string | null>(null);
  // Kept in a ref so the compile callback below stays stable; the PDF hook
  // uses it to reload the viewer as soon as the compiled file changes on disk.
  const pdfChangeTargetRef = useRef<string | null>(null);

  // Settings > PDF Viewer > "Auto Refresh PDF" governs whether a finished
  // compile reloads the viewer.
  const autoRefreshPdf = useSettingsStore(
    (store) => store.settings.pdfViewer.autoRefresh,
  );
  const defaultFilePreamble = useSettingsStore(
    (store) => store.settings.compilation.defaultFilePreamble || "auto",
  );

  const refreshPdfForSource = useCallback(
    (sourcePath: string) => {
      if (!autoRefreshPdf) return;
      setPdfRefreshVersions((previous) => ({
        ...previous,
        [sourcePath]: (previous[sourcePath] ?? 0) + 1,
      }));
    },
    [autoRefreshPdf],
  );

  usePdfAutoRefresh({
    targetPath: pdfChangeTargetRef,
    onPdfChanged: refreshPdfForSource,
    enabled: autoRefreshPdf,
  });

  const handleCompile = useCallback(
    async (engine?: string) => {
      if (!activeTab || !activeTab.id || !isTexFile) {
        return;
      }
      if (compilationBusyRef.current) return;
      compilationBusyRef.current = true;

      // Save before compiling
      let saved = false;
      try {
        saved = await onSave(activeTab.id);
      } catch (error) {
        setCompileError(String(error));
      }
      if (!saved) {
        compilationBusyRef.current = false;
        return;
      }

      const filePath = activeTab.id;
      pdfChangeTargetRef.current = filePath;
      const compilationId =
        globalThis.crypto?.randomUUID?.() ??
        `compile-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      activeCompilationIdRef.current = compilationId;

      try {
        setIsCompiling(true);
        setCompileError(null);

        const texSettings = useSettingsStore.getState().settings.texEngine;
        const defaultEngine = resolveLatexEngine(texSettings);

        // --- DYNAMIC COMPILATION CHECK ---
        const { resources, allLoadedResources } = useDatabaseStore.getState();
        const resource = resources.find((row) => row.path === filePath)
          ?? allLoadedResources.find((row) => row.path === filePath);
        const resourceId = resource
          ? resource.kind === "file" || resource.kind === "document" ? resource.id : null
          : await invoke<string | null>("find_latex_resource_id_cmd", { path: filePath });

        // Resolve saved preambles in Rust, including older typed-only rows.
        // An editor snapshot must not turn a previous choice into an override.
        if (resourceId) {
          await invoke("compile_resource_cmd", {
            id: resourceId,
            engine: latexEngineName(engine) ? resolveLatexEngine(texSettings, undefined, engine).command : undefined,
            defaultEngine: defaultEngine.command,
            defaultPreamble: defaultFilePreamble,
            shellEscape: texSettings.shellEscape,
            synctex: texSettings.synctex,
            compilationId,
          });
        } else {
          const args = ["-interaction=nonstopmode"];
          if (texSettings.synctex) args.push("-synctex=1");
          if (texSettings.shellEscape) args.push("-shell-escape");
          await invoke("compile_tex", {
            filePath,
            engine: engine && !latexEngineName(engine)
              ? engine
              : resolveLatexEngine(texSettings, undefined, engine).command,
            args,
            outputDir: "",
            compilationId,
          });
        }

        // Watched-PDF fallback: the viewer reloads the moment the PDF file
        // changes on disk; this covers the case where the watcher missed the
        // event (e.g. the PDF was rewritten too fast) or is unavailable.
        refreshPdfForSource(filePath);
      } catch (error: any) {
        setCompileError(String(error));
      } finally {
        try {
          const { exists } = await import("@tauri-apps/plugin-fs");
          const logPath = filePath.replace(/\.tex$/i, ".log");
          const doesLogExist = await exists(logPath);
          if (doesLogExist) {
            // Optimization: Pass path to Rust backend to avoid reading large logs in JS
            const entries = await parseLatexLog(logPath);
            setLogEntries(entries);
            const hasErrors = entries.some((e: LogEntry) => e.type === "error");
            if (hasErrors) setShowLogPanel(true);
          }
        } catch (e) {
          // Failed to read/parse log file
        }
        setIsCompiling(false);
        compilationBusyRef.current = false;
        if (activeCompilationIdRef.current === compilationId) {
          activeCompilationIdRef.current = null;
        }
      }
    },
    [
      activeTab,
      isTexFile,
      onSave,
      refreshPdfForSource,
      setCompileError,
      defaultFilePreamble,
    ],
  );

  const handleStopCompile = useCallback(async () => {
    const compilationId = activeCompilationIdRef.current;
    if (!compilationId) return;

    setCompileError("Stopping compilation…");
    try {
      await invoke("stop_compile", { compilationId });
      setCompileError("Compilation stopped by user.");
    } catch (error) {
      setCompileError(`Failed to stop compilation: ${String(error)}`);
    }
  }, [setCompileError]);

  const handleCloseLogPanel = useCallback(() => {
    setShowLogPanel(false);
  }, []);

  return {
    isCompiling,
    logEntries,
    showLogPanel,
    setShowLogPanel,
    pdfRefreshTrigger,
    handleCompile,
    handleStopCompile,
    handleCloseLogPanel,
  };
}
