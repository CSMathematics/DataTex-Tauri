export type PaneId = "source" | "pdf" | "solution" | "solutionPdf";
export type LayoutMode = "editor" | "solution";
export type LayoutNode = PaneId | {
  axis: "x" | "y";
  ratio: number;
  first: LayoutNode;
  second: LayoutNode;
};
export interface Layout {
  root: LayoutNode;
  hidden: PaneId[];
}

const row = (first: LayoutNode, second: LayoutNode, ratio = 0.5): LayoutNode =>
  ({ axis: "x", first, second, ratio });
const column = (first: LayoutNode, second: LayoutNode): LayoutNode =>
  ({ axis: "y", first, second, ratio: 0.5 });

export const panes: Record<LayoutMode, PaneId[]> = {
  editor: ["source", "pdf"],
  solution: ["source", "pdf", "solution", "solutionPdf"],
};

// Keep hidden leaves in the tree. Reopening a pane restores its exact slot.
const full = row(column("source", "pdf"), column("solution", "solutionPdf"));
export const presets = {
  editor: {
    right: { root: row("source", "pdf", 0.55), hidden: [] },
    left: { root: row("pdf", "source", 0.45), hidden: [] },
    bottom: { root: column("source", "pdf"), hidden: [] },
    top: { root: column("pdf", "source"), hidden: [] },
    code: { root: row("source", "pdf"), hidden: ["pdf"] },
    reading: { root: row("source", "pdf"), hidden: ["source"] },
  },
  solution: {
    code: { root: full, hidden: ["pdf", "solutionPdf"] },
    full: { root: full, hidden: [] },
    byFile: { root: column(row("source", "pdf"), row("solution", "solutionPdf")), hidden: [] },
    writing: {
      root: row(column("source", "pdf"), column("solution", "solutionPdf"), 0.4),
      hidden: ["source"],
    },
    wide: {
      root: row(column("source", "pdf"), row("solution", "solutionPdf", 4 / 7), 0.3),
      hidden: ["source"],
    },
    reading: { root: full, hidden: ["source", "solution"] },
    focus: { root: column(row("source", "pdf"), row("solution", "solutionPdf")), hidden: ["source", "pdf"] },
  },
} satisfies Record<LayoutMode, Record<string, Layout>>;

export type SolutionLayout = "last" | keyof typeof presets.solution;

export function visibleTree(node: LayoutNode, hidden: PaneId[]): LayoutNode | null {
  if (typeof node === "string") return hidden.includes(node) ? null : node;
  const first = visibleTree(node.first, hidden);
  const second = visibleTree(node.second, hidden);
  if (!first || !second) return first ?? second;
  if (first === node.first && second === node.second) return node;
  return { ...node, first, second };
}

export function swapPanes(node: LayoutNode, a: PaneId, b: PaneId): LayoutNode {
  if (typeof node === "string") return node === a ? b : node === b ? a : node;
  return { ...node, first: swapPanes(node.first, a, b), second: swapPanes(node.second, a, b) };
}

export function resizeSplit(node: LayoutNode, path: string, ratio: number): LayoutNode {
  if (typeof node === "string") return node;
  if (!path) return { ...node, ratio };
  const side = path[0] === "0" ? "first" : "second";
  return { ...node, [side]: resizeSplit(node[side], path.slice(1), ratio) };
}

/** Stored layouts must contain exactly one of each pane, with at least one visible. */
export function validLayout(value: unknown, mode: LayoutMode): value is Layout {
  if (!value || typeof value !== "object") return false;
  const { root, hidden } = value as Layout;
  const remaining = new Set(panes[mode]);
  function visit(node: LayoutNode, depth: number): boolean {
    if (typeof node === "string") return remaining.delete(node);
    return Boolean(node && depth < panes[mode].length - 1 &&
      (node.axis === "x" || node.axis === "y") &&
      Number.isFinite(node.ratio) && node.ratio >= 0.1 && node.ratio <= 0.9 &&
      visit(node.first, depth + 1) && visit(node.second, depth + 1));
  }
  return Array.isArray(hidden) && hidden.length < remaining.size &&
    new Set(hidden).size === hidden.length && hidden.every((id) => remaining.has(id)) &&
    visit(root, 0) && remaining.size === 0;
}
