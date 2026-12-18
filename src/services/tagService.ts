import { invoke } from "@tauri-apps/api/core";
import type {
  CreateTagRequest,
  Tag,
  TagFilter,
  UpdateTagRequest,
} from "../types/tags";

export const tagService = {
  listTags: () => invoke<Tag[]>("list_tags_cmd"),
  createTag: (request: CreateTagRequest) =>
    invoke<Tag>("create_tag_cmd", { request }),
  updateTag: (request: UpdateTagRequest) =>
    invoke<Tag>("update_tag_cmd", { request }),
  deleteTag: (id: string) => invoke<number>("delete_tag_cmd", { id }),
  mergeTags: (sourceIds: string[], targetId: string) =>
    invoke<number>("merge_tags_cmd", { request: { sourceIds, targetId } }),
  setFavorite: (id: string, favorite: boolean) =>
    invoke<void>("set_tag_favorite_cmd", { id, favorite }),
  getResourceTagsBulk: (collection?: string, resourceIds?: string[]) =>
    invoke<Record<string, Tag[]>>("get_resource_tags_bulk_cmd", {
      collection: collection ?? null,
      resourceIds: resourceIds ?? null,
    }),
  setResourceTags: (resourceId: string, tagIds: string[]) =>
    invoke<void>("set_resource_tags_cmd", { resourceId, tagIds }),
  setResourceTagsByNames: (resourceId: string, names: string[]) =>
    invoke<void>("set_resource_tags_by_names_cmd", { resourceId, names }),
  addTagsToResources: (resourceIds: string[], tagIds: string[]) =>
    invoke<number>("add_tags_to_resources_cmd", { resourceIds, tagIds }),
  removeTagsFromResources: (resourceIds: string[], tagIds: string[]) =>
    invoke<number>("remove_tags_from_resources_cmd", {
      resourceIds,
      tagIds,
    }),
  createAndAssignTag: (
    resourceIds: string[],
    name: string,
    color?: string,
  ) =>
    invoke<Tag>("create_and_assign_tag_cmd", {
      resourceIds,
      name,
      color: color ?? null,
    }),
  queryResourceIdsByTags: (filter: TagFilter & { types?: string[] }) =>
    invoke<string[]>("query_resource_ids_by_tags_cmd", { request: filter }),
};
