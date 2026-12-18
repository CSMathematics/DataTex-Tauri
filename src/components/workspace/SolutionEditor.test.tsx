import { act, cleanup, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTabsStore, type AppTab } from "../../stores/useTabsStore";
import { SolutionEditor, type SolutionSession } from "./SolutionEditor";
import type { SolutionFile } from "./useSolutionLibrary";
import { recoveryKey, selectedKey } from "../../services/solutionRecovery";

vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

afterEach(() => {
  cleanup();
  useTabsStore.setState(useTabsStore.getInitialState());
  localStorage.clear();
});

const exercise = (id: string): AppTab => ({
  id, type: "editor", title: "exercise.tex", content: "Question", isDirty: false,
});

// Model switching and cleanup are real. Stand in for Monaco's browser-only DOM.
function fakeMonaco() {
  const subscription = () => ({ dispose: vi.fn() });
  function createModel(text: string) {
    let change: (() => void) | undefined;
    let disposed = false;
    return {
      getValue() {
        if (disposed) throw new Error("Cannot read a disposed model");
        return text;
      },
      setValue(next: string) { text = next; change?.(); },
      onDidChangeContent(handler: () => void) {
        change = handler;
        return { dispose: () => { change = undefined; } };
      },
      dispose: vi.fn(() => { disposed = true; }),
    };
  }
  let model: ReturnType<typeof createModel> | null = null;
  const create = () => ({
    setModel: (next: typeof model) => { model = next; },
    onDidFocusEditorText: subscription,
    onDidBlurEditorText: subscription,
    onDidChangeCursorPosition: subscription,
    addAction: subscription,
    updateOptions: vi.fn(),
    saveViewState: vi.fn(),
    dispose: vi.fn(),
  });
  return {
    model: () => model!,
    api: {
      editor: { create, createModel },
      Uri: { from: (uri: unknown) => uri },
    } as unknown as typeof import("monaco-editor"),
  };
}

describe("solution mode", () => {
  it("moves an unsaved draft and selection with its exercise without replacing another draft", () => {
    const tabs = useTabsStore.getState();
    const original = exercise("/a/question.tex");
    const moved = "/b/question.tex";
    const other = "/c/question.tex";
    tabs.openTab(original);
    localStorage.setItem(recoveryKey(original.id), "unfinished");
    localStorage.setItem(selectedKey(original.id), "local");
    localStorage.setItem(recoveryKey(other), "different");
    tabs.renameTab(original.id, moved, "question.tex");
    expect(localStorage.getItem(recoveryKey(moved))).toBe("unfinished");
    expect(localStorage.getItem(selectedKey(moved))).toBe("local");
    expect(localStorage.getItem(recoveryKey(original.id))).toBeNull();
    tabs.renameTab(moved, other, "question.tex");
    expect(localStorage.getItem(recoveryKey(other))).toBe("different");
    expect(localStorage.getItem(recoveryKey(moved))).toBe("unfinished");
  });

  it("isolates edits within one exercise and keeps the original conflict baseline across restarts", async () => {
    const monaco = fakeMonaco();
    const source = exercise("/a/exercise.tex");
    const first: SolutionFile = {
      id: "one", path: "/a/Solutions/one.tex", kind: "solution", content: "disk",
      title: "", archived: false, finalized: false, number: 1,
    };
    const second = { ...first, id: "two", path: "/a/Solutions/two.tex", number: 2, content: "other" };
    let active: SolutionSession | null;
    const onSession = (session: SolutionSession | null) => { active = session; };
    const persist = vi.fn().mockResolvedValue(false);
    const pane = (file: SolutionFile) => (
      <SolutionEditor monaco={monaco.api} sourceId={source.id} files={[source]} file={file}
        options={{}} saveShortcut="" onSession={onSession} persist={persist} />
    );
    const view = render(pane(first));
    const model = monaco.model();
    model.setValue("local edit");
    view.rerender(pane(second));
    expect(monaco.model().getValue()).toBe("other");
    monaco.model().setValue("");
    view.rerender(pane(first));
    expect(monaco.model()).toBe(model);
    view.unmount();
    const restart = render(pane({ ...first, content: "external edit" }));
    expect(monaco.model().getValue()).toBe("local edit");
    await act(async () => active!.finalize());
    expect(persist).toHaveBeenCalledWith("local edit", "disk", true, undefined);
    restart.rerender(pane(second));
    expect(monaco.model().getValue()).toBe("");
    restart.unmount();
    render(pane({ ...first, content: "final version", finalized: true }));
    expect(monaco.model().getValue()).toBe("final version");
    await act(async () => active!.save());
    expect(persist).toHaveBeenCalledOnce();
  });

  it("locks on each entry, keeps unlock local to one tab and preserves unsaved source", () => {
    const tabs = useTabsStore.getState();
    const a = { ...exercise("/a/exercise.tex"), content: "Unsaved", isDirty: true };
    const b = exercise("/b/exercise.tex");
    tabs.openTab(a);
    tabs.toggleSolutionMode(a.id);
    expect(tabs.getActiveTab()?.solutionMode?.locked).toBe(true);
    tabs.toggleSourceLock(a.id);
    tabs.openTab(b);
    tabs.toggleSolutionMode(b.id);
    expect(tabs.getActiveTab()?.solutionMode?.locked).toBe(true);
    tabs.setActiveTab(a.id);
    expect(tabs.getActiveTab()?.solutionMode?.locked).toBe(false);
    tabs.toggleSolutionMode(a.id);
    expect(tabs.getActiveTab()).toMatchObject(a);
    expect(tabs.getActiveTab()?.solutionMode).toBeUndefined();
    tabs.toggleSolutionMode(a.id);
    expect(tabs.getActiveTab()?.solutionMode?.locked).toBe(true);
    expect(tabs.getTabById(b.id)?.isDirty).toBe(false);
  });

  it("flushes edits before switching, closing or unmounting and restores by full source path", () => {
    const monaco = fakeMonaco();
    const a = exercise("/a/exercise.tex");
    const b = exercise("/b/exercise.tex");
    const onSession = vi.fn();
    const pane = (sourceId: string, files = [a, b]) => (
      <StrictMode>
        <SolutionEditor monaco={monaco.api} sourceId={sourceId} files={files}
          options={{}} saveShortcut="" onSession={onSession} />
      </StrictMode>
    );
    const view = render(pane(a.id));
    const original = monaco.model();
    original.setValue("A");
    view.rerender(pane(b.id));
    expect(monaco.model().getValue()).toBe("");
    monaco.model().setValue("B");
    view.rerender(pane(a.id));
    expect(monaco.model()).toBe(original);
    original.setValue("A updated");
    view.rerender(pane(b.id, [b]));
    expect(original.dispose).toHaveBeenCalledOnce();
    expect(monaco.model().getValue()).toBe("B");
    monaco.model().setValue("B updated");
    view.unmount();
    const reopened = render(pane(a.id));
    expect(monaco.model().getValue()).toBe("A updated");
    reopened.rerender(pane(b.id));
    expect(monaco.model().getValue()).toBe("B updated");
  });
});
