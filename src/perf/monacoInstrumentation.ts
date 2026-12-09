/**
 * Monaco-side measurements for the Tauri harness. Loaded only by the probe.
 *
 * Everything here is observational: we subscribe to public Monaco events and
 * wrap the app's own `MonacoEnvironment.getWorker` factory. No editor option,
 * model or render path is modified, so the measured run behaves like a normal
 * open. Marks are first-occurrence only, which keeps stage math stable.
 */
import {
  markPerf,
  registerEditorObserver,
  registerMonacoObserver,
} from "../services/perfMarks";

type WorkerFactory = (
  workerId: string,
  label: string,
) => Promise<Worker> | Worker;

type MonacoEnvironmentShape = {
  getWorker?: WorkerFactory;
};

type MonacoEditorNamespace = {
  onDidCreateModel?: (
    listener: (model: {
      getValueLength(): number;
      getLanguageId(): string;
    }) => void,
  ) => { dispose(): void };
};

type TokenListenerHost = {
  onDidChangeModelTokens?: (listener: () => void) => { dispose(): void };
};

const seen = new Set<string>();
const seenWorkerMessages = new Set<string>();

const markOnce = (name: string, data?: Record<string, unknown>) => {
  if (seen.has(name)) return;
  seen.add(name);
  markPerf(name, data);
};

let installed = false;
let modelSubscription: { dispose(): void } | null = null;
let workerFactoryWrapped = false;
let createWrapped = false;

const watchFirstPaintedLine = (
  editor: import("monaco-editor").editor.IStandaloneCodeEditor,
) => {
  const node = editor.getDomNode();
  if (!node) return;

  // Monaco can insert line DOM during `create`, before onMount: remember
  // whether the text was already there so the mark is read correctly.
  const textAtMount = Boolean(
    node.querySelector(".view-lines .view-line")?.textContent,
  );
  let painted = false;

  const lineText = () =>
    node.querySelector<HTMLElement>(".view-lines .view-line")?.textContent ??
    "";

  const markPainted = (text: string) => {
    if (painted) return;
    painted = true;
    observer.disconnect();
    // Two frames: the first commits the line, the second has it painted.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        markOnce("editor:first-line-painted", {
          textLength: text.length,
          textAtMount,
        }),
      ),
    );
  };

  const check = () => {
    const text = lineText();
    if (text) markPainted(text);
  };

  const observer = new MutationObserver(check);
  observer.observe(node, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  // A persistent host mounts with an empty model and swaps it on open. That
  // swap can reuse the existing empty line node, which the childList observer
  // never sees, so poll a few frames after every model change as well.
  editor.onDidChangeModel(() => {
    let frames = 0;
    const poll = () => {
      const text = lineText();
      if (text) {
        markPainted(text);
        return;
      }
      frames += 1;
      if (frames < 120) requestAnimationFrame(poll);
    };
    poll();
  });

  check();
};

const instrumentWorker = (
  worker: Worker,
  label: string,
  requestedAt: number,
) => {
  markPerf("monaco:worker:created", {
    label,
    durationMs: performance.now() - requestedAt,
  });
  if (seenWorkerMessages.has(label)) return;
  worker.addEventListener(
    "message",
    () => {
      if (seenWorkerMessages.has(label)) return;
      seenWorkerMessages.add(label);
      markPerf("monaco:worker:first-message", { label });
    },
    { once: false },
  );
};

/** Wraps the app's worker factory once MonacoEnvironment exists. */
const wrapWorkerFactory = () => {
  if (workerFactoryWrapped) return;
  const environment = (
    globalThis as typeof globalThis & {
      MonacoEnvironment?: MonacoEnvironmentShape;
    }
  ).MonacoEnvironment;
  const original = environment?.getWorker;
  if (!environment || typeof original !== "function") return;

  workerFactoryWrapped = true;
  environment.getWorker = (workerId, label) => {
    const requestedAt = performance.now();
    markPerf("monaco:worker:request", { label });
    const result = original(workerId, label);
    if (result instanceof Promise) {
      return result.then((worker) => {
        instrumentWorker(worker, label, requestedAt);
        return worker;
      });
    }
    instrumentWorker(result, label, requestedAt);
    return result;
  };
};

export const installMonacoInstrumentation = () => {
  if (installed) return;
  installed = true;

  registerMonacoObserver((monaco) => {
    const editorNamespace = (monaco as { editor?: MonacoEditorNamespace })
      .editor;
    if (
      editorNamespace &&
      !modelSubscription &&
      typeof editorNamespace.onDidCreateModel === "function"
    ) {
      modelSubscription = editorNamespace.onDidCreateModel((model) => {
        markPerf("editor:model-created", {
          chars: model.getValueLength(),
          language: model.getLanguageId(),
        });
      });
    }
    // Split `editor.create` into the wrapper's part (model lookup, props,
    // event subscriptions) and Monaco's own constructor. Observational only:
    // the wrapped function is called exactly as before.
    const editorConstructor = (monaco as { editor?: { create?: unknown } })
      .editor;
    if (
      editorConstructor &&
      typeof editorConstructor.create === "function" &&
      !createWrapped
    ) {
      createWrapped = true;
      const originalCreate = editorConstructor.create as (
        ...args: unknown[]
      ) => unknown;
      editorConstructor.create = function (this: unknown, ...args: unknown[]) {
        markPerf("editor:native-create:start");
        try {
          return originalCreate.apply(this, args);
        } finally {
          markPerf("editor:native-create:end");
        }
      };
    }

    wrapWorkerFactory();
  });

  registerEditorObserver((editor) => {
    editor.onDidLayoutChange(() => markOnce("editor:first-layout"));

    const tokenHost = editor as unknown as TokenListenerHost;
    if (typeof tokenHost.onDidChangeModelTokens === "function") {
      tokenHost.onDidChangeModelTokens(() =>
        markOnce("editor:first-tokenize"),
      );
    }

    watchFirstPaintedLine(editor);
  });
};
