import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSolutionCompilation } from "./useSolutionCompilation";
import type { AppTab } from "../stores/useTabsStore";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));
vi.mock("@mantine/notifications", () => ({ notifications: { show: vi.fn() } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../stores/settingsStore", () => ({
  useSettingsStore: {
    getState: () => ({
      settings: {
        texEngine: { synctex: true, shellEscape: false },
        compilation: { defaultFilePreamble: "auto", showLogOnError: true, maxErrors: 1 },
      },
    }),
  },
}));

const a: AppTab = { id: "/a/1.tex", title: "1.tex", type: "editor" };
const b: AppTab = { ...a, id: "/b/1.tex" };
const success = (texPath: string) => ({ texPath, lineOffset: 4, entries: [], error: null });
const mount = () => renderHook(
  ({ tabs, id }) => useSolutionCompilation(tabs, id),
  { initialProps: { tabs: [a, b], id: a.id as string | null } },
);

afterEach(() => {
  cleanup();
  invoke.mockReset();
});

describe("solution compilation", () => {
  it("keeps a late PDF and failed log on their own solutions in the same source tab", async () => {
    let finish!: (value: unknown) => void;
    invoke.mockResolvedValue(undefined)
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce({
        texPath: null, error: "Failed", lineOffset: 4, entries: [{ type: "error", message: "Bad macro" }],
      });
    const { result, rerender } = renderHook(
      (id: string) => useSolutionCompilation([a], a.id, id), { initialProps: "one" },
    );
    let job!: Promise<void>;
    act(() => { job = result.current.compile("one", "", "xelatex"); });
    rerender("two");
    await act(() => result.current.compile("two", "", "xelatex"));
    await act(async () => { finish(success("/tmp/one.tex")); await job; });
    expect(result.current.showLog).toBe(true);
    expect(result.current.preview).toBeUndefined();
    rerender("one");
    expect(result.current.preview?.texPath).toBe("/tmp/one.tex");
    expect(result.current.showLog).toBe(false);
    expect(result.current.entries).toEqual([]);
  });

  it("uses the draft snapshot, keeps the last good revision on failure and releases it after replacement", async () => {
    invoke.mockResolvedValue(undefined).mockResolvedValueOnce(success("/tmp/one.tex"))
      .mockResolvedValueOnce({
        texPath: null, error: "Failed", lineOffset: 4,
        entries: [
          { type: "error", line: 2, message: "Bad macro" },
          { type: "error", line: 3, message: "Further error" },
        ],
      })
      .mockResolvedValueOnce(success("/tmp/two.tex"));
    const { result, rerender, unmount } = mount();
    const build = () => act(() => result.current.compile("Answer", "Unsaved question", "xelatex", "builtin:article", "/other/answer.tex"));
    await build();
    const first = result.current.preview!;
    expect(invoke).toHaveBeenCalledWith("compile_solution_cmd", {
      compilationId: first.id,
      request: {
        sourcePath: a.id, draft: "Answer", source: "Unsaved question", engine: "xelatex",
        defaultPreamble: "auto", solutionPreamble: "builtin:article", solutionPath: "/other/answer.tex",
        shellEscape: false, synctex: true,
      },
    });
    await build();
    expect(result.current.preview).toEqual(first);
    expect(result.current.showLog).toBe(true);
    expect(result.current.entries).toEqual([{ type: "error", line: 2, message: "Bad macro" }]);
    expect(invoke).toHaveBeenCalledTimes(2);
    rerender({ tabs: [a, b], id: null });
    expect(result.current.preview).toBeUndefined();
    rerender({ tabs: [a, b], id: a.id });
    expect(result.current.preview).toEqual(first);
    await build();
    expect(result.current.showLog).toBe(false);
    const second = result.current.preview!;
    expect(second.texPath).toBe("/tmp/two.tex");
    expect(invoke).toHaveBeenLastCalledWith("release_solution_preview_cmd", { compilationId: first.id });
    unmount();
    expect(invoke).toHaveBeenLastCalledWith("release_solution_preview_cmd", { compilationId: second.id });
  });

  it("cancels only the closing tab's job and discards late output even after reopening", async () => {
    let finish!: (value: unknown) => void;
    invoke.mockResolvedValue(undefined)
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(success("/tmp/b.tex"));
    const { result, rerender } = mount();
    let pending!: Promise<void>;
    act(() => { pending = result.current.compile("A", "", "xelatex"); });
    const id = invoke.mock.calls[0][1].compilationId;
    await act(() => result.current.compile("duplicate", "", "xelatex"));
    expect(invoke).toHaveBeenCalledTimes(1);
    rerender({ tabs: [a, b], id: b.id });
    expect(result.current.isCompiling).toBe(false);
    await act(() => result.current.compile("B", "", "xelatex"));
    rerender({ tabs: [b], id: b.id });
    expect(invoke).toHaveBeenLastCalledWith("stop_compile", { compilationId: id });
    rerender({ tabs: [a, b], id: a.id });
    await act(async () => { finish(success("/tmp/late.tex")); await pending; });
    expect(result.current.preview).toBeUndefined();
    expect(invoke).toHaveBeenLastCalledWith("release_solution_preview_cmd", { compilationId: id });
    rerender({ tabs: [a, b], id: b.id });
    expect(result.current.preview?.texPath).toBe("/tmp/b.tex");
  });
});
