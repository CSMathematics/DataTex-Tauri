import { useLayoutEffect, useRef } from "react";
import type * as Monaco from "monaco-editor";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { getMonacoKeyBinding } from "../../utils/ShortcutUtils";
import { useCursorStore } from "../../stores/cursorStore";
import type { AppTab } from "../../stores/useTabsStore";
import type { SolutionDetails, SolutionFile, SolutionLibrary } from "./useSolutionLibrary";
import { pending, recovered, recoveryKey } from "../../services/solutionRecovery";

export const SOLUTION_SCHEME = "datatex-solution";

export interface SolutionSession {
  sourceId: string;
  solutionId: string;
  editor: Monaco.editor.IStandaloneCodeEditor;
  flush: () => void;
  save: () => void;
  saveWithDetails: (details: SolutionDetails) => Promise<boolean>;
  restore: (content: string) => boolean;
  finalize: () => void;
}

interface Props {
  monaco: typeof Monaco;
  sourceId?: string;
  file?: SolutionFile;
  busy?: boolean;
  persist?: SolutionLibrary["save"];
  onDirty?: (value: boolean) => void;
  files: AppTab[];
  options: Monaco.editor.IStandaloneEditorConstructionOptions;
  saveShortcut: string;
  onManualSave?: (details?: SolutionDetails) => void;
  onSession: (session: SolutionSession | null) => void;
}

interface Draft {
  sourceId: string;
  baseline: string;
  model: Monaco.editor.ITextModel;
  view?: Monaco.editor.ICodeEditorViewState | null;
}

/** Each solution owns its model, undo stack, recovery record and view. */
export function SolutionEditor({
  monaco, sourceId, file, busy, persist, onDirty, files, options, saveShortcut, onSession, onManualSave,
}: Props) {
  const { t } = useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const drafts = useRef(new Map<string, Draft>());
  const saveRef = useRef<() => void>(() => {});
  const manualSaveRef = useRef(onManualSave);
  manualSaveRef.current = onManualSave;
  const persistRef = useRef(persist);
  persistRef.current = persist;
  const fileRef = useRef(file);
  const solutionId = file?.id ?? sourceId;
  // Save, rename and finalize update the same model. Keep the old file
  // available for the outgoing model's layout-effect cleanup.
  useLayoutEffect(() => { fileRef.current = file; }, [file]);

  useLayoutEffect(() => {
    const editor = monaco.editor.create(container.current!, {
      model: null,
      automaticLayout: true,
      // Monaco's WordHighlighter rejects a pending cursor debounce when a
      // draft is detached immediately after typing or moving the selection.
      occurrencesHighlight: "off",
    });
    editorRef.current = editor;
    const updateCursor = () => {
      const position = editor.getPosition();
      if (position && editor.hasTextFocus()) {
        useCursorStore.getState().setCursor(position.lineNumber, position.column);
      }
    };
    editor.onDidChangeCursorPosition(updateCursor);
    editor.onDidFocusEditorText(updateCursor);
    return () => {
      editorRef.current = null;
      editor.dispose();
    };
  }, [monaco]);

  useLayoutEffect(() => {
    editorRef.current?.updateOptions({
      ...options, ariaLabel: t("solution.editor"),
      readOnly: !!busy || !!file?.finalized || file?.content === null,
    });
  }, [options, t, monaco, busy, file?.finalized, file?.content]);

  useLayoutEffect(() => {
    const binding = getMonacoKeyBinding(saveShortcut, monaco);
    const action = editorRef.current!.addAction({
      id: "datatex.saveSolutionDraft",
      label: t("solution.save"),
      keybindings: binding ? [binding] : [],
      run: () => saveRef.current(),
    });
    return () => action.dispose();
  }, [monaco, saveShortcut, t]);

  useLayoutEffect(() => {
    if (!sourceId || !solutionId) return;
    const editor = editorRef.current!;
    let draft = drafts.current.get(solutionId);
    if (!draft) {
      const uri = monaco.Uri.from({ scheme: SOLUTION_SCHEME, path: `/${encodeURIComponent(solutionId)}.tex` });
      const { text, baseline } = recovered(sourceId, fileRef.current);
      draft = { sourceId, baseline, model: monaco.editor.createModel(text, "my-latex", uri) };
      drafts.current.set(solutionId, draft);
    }
    const { model, view } = draft;
    const activeDraft = draft;
    onDirty?.(model.getValue() !== draft.baseline);
    editor.setModel(model);
    if (view) editor.restoreViewState(view);
    let timer: number | undefined;
    let dirty = pending.has(recoveryKey(sourceId, fileRef.current));
    let warned = false;
    const flush = () => {
      window.clearTimeout(timer);
      if (!dirty) return;
      const file = fileRef.current;
      const key = recoveryKey(sourceId, file);
      const text = model.getValue();
      const changed = text !== activeDraft.baseline;
      onDirty?.(changed);
      const value = file?.path ? JSON.stringify({ text, baseline: activeDraft.baseline }) : text;
      try {
        if (changed) localStorage.setItem(key, value);
        else localStorage.removeItem(key);
        pending.delete(key);
        dirty = false;
        warned = false;
      } catch {
        pending.set(key, value);
        if (!warned) notifications.show({ color: "red", message: t("solution.saveError") });
        warned = true;
        return;
      }
    };
    let active = true;
    const write = async (finalized: boolean, details?: SolutionDetails) => {
      const file = fileRef.current;
      if (!active || file?.finalized || file?.content === null) return false;
      flush();
      const text = model.getValue();
      if (!await persistRef.current?.(text, activeDraft.baseline, finalized, details)) return false;
      activeDraft.baseline = text;
      if (active) {
        onDirty?.(model.getValue() !== text);
        manualSaveRef.current?.(details);
      }
      return true;
    };
    const save = () => void write(false);
    const restore = (content: string) => {
      if (!active || editor.getModel() !== model || fileRef.current?.finalized || fileRef.current?.content === null) return false;
      if (content !== model.getValue()) {
        editor.pushUndoStop();
        const applied = editor.executeEdits("solution-history", [{ range: model.getFullModelRange(), text: content, forceMoveMarkers: true }]);
        editor.pushUndoStop();
        if (!applied) return false;
        flush();
      }
      return true;
    };
    const autoSave = () => flush();
    saveRef.current = save;
    const change = model.onDidChangeContent(() => {
      if (!dirty) onDirty?.(true);
      dirty = true;
      window.clearTimeout(timer);
      timer = window.setTimeout(autoSave, 350);
    });
    const blur = editor.onDidBlurEditorText(autoSave);
    window.addEventListener("pagehide", autoSave);
    onSession({ sourceId, solutionId, editor, flush, save, restore, finalize: () => void write(true),
      saveWithDetails: (details) => write(false, details) });
    // Let the parent portal finish attaching, including on re-entry.
    queueMicrotask(() => {
      if (active && container.current?.isConnected && container.current.clientWidth && !container.current.closest("[inert]")) {
        editor.focus();
      }
    });
    return () => {
      active = false;
      window.removeEventListener("pagehide", autoSave);
      change.dispose();
      blur.dispose();
      autoSave();
      saveRef.current = () => {};
      onSession(null);
      if (editorRef.current === editor) {
        draft.view = editor.saveViewState();
        editor.setModel(null);
      }
    };
  }, [monaco, sourceId, solutionId, onDirty, onSession, t]);

  useLayoutEffect(() => {
    for (const [id, draft] of drafts.current) {
      if (files.some((tab) => tab.id === draft.sourceId)) continue;
      draft.model.dispose();
      drafts.current.delete(id);
    }
  }, [files]);

  // The session cleanup above flushes pending text before disposing its model.
  useLayoutEffect(() => {
    const models = drafts.current;
    return () => {
      for (const draft of models.values()) draft.model.dispose();
      models.clear();
    };
  }, [monaco]);

  return <div ref={container} style={{ width: "100%", height: "100%" }} />;
}
