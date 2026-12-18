import type { Tag, TagFilter } from "../../types/tags";

export interface TaggedResource {
  id: string;
  metadata?: Record<string, unknown> | null;
}

export const hasActiveTagFilter = (filter: TagFilter): boolean =>
  filter.allOf.length > 0 ||
  filter.anyOf.length > 0 ||
  filter.noneOf.length > 0;

/**
 * Returns the matching keys for a resource: tag ids plus lowercase name keys
 * for mapped tags, or legacy lowercase names when no mapped rows exist.
 * Keeping name keys makes older name-based filters keep working.
 */
export const resourceTagNames = (
  resource: TaggedResource,
  resourceTags: Record<string, Tag[]>,
): Set<string> => {
  const mapped = resourceTags[resource.id];
  if (mapped) {
    const keys = new Set<string>();
    mapped.forEach((tag) => {
      if (tag.id) keys.add(tag.id.trim().toLowerCase());
      if (tag.nameKey) keys.add(tag.nameKey.trim().toLowerCase());
    });
    return keys;
  }
  const raw = resource.metadata?.customTags;
  const names = Array.isArray(raw)
    ? raw.filter((name): name is string => typeof name === "string")
    : [];
  return new Set(names.map((name) => name.trim().toLowerCase()));
};

/**
 * Client-side AND / OR / NOT tag filter. It runs before global search and
 * column filters, matching the order in DatabaseView. Filter entries can be
 * tag ids (preferred) or tag names.
 */
export function filterResourcesByTags<T extends TaggedResource>(
  resources: T[],
  resourceTags: Record<string, Tag[]>,
  filter: TagFilter,
): T[] {
  if (!hasActiveTagFilter(filter)) return resources;

  const normalize = (value: string) => value.trim().toLowerCase();
  const allOf = filter.allOf.map(normalize);
  const anyOf = filter.anyOf.map(normalize);
  const noneOf = filter.noneOf.map(normalize);

  return resources.filter((resource) => {
    const keys = resourceTagNames(resource, resourceTags);
    if (!allOf.every((key) => keys.has(key))) return false;
    if (anyOf.length > 0 && !anyOf.some((key) => keys.has(key))) {
      return false;
    }
    if (noneOf.some((key) => keys.has(key))) return false;
    return true;
  });
}
