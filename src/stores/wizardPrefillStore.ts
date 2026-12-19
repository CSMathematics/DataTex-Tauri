import { create } from "zustand";

export type WizardPrefillId =
  | "table"
  | "tabularray"
  | "math"
  | "graphicx"
  | "fancyhdr"
  | "pstricks"
  | "tikz";

interface WizardPrefillState {
  wizard: WizardPrefillId | null;
  data: Record<string, unknown>;
  revision: number;
  setPrefill: (wizard: WizardPrefillId | null, data?: Record<string, unknown>) => void;
}

export const useWizardPrefillStore = create<WizardPrefillState>((set) => ({
  wizard: null,
  data: {},
  revision: 0,
  setPrefill: (wizard, data = {}) =>
    set((state) => ({
      wizard,
      data,
      revision: state.revision + 1,
    })),
}));
