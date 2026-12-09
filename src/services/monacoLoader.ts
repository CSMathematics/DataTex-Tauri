import { debugLog } from "../utils/debugLogger";
import { markPerf } from "./perfMarks";
import { configureMonacoWorkers } from "./monacoWorkers";

type MonacoModule = typeof import("monaco-editor");
type ReactMonacoModule = typeof import("@monaco-editor/react");

let localMonacoPromise: Promise<{
  monaco: MonacoModule;
  reactMonaco: ReactMonacoModule;
}> | null = null;
let monacoPreloadTimer: number | null = null;

/**
 * Loads Monaco on demand and points @monaco-editor/react at the bundled
 * instance. This keeps the start page light without falling back to the
 * loader's CDN, which is important for an offline desktop application.
 */
export const preloadLocalMonaco = () => {
  if (localMonacoPromise || monacoPreloadTimer !== null) return;
  monacoPreloadTimer = window.setTimeout(() => {
    monacoPreloadTimer = null;
    void loadLocalMonaco().catch((error) => {
      debugLog("warn", "MONACO", "idle-preload-failed", { error });
    });
  }, 150);
  return null;
};

export const loadLocalMonaco = () => {
  if (monacoPreloadTimer !== null) {
    window.clearTimeout(monacoPreloadTimer);
    monacoPreloadTimer = null;
  }

  if (!localMonacoPromise) {
    configureMonacoWorkers();
    const importStartedAt = performance.now();
    markPerf("monaco:import:start");
    localMonacoPromise = Promise.all([
      import("monaco-editor"),
      import("@monaco-editor/react"),
    ])
      .then(([monaco, reactMonaco]) => {
        reactMonaco.loader.config({ monaco });
        markPerf("monaco:import:end", {
          durationMs: performance.now() - importStartedAt,
        });
        return { monaco, reactMonaco };
      })
      .catch((error) => {
        localMonacoPromise = null;
        debugLog("error", "MONACO", "runtime-load-failed", { error });
        throw error;
      });
  }

  return localMonacoPromise;
};
