/**
 * Inert observation seam for the Tauri performance harness.
 *
 * Normal builds never install a sink, so every call here is a single null
 * check: nothing is recorded, logged or changed. `pnpm run perf:tauri` builds
 * the frontend with `VITE_PERF_PROBE=1`, loads `src/perf/tauriOpenPathProbe.ts`
 * and installs the sink/observers from there.
 */

export type PerfMarkData = Record<string, unknown>;
export type PerfSink = (name: string, data?: PerfMarkData) => void;
export type MonacoObserver = (monaco: typeof import("monaco-editor")) => void;
export type EditorObserver = (
  editor: import("monaco-editor").editor.IStandaloneCodeEditor,
) => void;

let sink: PerfSink | null = null;
let monacoObserver: MonacoObserver | null = null;
let editorObserver: EditorObserver | null = null;

export const setPerfSink = (next: PerfSink | null) => {
  sink = next;
};

/**
 * A/B overrides for the editor options, used by the perf harness only.
 *
 * Normal builds (and perf builds without the variable) get the empty object, so
 * the editor options are exactly the product ones. A variant is selected at
 * build time: `VITE_PERF_EDITOR_VARIANT=no-minimap pnpm run perf:tauri`.
 */
export const perfEditorOptionOverrides = (): Record<string, unknown> => {
  const env = import.meta.env as Record<string, string | undefined>;
  if (env.VITE_PERF_PROBE !== "1") return {};
  switch (env.VITE_PERF_EDITOR_VARIANT) {
    case "no-minimap":
      return { minimap: { enabled: false } };
    case "no-brackets":
      return {
        bracketPairColorization: { enabled: false },
        guides: {
          bracketPairs: false,
          bracketPairsHorizontal: false,
          highlightActiveBracketPair: false,
        },
        matchBrackets: "never",
      };
    case "no-wrap":
      return { wordWrap: "off" };
    case "slim":
      return {
        minimap: { enabled: false },
        bracketPairColorization: { enabled: false },
        guides: {
          bracketPairs: false,
          bracketPairsHorizontal: false,
          highlightActiveBracketPair: false,
        },
        matchBrackets: "never",
        wordWrap: "off",
      };
    default:
      return {};
  }
};

export const registerMonacoObserver = (next: MonacoObserver | null) => {
  monacoObserver = next;
};

export const registerEditorObserver = (next: EditorObserver | null) => {
  editorObserver = next;
};

/** Records a named timestamp when a probe sink is installed. */
export const markPerf = (name: string, data?: PerfMarkData) => {
  sink?.(name, data);
};

/** Called once per mounted editor, right before Monaco's `create` runs. */
export const notifyMonacoReady = (monaco: typeof import("monaco-editor")) => {
  monacoObserver?.(monaco);
};

/** Called from `onMount`, when the editor instance already exists. */
export const notifyEditorMounted = (
  editor: import("monaco-editor").editor.IStandaloneCodeEditor,
) => {
  editorObserver?.(editor);
};
