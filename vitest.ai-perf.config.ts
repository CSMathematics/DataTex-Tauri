/// <reference types="vite/client" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Synthetic render benchmark for src/components/ai (not part of the default test run).
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/features/stoicheia/setupTests.ts"],
    include: ["scripts/perf-ai-components.bench.tsx"],
  },
});
