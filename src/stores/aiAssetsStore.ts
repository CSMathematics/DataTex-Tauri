import { create } from "zustand";
import {
  loadAiAssetCatalog,
  type AiAssetWarning,
  type PromptCommandDefinition,
  type SkillDefinition,
} from "../services/ai/aiAssets";

interface AIAssetsState {
  skills: SkillDefinition[];
  commands: PromptCommandDefinition[];
  warnings: AiAssetWarning[];
  globalRoot: string;
  projectRoots: string[];
  loaded: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  ensureLoaded: () => Promise<void>;
}

let refreshSeq = 0;
let pendingRefresh: Promise<void> | null = null;

export const useAIAssetsStore = create<AIAssetsState>((set, get) => {
  const runRefresh = async () => {
    const seq = ++refreshSeq;
    set({ loading: true, error: null });
    try {
      const result = await loadAiAssetCatalog();
      if (seq !== refreshSeq) return;
      set({
        skills: result.catalog.skills,
        commands: result.catalog.commands,
        warnings: result.catalog.warnings,
        globalRoot: result.globalRoot,
        projectRoots: result.projectRoots,
        loaded: true,
        loading: false,
        error: null,
      });
    } catch (error) {
      if (seq !== refreshSeq) return;
      set({
        loading: false,
        loaded: true,
        error: String((error as { message?: string })?.message ?? error),
      });
    }
  };

  return {
    skills: [],
    commands: [],
    warnings: [],
    globalRoot: "",
    projectRoots: [],
    loaded: false,
    loading: false,
    error: null,
    refresh: () => {
      if (pendingRefresh) return pendingRefresh;
      const run = runRefresh();
      const tracked = run.finally(() => {
        if (pendingRefresh === tracked) pendingRefresh = null;
      });
      pendingRefresh = tracked;
      return tracked;
    },
    ensureLoaded: () => {
      if (get().loaded) return Promise.resolve();
      return get().refresh();
    },
  };
});

export function resetAIAssetsStoreForTests(): void {
  refreshSeq += 1;
  pendingRefresh = null;
  useAIAssetsStore.setState({
    skills: [],
    commands: [],
    warnings: [],
    globalRoot: "",
    projectRoots: [],
    loaded: false,
    loading: false,
    error: null,
  });
}
