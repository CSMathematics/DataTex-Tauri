import { create } from "zustand";

/**
 * One file that the user picked in the database table for insertion into a
 * document. The basket keeps the order in which the files were added, because
 * that order is the order of the inserted text.
 */
export interface InsertBasketItem {
  id: string;
  path: string;
  title?: string;
  kind?: string;
  /** Collection of the file, used for a new document from the basket. */
  collection?: string;
}

interface InsertBasketState {
  items: InsertBasketItem[];
  add: (item: InsertBasketItem) => void;
  addMany: (items: InsertBasketItem[]) => void;
  remove: (id: string) => void;
  toggle: (item: InsertBasketItem) => void;
  /** Moves an item by `offset` places. The order is the insert order. */
  move: (id: string, offset: number) => void;
  clear: () => void;
}

export const useInsertBasketStore = create<InsertBasketState>((set) => ({
  items: [],

  add: (item) =>
    set((state) => {
      if (state.items.some((existing) => existing.id === item.id)) {
        return state;
      }
      return { items: [...state.items, item] };
    }),

  addMany: (items) =>
    set((state) => {
      const known = new Set(state.items.map((item) => item.id));
      const additions = items.filter((item) => {
        if (known.has(item.id)) return false;
        known.add(item.id);
        return true;
      });
      if (additions.length === 0) return state;
      return { items: [...state.items, ...additions] };
    }),

  remove: (id) =>
    set((state) => ({
      items: state.items.filter((item) => item.id !== id),
    })),

  toggle: (item) =>
    set((state) =>
      state.items.some((existing) => existing.id === item.id)
        ? { items: state.items.filter((existing) => existing.id !== item.id) }
        : { items: [...state.items, item] },
    ),

  move: (id, offset) =>
    set((state) => {
      const index = state.items.findIndex((item) => item.id === id);
      const target = index + offset;
      if (index === -1 || target < 0 || target >= state.items.length) {
        return state;
      }
      const items = [...state.items];
      const [moved] = items.splice(index, 1);
      items.splice(target, 0, moved);
      return { items };
    }),

  clear: () => set({ items: [] }),
}));
