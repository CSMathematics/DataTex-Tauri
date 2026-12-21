import { useCallback, useEffect, useState } from "react";
import {
  panes, presets, resizeSplit, swapPanes, validLayout,
  type Layout, type LayoutMode, type PaneId, type SolutionLayout,
} from "./layoutPresets";

interface Preferences {
  current: Layout | null;
  saved: { name: string; layout: Layout }[];
}

function readPreferences(key: string, mode: LayoutMode, initial: SolutionLayout): Preferences {
  const preset = mode === "solution" && initial !== "last" ? presets.solution[initial] : null;
  const fallback = mode === "solution" ? presets.solution.code : null;
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "null");
    const saved = Array.isArray(data?.saved) ? data.saved.filter((entry: Preferences["saved"][number]) =>
      typeof entry?.name === "string" && entry.name.trim() && validLayout(entry.layout, mode)) : [];
    return { current: preset ?? (validLayout(data?.current, mode) ? data.current : fallback), saved };
  } catch {
    return { current: preset ?? fallback, saved: [] };
  }
}

/** One controller per workspace mode. Maximizing is temporary, never persisted. */
export function useWorkspaceLayout(mode: LayoutMode, initial: SolutionLayout = "last") {
  const key = `datatex-workspace-v1:${mode}`;
  const [preferences, setPreferences] = useState(() => readPreferences(key, mode, initial));
  const [loadedKey, setLoadedKey] = useState(key);
  const [maximized, setMaximized] = useState<PaneId | null>(null);
  // Switch before rendering slots or persisting under the other mode's key.
  if (loadedKey !== key) {
    setLoadedKey(key);
    setPreferences(readPreferences(key, mode, initial));
    setMaximized(null);
  }
  const { current, saved } = preferences;
  const available = panes[mode];
  const visible = maximized ? [maximized] : available.filter((id) => !current?.hidden.includes(id));
  const root = current?.root;
  const splitAxis = typeof root === "object" ? root.axis : undefined;

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(preferences));
    } catch {
      // Storage may be disabled in an embedded webview. Keep session state.
    }
  }, [key, preferences]);

  const apply = useCallback((layout: Layout | null) => {
    if (layout && !validLayout(layout, mode)) return;
    setMaximized(null);
    setPreferences((prev) => ({ ...prev, current: layout }));
  }, [mode]);

  const reveal = useCallback((id: PaneId) => {
    setMaximized((previous) => previous === id ? previous : null);
    setPreferences((prev) => {
      if (!prev.current?.hidden.includes(id)) return prev;
      return { ...prev, current: {
        ...prev.current, hidden: prev.current.hidden.filter((pane) => pane !== id),
      } };
    });
  }, []);

  function toggle(id: PaneId, fallback?: PaneId) {
    if (!current || !available.includes(id)) return;
    if (!visible.includes(id)) return reveal(id);
    if (visible.length === 1 && fallback && available.includes(fallback) && fallback !== id) {
      apply({ ...current, hidden: [...current.hidden.filter((pane) => pane !== fallback), id] });
    } else if (maximized) {
      setMaximized(null);
    } else if (visible.length > 1) {
      apply({ ...current, hidden: [...current.hidden, id] });
    }
  }

  const rotate = useCallback(() => {
    if (typeof root !== "object" || !current) return;
    apply({
      root: { ...root, axis: root.axis === "x" ? "y" : "x" },
      hidden: mode === "editor" ? [] : current.hidden,
    });
  }, [apply, current, mode, root]);

  return {
    mode, current, saved, available, visible, maximized, apply, toggle, reveal,
    choices: presets[mode] as Record<string, Layout>,
    splitAxis, rotate,
    maximize(id: PaneId) {
      if (visible.includes(id)) setMaximized((prev) => prev === id ? null : id);
    },
    swap(a: PaneId, b: PaneId) {
      if (!current || a === b || !available.includes(a) || !available.includes(b)) return;
      apply({
        root: swapPanes(current.root, a, b),
        hidden: current.hidden.map((id) => id === b ? a : id === a ? b : id),
      });
      if (maximized) setMaximized(maximized === a ? b : maximized === b ? a : maximized);
    },
    resize(path: string, ratio: number) {
      if (current) apply({ ...current, root: resizeSplit(current.root, path, ratio) });
    },
    save(name: string) {
      if (!current || !name.trim()) return;
      const entry = { name: name.trim(), layout: current };
      setPreferences({ current, saved: [...preferences.saved.filter((item) => item.name !== entry.name), entry] });
    },
    remove(name: string) {
      setPreferences({ current, saved: preferences.saved.filter((item) => item.name !== name) });
    },
  };
}

export type LayoutController = ReturnType<typeof useWorkspaceLayout>;
