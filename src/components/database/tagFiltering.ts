import type { Tag, TagFilter } from "../../types/tags";

export interface TaggedResource {
  id: string;
  metadata?: Record<string, unknown> | null;
}

export const hasActiveTagFilter = (filter: TagFilter): boolean =>
  filter.allOf.length > 0 ||
  filter.anyOf.length > 0 ||
  filter.noneOf.length > 0;

export const resourceTagNames = (
  resource: TaggedResource,
  resourceTags: Record<string, Tag[]>,
): Set<string> => {
  const mapped = resourceTags[resource.id];
  if (mapped) {
    return new Set(mapped.map((tag) => tag.nameKey.trim().toLowerCase()));
  }
  const raw = resource.metadata?.customTags;
  const names = Array.isArray(raw)
    ? raw.filter((name): name is string => typeof name === "string")
    : [];
  return new Set(names.map((name) => name.trim().toLowerCase()));
};

/**
 * Client-side AND / OR / NOT tag filter. It runs before global search and
 * column filters, matching the order in DatabaseView.
 */
export function filterResourcesByTags<T extends TaggedResource>(
  resources: T[],
  resourceTags: Record<string, Tag[]>,
  filter: TagFilter,
): T[] {
  if (!hasActiveTagFilter(filter)) return resources;

  const allOf = filter.allOf.map((name) => name.trim().toLowerCase());
  const anyOf = filter.anyOf.map((name) => name.trim().toLowerCase());
  const noneOf = filter.noneOf.map((name) => name.trim().toLowerCase());

  return resources.filter((resource) => {
    const names = resourceTagNames(resource, resourceTags);
    if (!allOf.every((name) => names.has(name))) return false;
    if (anyOf.length > 0 && !anyOf.some((name) => names.has(name))) {
      return false;
    }
    if (noneOf.some((name) => names.has(name))) return false;
    return true;
  });
}
