export const TAG_PALETTE = [
  "#e8590c",
  "#d6336c",
  "#7950f2",
  "#4263eb",
  "#1c7ed6",
  "#0ca678",
  "#74b816",
  "#f08c00",
  "#f76707",
  "#ae3ec9",
  "#1098ad",
  "#e03131",
] as const;

export interface Tag {
  id: string;
  name: string;
  nameKey: string;
  color?: string | null;
  icon?: string | null;
  description?: string | null;
  parentId?: string | null;
  isGroup?: boolean;
  sortOrder: number;
  isFavorite: boolean;
  archived: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
  total: number;
  files: number;
  documents: number;
  tables: number;
  figures: number;
  commands: number;
  packages: number;
  classes: number;
  preambles: number;
  bibliography: number;
  bibEntries: number;
}

export interface CreateTagRequest {
  name: string;
  color?: string | null;
  icon?: string | null;
  description?: string | null;
  parentId?: string | null;
  isGroup?: boolean;
}

export interface UpdateTagRequest {
  id: string;
  name?: string;
  color?: string | null;
  icon?: string | null;
  description?: string | null;
  parentId?: string | null;
  archived?: boolean;
  isFavorite?: boolean;
}

export interface TagFilter {
  allOf: string[];
  anyOf: string[];
  noneOf: string[];
}

export const EMPTY_TAG_FILTER: TagFilter = { allOf: [], anyOf: [], noneOf: [] };

export interface ReorderTagItem {
  id: string;
  sort_order: number;
  parent_id: string | null;
}
