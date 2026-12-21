import { invoke } from "@tauri-apps/api/core";
import { readTextFile } from "@tauri-apps/plugin-fs";
import type { Resource } from "../../stores/databaseStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import type {
  Message,
  MessageAttachment,
  ResourceAttachment,
  SkillAttachment,
} from "../../stores/aiStore";
import { estimateTokens } from "../aiUsage";
import type { SkillDefinition } from "./aiAssets";
import { bestTextMatch, scoreTextMatch } from "./fuzzyMatch";

export const RESOURCE_ATTACHMENT_MAX_CHARS = 20_000;
export const RESOURCE_ATTACHMENTS_TOTAL_MAX_CHARS = 60_000;
export const SKILL_ATTACHMENT_MAX_CHARS = 12_000;
export const SKILL_ATTACHMENTS_TOTAL_MAX_CHARS = 24_000;
export const MAX_RESOURCE_ATTACHMENTS = 10;
export const MAX_SKILL_ATTACHMENTS = 6;

const RESOURCE_INDEX_TTL_MS = 30_000;

export interface DatabaseSuggestion {
  resourceId: string;
  title: string;
  path: string;
  collection: string;
  kind: string;
  snippet?: string;
}

export interface DraftAttachment {
  key: string;
  kind: "resource" | "skill";
  status: "loading" | "ready" | "error";
  label: string;
  meta?: string;
  attachment?: MessageAttachment;
  error?: string;
}

let resourceIndexCache: {
  key: string;
  fetchedAt: number;
  resources: Resource[];
} | null = null;

export function invalidateDatabaseResourceIndex(): void {
  resourceIndexCache = null;
}

export async function loadDatabaseResources(force = false): Promise<Resource[]> {
  const collections = useDatabaseStore
    .getState()
    .collections.map((collection) => collection.name)
    .filter(Boolean);
  if (collections.length === 0) return [];
  const key = [...collections].sort().join("\u0000");
  const now = Date.now();
  if (
    !force &&
    resourceIndexCache &&
    resourceIndexCache.key === key &&
    now - resourceIndexCache.fetchedAt < RESOURCE_INDEX_TTL_MS
  ) {
    return resourceIndexCache.resources;
  }
  const resources = await invoke<Resource[]>("get_resources_by_collections_cmd", {
    collections,
  });
  const rows = Array.isArray(resources) ? resources : [];
  resourceIndexCache = { key, fetchedAt: Date.now(), resources: rows };
  return rows;
}

export function resourceDisplayTitle(
  resource: Pick<Resource, "title" | "path">,
): string {
  const title = typeof resource.title === "string" ? resource.title.trim() : "";
  if (title) return title;
  const parts = (resource.path ?? "").split(/[\\/]/).filter(Boolean);
  const fileName = parts.length > 0 ? parts[parts.length - 1] : "";
  return fileName || resource.path || "Untitled";
}

export function toDatabaseSuggestion(resource: Resource): DatabaseSuggestion {
  return {
    resourceId: resource.id,
    title: resourceDisplayTitle(resource),
    path: resource.path ?? "",
    collection: resource.collection ?? "",
    kind: resource.kind ?? "",
  };
}

export function filterDatabaseResources(
  resources: Resource[],
  query: string,
  limit = 30,
): DatabaseSuggestion[] {
  const trimmed = query.trim();
  const scored: Array<{ suggestion: DatabaseSuggestion; score: number }> = [];
  for (const resource of resources) {
    const suggestion = toDatabaseSuggestion(resource);
    const score = bestTextMatch(trimmed, [
      suggestion.title,
      suggestion.path,
      suggestion.collection,
      suggestion.kind,
    ]);
    if (score === null) continue;
    // Prefer matches in the title/path over collection/kind-only matches.
    let adjusted = score;
    const titleScore = scoreTextMatch(suggestion.title, trimmed);
    const pathScore = scoreTextMatch(suggestion.path, trimmed);
    if (titleScore !== null) adjusted = Math.min(adjusted, titleScore);
    else if (pathScore !== null) adjusted = Math.min(adjusted, pathScore + 0.2);
    else adjusted += 2;
    scored.push({ suggestion, score: adjusted });
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      a.suggestion.title.localeCompare(b.suggestion.title) ||
      a.suggestion.path.localeCompare(b.suggestion.path),
  );
  return scored.slice(0, Math.max(0, limit)).map((entry) => entry.suggestion);
}

interface ContentSearchPayload {
  matches?: Array<{
    resource_id?: string;
    file_path?: string;
    file_name?: string;
    line_number?: number;
    line_content?: string;
  }>;
}

export async function searchDatabaseResourceContent(
  query: string,
  maxResults = 20,
): Promise<DatabaseSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  try {
    const result = await invoke<ContentSearchPayload>("search_database_files", {
      query: trimmed,
      caseSensitive: false,
      useRegex: false,
      fileTypes: [],
      collections: [],
      maxResults,
    });
    const matches = Array.isArray(result?.matches) ? result.matches : [];
    const seen = new Map<string, DatabaseSuggestion>();
    for (const match of matches) {
      const resourceId = String(match?.resource_id ?? "");
      const path = String(match?.file_path ?? "");
      const key = resourceId || path;
      if (!key || seen.has(key)) continue;
      const lineNumber = match?.line_number;
      const lineContent = String(match?.line_content ?? "").trim();
      const fileName = String(match?.file_name ?? "");
      seen.set(key, {
        resourceId,
        title: fileName || path,
        path,
        collection: "",
        kind: "",
        snippet: lineContent
          ? `L${lineNumber ?? "?"}: ${lineContent}`
          : undefined,
      });
    }
    return Array.from(seen.values());
  } catch {
    return [];
  }
}

export async function readDatabaseResourceText(path: string): Promise<string> {
  const normalized = path.replace(/\\/g, "/");
  const raw = await readTextFile(normalized);
  if (raw.includes("\u0000")) {
    throw new Error("binary");
  }
  return raw;
}

export function buildResourceAttachment(
  suggestion: DatabaseSuggestion,
  raw: string,
  usedChars: number,
): ResourceAttachment {
  const remaining =
    RESOURCE_ATTACHMENTS_TOTAL_MAX_CHARS - Math.max(0, usedChars);
  if (remaining <= 0) {
    throw new Error("budget");
  }
  const allowed = Math.min(RESOURCE_ATTACHMENT_MAX_CHARS, remaining);
  const truncated = raw.length > allowed;
  return {
    kind: "resource",
    resourceId: suggestion.resourceId,
    title: suggestion.title,
    path: suggestion.path,
    collection: suggestion.collection,
    resourceKind: suggestion.kind,
    content: truncated ? raw.slice(0, allowed) : raw,
    truncated: truncated || undefined,
    totalChars: raw.length,
  };
}

export function buildSkillAttachment(
  skill: SkillDefinition,
  usedChars: number,
): SkillAttachment {
  const remaining =
    SKILL_ATTACHMENTS_TOTAL_MAX_CHARS - Math.max(0, usedChars);
  if (remaining <= 0) {
    throw new Error("skill-budget");
  }
  const allowed = Math.min(SKILL_ATTACHMENT_MAX_CHARS, remaining);
  const truncated = skill.body.length > allowed;
  return {
    kind: "skill",
    id: skill.id,
    name: skill.name,
    description: skill.description || undefined,
    body: truncated ? skill.body.slice(0, allowed) : skill.body,
    source: skill.source,
    path: skill.path,
    truncated: truncated || undefined,
  };
}

function escapeAttribute(value: string): string {
  return (value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function buildModelContent(
  message: Pick<Message, "content" | "attachments">,
): string {
  const attachments = message.attachments ?? [];
  if (attachments.length === 0) return message.content;
  const skills = attachments.filter(
    (attachment): attachment is SkillAttachment => attachment.kind === "skill",
  );
  const files = attachments.filter(
    (attachment): attachment is ResourceAttachment =>
      attachment.kind === "resource",
  );
  const blocks: string[] = [];
  if (skills.length > 0) {
    blocks.push("[Loaded skills]");
    for (const skill of skills) {
      blocks.push(
        `<skill name="${escapeAttribute(skill.name)}" id="${escapeAttribute(skill.id)}">`,
      );
      blocks.push(skill.body);
      blocks.push("</skill>");
    }
    blocks.push("[/Loaded skills]");
  }
  if (files.length > 0) {
    blocks.push("[Attached database files]");
    for (const file of files) {
      blocks.push(
        `<file title="${escapeAttribute(file.title)}" path="${escapeAttribute(file.path)}" collection="${escapeAttribute(file.collection)}" kind="${escapeAttribute(file.resourceKind)}" resource_id="${escapeAttribute(file.resourceId)}" truncated="${file.truncated ? "true" : "false"}">`,
      );
      blocks.push(file.content);
      blocks.push("</file>");
    }
    blocks.push("[/Attached database files]");
  }
  if (blocks.length === 0) return message.content;
  const contextBlock = blocks.join("\n");
  return message.content.trim()
    ? `${contextBlock}\n\n${message.content}`
    : contextBlock;
}

export function estimateAttachmentsTokens(
  attachments: MessageAttachment[],
): number {
  if (attachments.length === 0) return 0;
  return estimateTokens(buildModelContent({ content: "", attachments }));
}
