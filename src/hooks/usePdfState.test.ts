import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePdfState } from "./usePdfState";
import { useSolutionPdf } from "./useSolutionPdf";
import type { SolutionSession } from "../components/workspace/SolutionEditor";
import type { LayoutController } from "../components/workspace/useWorkspaceLayout";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));
vi.mock("@tauri-apps/plugin-fs", () => ({
  exists: async () => true,
  stat: async () => ({ size: 100, isFile: true }),
}));

const showPanel = vi.fn();
const report = vi.fn();
const mount = () => renderHook(
  ({ id, version }) => usePdfState({
    activeTab: { id },
    isTexFile: true,
    pdfRefreshTrigger: version,
    setCompileError: report,
    onRequirePanelOpen: showPanel,
  }),
  { initialProps: { id: "/work/main.tex", version: 1 } },
);

describe("SyncTeX request ownership", () => {
  beforeEach(() => {
    invoke.mockReset();
    showPanel.mockClear();
    report.mockClear();
  });
  afterEach(cleanup);

  it("translates solution lines in both directions without navigating to the wrapper or an include", async () => {
    const reveal = vi.fn();
    const setPosition = vi.fn();
    let click!: (event: unknown) => void;
    const draft = {
      editor: {
        onMouseDown: (handler: typeof click) => { click = handler; return { dispose: vi.fn() }; },
        getModel: () => ({ getLineCount: () => 10 }),
        setPosition, revealLineInCenter: vi.fn(), focus: vi.fn(),
      },
    } as unknown as SolutionSession;
    const preview = { id: "build", texPath: "/tmp/draft.tex", synctex: true, lineOffset: 5, viewMemory: {} };
    const layout = { reveal, visible: ["solution"] } as unknown as LayoutController;
    const { result } = renderHook(() => useSolutionPdf(draft, preview, layout, false));
    invoke.mockResolvedValueOnce("Page:1\nx:10\ny:20\n")
      .mockResolvedValueOnce("Input:./draft.tex\nLine:4\n")
      .mockResolvedValueOnce("Input:./included.tex\nLine:6\n")
      .mockResolvedValueOnce("Input:./draft.tex\nLine:7\n");
    await act(async () => click({ event: { ctrlKey: true }, target: { position: { lineNumber: 2, column: 3 } } }));
    expect(invoke).toHaveBeenCalledWith("run_synctex_command", {
      args: ["view", "-i", "7:3:/tmp/draft.tex", "-o", "/tmp/draft.pdf"], cwd: "/tmp",
    });
    expect(reveal).toHaveBeenCalledWith("solutionPdf");
    for (let i = 0; i < 3; i++) await result.current.onSyncTexInverse!(1, 10, 20);
    expect(setPosition).toHaveBeenCalledTimes(1);
    expect(setPosition).toHaveBeenCalledWith({ lineNumber: 2, column: 1 });
    expect(reveal).toHaveBeenLastCalledWith("solution");
  });

  it("only follows the newest forward result and accepts signed decimal points", async () => {
    let finish!: (value: string) => void;
    invoke.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce("Page: 3\nx:-1.25\ny: 77.5\n");
    const { result } = mount();
    let first!: Promise<void>;
    await act(async () => {
      first = result.current.handleSyncTexForward(1, 1);
      await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    });
    await act(async () => result.current.handleSyncTexForward(2, 1));
    await act(async () => {
      finish("Page:1\nx:0\ny:2\n");
      await first;
    });
    expect(result.current.syncTexCoords).toMatchObject({ page: 3, x: -1.25, y: 77.5 });
    expect(showPanel).toHaveBeenCalledTimes(1);
    expect(report).not.toHaveBeenCalled();
  });

  it("drops inverse navigation after a tab change and clears markers on compile", async () => {
    let finish!: (value: string) => void;
    invoke.mockResolvedValueOnce("Page:1\nx:2\ny:3\n")
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { result, rerender } = mount();
    await act(async () => result.current.handleSyncTexForward(1, 1));
    expect(result.current.syncTexCoords?.page).toBe(1);
    rerender({ id: "/work/main.tex", version: 2 });
    expect(result.current.syncTexCoords).toBeNull();
    const inverse = result.current.handleSyncTexInverse(1, 2, 3);
    rerender({ id: "/work/other.tex", version: 2 });
    finish("Input:/work/./main.tex\nLine:77\n");
    await expect(inverse).resolves.toBeNull();
  });

  it("resolves relative inverse paths against the compiler directory", async () => {
    invoke.mockResolvedValueOnce("Input:./chapters/part one.tex\nLine: 14\n");
    const { result } = mount();
    await act(async () => {
      await expect(result.current.handleSyncTexInverse(2, 1, 5))
        .resolves.toEqual({ file: "/work/chapters/part one.tex", line: 14 });
    });
  });
});
