/**
 * Path helpers for the database file tree.
 *
 * The tree is built from `resources` rows whose `path` keeps whatever separator
 * the backend stored (on Windows that is `\`), while the nodes themselves are
 * keyed by normalised `/` paths. Every comparison across those two sources has
 * to go through `normalizeTreePath`, otherwise a nested file is simply not found.
 */

/** Collapse `\` to `/` and drop a trailing separator. */
export function normalizeTreePath(path: string | null | undefined): string {
  return (path ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
}

/** True when `childPath` is `parentPath` itself or lives inside it. */
export function isPathInside(
  parentPath: string | null | undefined,
  childPath: string | null | undefined,
): boolean {
  const parent = normalizeTreePath(parentPath);
  const child = normalizeTreePath(childPath);
  if (!parent) return false;
  return child === parent || child.startsWith(parent + "/");
}

/**
 * Name of the collection that owns `path`.
 *
 * Collections are the tree roots and each one has a physical root path. The
 * deepest matching root wins, so a collection nested inside another resolves to
 * the closer one. Returns "" when no root contains the path.
 */
export function findCollectionNameForPath(
  collections: ReadonlyArray<{ name: string; path?: string | null }>,
  path: string,
): string {
  let bestName = "";
  let bestLength = -1;
  for (const collection of collections) {
    const root = normalizeTreePath(collection.path);
    if (!root) continue;
    if (!isPathInside(root, path)) continue;
    if (root.length > bestLength) {
      bestName = collection.name;
      bestLength = root.length;
    }
  }
  return bestName;
}

/**
 * Folder that receives a "New file" / "New folder" created from `nodePath`:
 * the folder itself for a folder node, or its parent for a file node.
 */
export function creationTargetPath(
  nodePath: string,
  isFolder: boolean,
): string {
  if (isFolder) return nodePath;
  return nodePath.replace(/[\\/][^\\/]*$/, "");
}

/**
 * Validates a name typed into the inline "new item" input.
 * Returns a reason key when the name is unusable, otherwise null.
 */
export function validateItemName(
  rawName: string,
): "required" | "separator" | null {
  const name = rawName.trim();
  if (!name) return "required";
  if (/[\\/]/.test(name)) return "separator";
  return null;
}

/**
 * Builds the full path for a new item. Files get the LaTeX default extension
 * when the user omits one; folders keep the name as typed.
 */
export function buildNewItemPath(
  parentPath: string,
  rawName: string,
  type: "file" | "folder",
): string {
  const parent = parentPath.replace(/[\\/]+$/, "");
  const separator = parentPath.includes("\\") ? "\\" : "/";
  const name = rawName.trim();
  const finalName =
    type === "file" && !name.includes(".") ? `${name}.tex` : name;
  return `${parent}${separator}${finalName}`;
}
