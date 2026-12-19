import React from "react";
import "./i18n"; // Initialize i18n
import ReactDOM from "react-dom/client";
import App from "./App.tsx";
import { installGlobalDebugHandlers } from "./utils/debugLogger";
import { initializeStoicheiaRuntimePerformanceCapture } from "./utils/stoicheiaRuntimePerformance";

// 1. IMPORT ΤΩΝ ΒΑΣΙΚΩΝ STYLES ΤΟΥ MANTINE (ΑΠΑΡΑΙΤΗΤΟ ΓΙΑ V7)
import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";

// 2. IMPORT ΤΟΥ APP.CSS (Πρέπει να είναι μετά το Mantine για να κάνει override)
import "./App.css";

installGlobalDebugHandlers();
initializeStoicheiaRuntimePerformanceCapture();

// Dev-only performance probe. `pnpm run perf:tauri` builds with
// VITE_PERF_PROBE=1; every other build drops this branch and the chunk.
if (import.meta.env.VITE_PERF_PROBE === "1") {
  void import("./perf/tauriOpenPathProbe").then((module) =>
    module.runTauriOpenPathProbe(),
  );
}

// Desktop E2E smoke probe. `pnpm run smoke:ai` builds with
// VITE_AI_SMOKE_PROBE=1; other builds drop this branch and the chunk.
if (import.meta.env.VITE_AI_SMOKE_PROBE === "1") {
  void import("./perf/aiDesktopSmokeProbe").then((module) =>
    module.runAiDesktopSmokeProbe(),
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
