import { create } from "zustand";

type Resource<T> = {
  value?: T;
  error?: string;
  loading: boolean;
  load: () => void;
};

// Share only the module or catalog across mounts, never document/session props.
// The first mounted consumer starts the request; failures remain retryable.
export function createPackageStudioResource<T>(fetch: () => Promise<T>) {
  return create<Resource<T>>((set, get) => ({
    loading: false,
    load: async () => {
      if (get().loading || get().value !== undefined) return;
      set({ loading: true, error: undefined });
      try {
        const value = await fetch();
        set({ value, loading: false });
      } catch (error) {
        set({ error: String(error), loading: false });
      }
    },
  }));
}
