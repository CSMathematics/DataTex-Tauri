import { create } from "zustand";
import { tagService } from "../services/tagService";
import {
  EMPTY_TAG_FILTER,
  type CreateTagRequest,
  type Tag,
  type TagFilter,
  type UpdateTagRequest,
} from "../types/tags";

interface TagState {
  tags: Tag[];
  resourceTags: Record<string, Tag[]>;
  loading: boolean;
  error: string | null;
  selectedTagId: string | null;
  tableTagFilter: TagFilter;
  setSelectedTagId: (id: string | null) => void;
  setTableTagFilter: (filter: TagFilter) => void;
  loadTags: () => Promise<void>;
  loadResourceTags: () => Promise<void>;
  refresh: () => Promise<void>;
  createTag: (request: CreateTagRequest) => Promise<Tag>;
  updateTag: (request: UpdateTagRequest) => Promise<Tag>;
  deleteTag: (id: string) => Promise<number>;
  mergeTags: (sourceIds: string[], targetId: string) => Promise<number>;
  setFavorite: (id: string, favorite: boolean) => Promise<void>;
  addTagsToResources: (resourceIds: string[], tagIds: string[]) => Promise<number>;
  removeTagsFromResources: (resourceIds: string[], tagIds: string[]) => Promise<number>;
  createAndAssignTag: (resourceIds: string[], name: string) => Promise<Tag>;
  setResourceTagsByNames: (resourceId: string, names: string[]) => Promise<void>;
  tagsByName: () => Map<string, Tag>;
  tagsById: () => Map<string, Tag>;
}

export const useTagStore = create<TagState>((set, get) => ({
  tags: [],
  resourceTags: {},
  loading: false,
  error: null,
  selectedTagId: null,
  tableTagFilter: EMPTY_TAG_FILTER,

  setSelectedTagId: (id) => set({ selectedTagId: id }),
  setTableTagFilter: (filter) => set({ tableTagFilter: filter }),

  loadTags: async () => {
    set({ loading: true, error: null });
    try {
      const tags = await tagService.listTags();
      set({ tags, loading: false });
    } catch (error) {
      set({ loading: false, error: String(error) });
      console.warn("Failed to load tags:", error);
    }
  },

  loadResourceTags: async () => {
    try {
      const resourceTags = await tagService.getResourceTagsBulk();
      set({ resourceTags });
    } catch (error) {
      console.warn("Failed to load resource tags:", error);
    }
  },

  refresh: async () => {
    await Promise.all([get().loadTags(), get().loadResourceTags()]);
  },

  createTag: async (request) => {
    const tag = await tagService.createTag(request);
    await get().loadTags();
    return tag;
  },

  updateTag: async (request) => {
    const tag = await tagService.updateTag(request);
    await get().refresh();
    return tag;
  },

  deleteTag: async (id) => {
    const affected = await tagService.deleteTag(id);
    if (get().selectedTagId === id) set({ selectedTagId: null });
    await get().refresh();
    return affected;
  },

  mergeTags: async (sourceIds, targetId) => {
    const affected = await tagService.mergeTags(sourceIds, targetId);
    if (sourceIds.includes(get().selectedTagId || "")) {
      set({ selectedTagId: targetId });
    }
    await get().refresh();
    return affected;
  },

  setFavorite: async (id, favorite) => {
    await tagService.setFavorite(id, favorite);
    await get().loadTags();
  },

  addTagsToResources: async (resourceIds, tagIds) => {
    const affected = await tagService.addTagsToResources(resourceIds, tagIds);
    await get().refresh();
    return affected;
  },

  removeTagsFromResources: async (resourceIds, tagIds) => {
    const affected = await tagService.removeTagsFromResources(
      resourceIds,
      tagIds,
    );
    await get().refresh();
    return affected;
  },

  setResourceTagsByNames: async (resourceId, names) => {
    await tagService.setResourceTagsByNames(resourceId, names);
    await get().refresh();
  },

  createAndAssignTag: async (resourceIds, name) => {
    const tag = await tagService.createAndAssignTag(resourceIds, name);
    await get().refresh();
    return tag;
  },

  tagsByName: () => {
    const map = new Map<string, Tag>();
    for (const tag of get().tags) map.set(tag.nameKey, tag);
    return map;
  },

  tagsById: () => {
    const map = new Map<string, Tag>();
    for (const tag of get().tags) map.set(tag.id, tag);
    return map;
  },
}));
