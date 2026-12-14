import type { InsertBasketItem } from "../stores/insertBasketStore";

const STORAGE_KEY = "datatex.insertBasket.sets.v1";

export interface BasketSet {
  name: string;
  items: InsertBasketItem[];
  savedAt: number;
}

const readAll = (): BasketSet[] => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is BasketSet =>
        Boolean(
          entry &&
            typeof entry === "object" &&
            typeof (entry as BasketSet).name === "string" &&
            Array.isArray((entry as BasketSet).items),
        ),
    );
  } catch {
    return [];
  }
};

const writeAll = (sets: BasketSet[]) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sets));
  } catch {
    // A full or blocked storage must not break the basket.
  }
};

export const loadBasketSets = (): BasketSet[] =>
  readAll().sort((a, b) => a.name.localeCompare(b.name, "el"));

/** Adds or replaces a set with the same name. */
export const saveBasketSet = (name: string, items: InsertBasketItem[]) => {
  const trimmed = name.trim();
  if (!trimmed) return;
  const sets = readAll().filter((set) => set.name !== trimmed);
  sets.push({ name: trimmed, items, savedAt: Date.now() });
  writeAll(sets);
};

export const deleteBasketSet = (name: string) => {
  writeAll(readAll().filter((set) => set.name !== name));
};
