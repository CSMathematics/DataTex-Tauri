import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, renderHook, within } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LayoutSelector } from "./LayoutSelector";
import { WorkspaceLayout } from "./WorkspaceLayout";
import { WorkspacePane } from "./WorkspacePane";
import { presets, validLayout, type LayoutMode, type SolutionLayout } from "./layoutPresets";
import { useWorkspaceLayout } from "./useWorkspaceLayout";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function Workspace() {
  const layout = useWorkspaceLayout("solution");
  const [source, setSource] = useState<HTMLDivElement | null>(null);
  const [solution, setSolution] = useState<HTMLDivElement | null>(null);
  return (
    <MantineProvider env="test">
      <LayoutSelector layout={layout} />
      <WorkspaceLayout layout={layout} slots={{ source: setSource, solution: setSolution }} />
      <WorkspacePane target={source}><textarea aria-label="Original" /></WorkspacePane>
      <WorkspacePane target={solution}><textarea aria-label="Draft" /></WorkspacePane>
    </MantineProvider>
  );
}

describe("workspace layout", () => {
  it("applies the configured layout only on entry and keeps saved layouts and editor preferences", () => {
    const { result, rerender } = renderHook(
      ({ mode, initial }: { mode: LayoutMode; initial: SolutionLayout }) => useWorkspaceLayout(mode, initial),
      { initialProps: { mode: "solution" as LayoutMode, initial: "full" as SolutionLayout } },
    );
    expect(result.current.current).toEqual(presets.solution.full);
    act(() => result.current.resize("", 0.65));
    act(() => result.current.save("Custom"));
    rerender({ mode: "solution", initial: "focus" });
    expect(result.current.current?.root).toMatchObject({ ratio: 0.65 });
    rerender({ mode: "editor", initial: "focus" });
    expect(result.current.current).toBeNull();
    act(() => result.current.apply(presets.editor.left));
    rerender({ mode: "solution", initial: "focus" });
    expect(result.current.visible).toEqual(["solution", "solutionPdf"]);
    expect(result.current.saved[0].layout.root).toMatchObject({ ratio: 0.65 });
    act(() => result.current.apply(presets.solution.wide));
    rerender({ mode: "editor", initial: "last" });
    expect(result.current.current).toEqual(presets.editor.left);
    rerender({ mode: "solution", initial: "last" });
    expect(result.current.current).toEqual(presets.solution.wide);
  });

  it("keeps both documents alive through nested layouts, swaps, hide and maximize", () => {
    const view = render(<StrictMode><Workspace /></StrictMode>);
    const order = () => Array.from(view.container.querySelectorAll<HTMLElement>("[data-workspace-pane]"),
      (pane) => pane.dataset.workspacePane);
    const open = () => fireEvent.click(view.getByRole("button", { name: "workspace.layout" }));
    expect(order()).toEqual(["source", "solution"]);
    const original = view.getByLabelText("Original");
    const draft = view.getByLabelText("Draft") as HTMLTextAreaElement;
    fireEvent.change(draft, { target: { value: "unfinished solution" } });
    draft.setSelectionRange(2, 8);

    open();
    fireEvent.click(view.getByText("workspace.presets.full"));
    expect(order()).toEqual(["source", "pdf", "solution", "solutionPdf"]);
    fireEvent.click(view.getByRole("button", { name: "workspace.swap: workspace.pair.solution" }));
    fireEvent.click(view.getByRole("menuitem", { name: "workspace.pair.source" }));
    expect(order()).toEqual(["solution", "pdf", "source", "solutionPdf"]);
    const pane = (id: string) => within(view.getByRole("region", { name: `workspace.pair.${id}` }));
    fireEvent.click(pane("solution").getByLabelText("workspace.hide"));
    expect(draft.isConnected).toBe(false);
    fireEvent.click(pane("source").getByLabelText("workspace.maximize"));
    expect(order()).toEqual(["source"]);
    fireEvent.click(view.getByLabelText("workspace.restore"));
    expect(order()).toEqual(["pdf", "source", "solutionPdf"]);
    open();
    fireEvent.click(view.getByRole("checkbox", { name: "workspace.pair.solution" }));
    expect(order()).toEqual(["solution", "pdf", "source", "solutionPdf"]);
    expect(pane("source").getByLabelText("Original")).toBe(original);
    expect(pane("solution").getByLabelText("Draft")).toBe(draft);
    expect(draft).toHaveValue("unfinished solution");
    expect([draft.selectionStart, draft.selectionEnd]).toEqual([2, 8]);
  });

  it("resizes the right nested split even when its sibling is hidden", () => {
    const view = render(<Workspace />);
    fireEvent.click(view.getByRole("button", { name: "workspace.layout" }));
    fireEvent.click(view.getByText("workspace.presets.focus"));
    const splitter = view.getByRole("separator");
    fireEvent.keyDown(splitter, { key: "ArrowRight", shiftKey: true });
    expect(splitter).toHaveAttribute("aria-valuenow", "60");
    fireEvent.click(view.getByRole("button", { name: "workspace.layout" }));
    fireEvent.click(view.getByRole("checkbox", { name: "workspace.pair.source" }));
    const [outer, inner] = view.getAllByRole("separator");
    expect(outer).toHaveAttribute("aria-orientation", "horizontal");
    expect(outer).toHaveAttribute("aria-valuenow", "50");
    expect(inner).toHaveAttribute("aria-valuenow", "60");
  });

  it("isolates named layouts and remembers proportions but not temporary maximization", () => {
    const { result, rerender } = renderHook((mode: LayoutMode) => useWorkspaceLayout(mode), {
      initialProps: "editor" as LayoutMode,
    });
    expect(result.current.current).toBeNull();
    act(() => result.current.apply(presets.editor.top));
    act(() => result.current.resize("", 0.62));
    act(() => result.current.save("  Review  "));
    act(() => result.current.maximize("pdf"));
    rerender("solution");
    expect(result.current.saved).toEqual([]);
    expect(result.current.visible).toEqual(["source", "solution"]);
    act(() => result.current.save("Review"));
    rerender("editor");
    expect(result.current.visible).toEqual(["source", "pdf"]);
    expect(result.current.current?.root).toMatchObject({ first: "pdf", axis: "y", ratio: 0.62 });
    act(() => result.current.rotate());
    expect(result.current.splitAxis).toBe("x");
    expect(result.current.saved[0].layout.root).toMatchObject({ axis: "y", ratio: 0.62 });
    act(() => result.current.remove("Review"));
    expect(result.current.saved).toHaveLength(0);
    rerender("solution");
    expect(result.current.saved[0].layout).toEqual(presets.solution.code);
  });

  it("supports PDF-only mode without letting the user hide the last pane", () => {
    const { result } = renderHook(() => useWorkspaceLayout("editor"));
    act(() => result.current.apply(presets.editor.reading));
    act(() => result.current.toggle("pdf"));
    expect(result.current.visible).toEqual(["pdf"]);
    act(() => result.current.toggle("pdf", "source"));
    expect(result.current.visible).toEqual(["source"]);
    act(() => result.current.reveal("pdf"));
    expect(result.current.visible).toEqual(["source", "pdf"]);
  });

  it("reveals the solution preview independently and keeps both PDFs in reading mode", () => {
    const { result } = renderHook(() => useWorkspaceLayout("solution"));
    expect(result.current.visible).toEqual(["source", "solution"]);
    act(() => result.current.reveal("solutionPdf"));
    expect(result.current.visible).toEqual(["source", "solution", "solutionPdf"]);
    act(() => result.current.apply(result.current.choices.reading));
    expect(result.current.visible).toEqual(["pdf", "solutionPdf"]);
    act(() => result.current.toggle("solutionPdf"));
    expect(result.current.visible).toEqual(["pdf"]);
    act(() => result.current.apply(result.current.choices.full));
    expect(result.current.visible).toEqual(["source", "pdf", "solution", "solutionPdf"]);
  });

  it("rejects duplicate panes, invisible workspaces, invalid ratios and foreign presets", () => {
    for (const mode of ["editor", "solution"] as const) {
      for (const layout of Object.values(presets[mode])) expect(validLayout(layout, mode)).toBe(true);
    }
    const root = { first: "source", second: "pdf", axis: "x", ratio: 0.5 };
    const invalid = [
      { root, hidden: ["source", "pdf"] },
      { root: { ...root, first: "pdf" }, hidden: [] },
      { root: { ...root, ratio: 2 }, hidden: [] },
      presets.solution.full,
    ];
    localStorage.setItem("datatex-workspace-v1:editor", JSON.stringify({
      current: invalid[0],
      saved: invalid.map((layout) => ({ name: "broken", layout })),
    }));
    const { result } = renderHook(() => useWorkspaceLayout("editor"));
    expect(result.current.current).toBeNull();
    expect(result.current.saved).toEqual([]);
  });
});
