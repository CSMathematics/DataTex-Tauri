import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { notifications } from "@mantine/notifications";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { useTabsStore } from "../../stores/useTabsStore";
import { useSolutionNavigation } from "./useSolutionNavigation";
import type { SolutionLibrary } from "./useSolutionLibrary";

vi.mock("@tauri-apps/plugin-fs", () => ({ readTextFile: vi.fn() }));
vi.mock("@mantine/notifications", () => ({ notifications: { show: vi.fn() } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const source = "/math/question.tex";
const tabs = useTabsStore.getState;
const choose = vi.fn();
const change = vi.fn();
const reveal = vi.fn();
const editor = { current: { getValue: () => "unsaved" } };
const mount = (lockSource = true) => renderHook(({ busy }) => {
  const tab = useTabsStore((state) => state.getActiveTab())!;
  const library = {
    items: [{ id: "first" }, { id: "second" }, { id: "old", archived: true }],
    busy, choose, change,
  } as unknown as SolutionLibrary;
  return useSolutionNavigation(library, tab.id, !!tab.solutionMode, reveal, editor, lockSource);
}, { initialProps: { busy: false } });

afterEach(() => {
  cleanup();
  useTabsStore.setState(useTabsStore.getInitialState());
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("selects the requested answer in the dirty source tab without reloading it", async () => {
  tabs().openTab({ id: source, type: "editor", title: "question.tex", content: "disk", isDirty: true });
  const { result, rerender } = mount();
  rerender({ busy: true });
  await act(() => result.current(source, "second"));
  expect(choose).not.toHaveBeenCalled();
  rerender({ busy: false });
  expect(choose).toHaveBeenCalledWith("second");
  expect(reveal).toHaveBeenCalledWith("solution");
  expect(readTextFile).not.toHaveBeenCalled();
  expect(tabs().tabs.filter((tab) => tab.type === "editor")).toHaveLength(1);
  expect(tabs().getActiveTab()).toMatchObject({
    id: source, content: "unsaved", isDirty: true, solutionMode: { locked: true },
  });
});

it("uses the lock preference only on entry, preserving an explicit lock during navigation", async () => {
  vi.mocked(readTextFile).mockResolvedValueOnce("disk");
  const { result } = mount(false);
  await act(() => result.current(source, "first"));
  expect(tabs().getActiveTab()?.solutionMode?.locked).toBe(false);
  act(() => tabs().toggleSourceLock(source));
  await act(() => result.current(source, "second"));
  expect(tabs().getActiveTab()?.solutionMode?.locked).toBe(true);
});

it("opens a new source once and asks before restoring an archived answer", async () => {
  vi.mocked(readTextFile).mockResolvedValueOnce("disk");
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const { result } = mount();
  await act(() => result.current(source, "old"));
  expect(confirm).toHaveBeenCalledOnce();
  expect(change).not.toHaveBeenCalled();
  expect(reveal).not.toHaveBeenCalled();
  await act(() => result.current(source, "old"));
  expect(change).toHaveBeenCalledWith({ type: "restore" }, "old");
  expect(readTextFile).toHaveBeenCalledOnce();
  expect(tabs().getActiveTab()?.content).toBe("disk");
});

it("reports a missing source without opening an empty tab", async () => {
  vi.mocked(readTextFile).mockRejectedValueOnce("missing file");
  const { result } = mount();
  await act(() => result.current(source, "first"));
  expect(notifications.show).toHaveBeenCalledWith({ color: "red", message: "missing file" });
  expect(tabs().hasTab(source)).toBe(false);
  expect(reveal).not.toHaveBeenCalled();
});

it("drops a late read even if the user switches back to the original tab", async () => {
  let resolve!: (text: string) => void;
  vi.mocked(readTextFile).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  const { result } = mount();
  const pending = result.current(source, "second");
  await waitFor(() => expect(readTextFile).toHaveBeenCalledWith(source));
  act(() => {
    tabs().openTab({ id: "other.tex", type: "editor", title: "other.tex" });
    tabs().setActiveTab("start-page");
  });
  await act(async () => { resolve("disk"); await pending; });
  expect(tabs().hasTab(source)).toBe(false);
  expect(choose).not.toHaveBeenCalled();
});
