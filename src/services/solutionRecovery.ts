import type { SolutionFile } from "../components/workspace/useSolutionLibrary";

// Keep the v1 source key until the first permanent save succeeds.
export const recoveryKey = (source: string, file?: SolutionFile) => file?.path
  ? `datatex-solution-edit-v1:${file.id}` : `datatex-solution-draft-v1:${source}`;
export const pending = new Map<string, string>();
export const selectedKey = (source: string) => `datatex-selected-solution:${source}`;

export function read(key: string) {
  try { return pending.get(key) ?? localStorage.getItem(key); }
  catch { return pending.get(key); }
}

// Saved solutions already have path-independent IDs. Only the local draft
// and the active selection need to follow the source on a filesystem rename.
export function moveSolutionRecovery(from: string, to: string) {
  for (const key of [selectedKey, recoveryKey]) {
    const value = read(key(from));
    if (!value || read(key(to))) continue;
    try {
      localStorage.setItem(key(to), value);
      localStorage.removeItem(key(from));
      pending.delete(key(from));
    } catch {
      pending.set(key(to), value);
    }
  }
}

export function recovered(source: string, file?: SolutionFile) {
  const saved = file?.content ?? "";
  const raw = read(recoveryKey(source, file));
  if (!file?.path) return { text: raw ?? "", baseline: "" };
  if (raw && !file.finalized) {
    try {
      const { text, baseline } = JSON.parse(raw);
      if (typeof text === "string" && typeof baseline === "string" && text !== saved) {
        return { text, baseline };
      }
    } catch { /* An invalid recovery record cannot replace the saved file. */ }
  }
  return { text: saved, baseline: saved };
}
