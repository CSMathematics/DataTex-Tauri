import { useCallback, useEffect, useRef, useState } from "react";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { useTabsStore } from "../../stores/useTabsStore";
import type { SolutionLibrary } from "./useSolutionLibrary";

type Request = { path: string; id?: string };

/** Enter through the source tab. Selecting another answer must never reload
 * the exercise or replace an existing Monaco model with its disk contents. */
export function useSolutionNavigation(
  library: SolutionLibrary,
  activeId: string,
  solving: boolean,
  reveal: (pane: "solution") => void,
  editor: { current: { getValue(): string } | null },
) {
  const { t } = useTranslation();
  const sequence = useRef(0);
  const [request, setRequest] = useState<Request | null>(null);

  const open = useCallback(async (path: string, id?: string) => {
    const token = ++sequence.current;
    const state = useTabsStore.getState();
    const tab = state.getActiveTab();
    if (tab?.type === "editor" && !tab.solutionMode?.locked && editor.current) {
      const text = editor.current.getValue();
      if (text !== tab.content) state.updateTabContent(tab.id, text);
    }
    if (!state.hasTab(path)) {
      try {
        const { readTextFile } = await import("@tauri-apps/plugin-fs");
        const content = await readTextFile(path);
        if (sequence.current !== token || useTabsStore.getState().activeTabId !== state.activeTabId) return;
        state.openTab({ id: path, title: path.split(/[/\\]/).pop() || path, type: "editor", language: "latex", content });
      } catch (error) {
        if (sequence.current === token) notifications.show({ color: "red", message: String(error) });
        return;
      }
    } else state.setActiveTab(path);
    if (!useTabsStore.getState().getTabById(path)?.solutionMode) state.toggleSolutionMode(path);
    setRequest({ path, id });
  }, [editor]);

  useEffect(() => {
    if (!request) return;
    if (request.path !== activeId || !solving) {
      setRequest(null);
      return;
    }
    if (library.busy || library.failed) return;
    setRequest(null);
    const item = library.items.find((row) => row.id === request.id);
    if (request.id && !item) {
      notifications.show({ color: "orange", message: t("solution.missing") });
      return;
    }
    if (item?.archived) {
      if (!window.confirm(t("solution.restorePrompt", { title: item.title || item.path }))) return;
      void library.change({ type: "restore" }, item.id);
    } else if (item) library.choose(item.id);
    reveal("solution");
  }, [activeId, library, request, reveal, solving, t]);
  return open;
}
