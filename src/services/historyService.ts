import { invoke } from "@tauri-apps/api/core";

/**
 * Local file history (see `src-tauri/src/history.rs`).
 *
 * The backend sends `HistoryEntry` in camelCase; these types mirror it exactly,
 * so no field has to be read defensively in the UI.
 */

export interface HistoryEntry {
  id: string;
  filePath: string;
  contentHash: string;
  /** UTC timestamp, `YYYY-MM-DD HH:MM:SS` (no timezone suffix). */
  createdAt: string;
  summary: string | null;
  isManualSnapshot: boolean;
}

/** `"equal" | "delete" | "insert"` as produced by the Rust differ. */
export type DiffTag = "equal" | "delete" | "insert";

export interface DiffChange {
  tag: DiffTag;
  oldStart: number | null;
  oldEnd: number | null;
  newStart: number | null;
  newEnd: number | null;
  content: string;
}

export interface DiffStats {
  additions: number;
  deletions: number;
  unchanged: number;
}

export interface DiffResult {
  oldContent: string;
  newContent: string;
  changes: DiffChange[];
  stats: DiffStats;
}

/** Sentinel returned by the backend when the content did not change. */
export const HISTORY_NO_CHANGE = "no_change";

export const HISTORY_DEFAULT_LIMIT = 50;

export function getFileHistory(
  filePath: string,
  limit: number = HISTORY_DEFAULT_LIMIT,
): Promise<HistoryEntry[]> {
  return invoke<HistoryEntry[]>("get_file_history_cmd", { filePath, limit });
}

export function getSnapshotContent(snapshotId: string): Promise<string> {
  return invoke<string>("get_snapshot_content_cmd", { snapshotId });
}

/**
 * Diff the snapshot against the current content.
 *
 * Returns additions relative to the snapshot, i.e. lines that exist in the
 * current document but not in the snapshot.
 */
export function diffWithCurrent(
  snapshotContent: string,
  currentContent: string,
): Promise<DiffResult> {
  return invoke<DiffResult>("diff_with_current_cmd", {
    snapshotContent,
    currentContent,
  });
}

/** Restores the snapshot and returns `[filePath, content]` of the snapshot. */
export function restoreSnapshot(
  snapshotId: string,
): Promise<[string, string]> {
  return invoke<[string, string]>("restore_snapshot_cmd", { snapshotId });
}

export function deleteSnapshot(snapshotId: string): Promise<void> {
  return invoke<void>("delete_snapshot_cmd", { snapshotId });
}

/** Returns the new snapshot id, or `HISTORY_NO_CHANGE` for a deduplicated one. */
export function saveHistorySnapshot(
  filePath: string,
  content: string,
  options: { summary?: string | null; isManual?: boolean } = {},
): Promise<string> {
  return invoke<string>("save_history_snapshot_cmd", {
    filePath,
    content,
    summary: options.summary ?? null,
    isManual: options.isManual ?? false,
  });
}

/**
 * The backend formats `created_at` as UTC without a timezone suffix, which
 * `new Date()` would otherwise read as local time. Normalise before parsing.
 */
export function parseHistoryTimestamp(value: string): Date | null {
  if (!value) return null;
  const normalised = value.includes("T") ? value : value.replace(" ", "T");
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(normalised);
  const date = new Date(hasZone ? normalised : `${normalised}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}
