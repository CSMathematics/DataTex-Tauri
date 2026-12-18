import { estimateTokens, UsageInfo } from "./aiUsage";
import { ModelInfo } from "./modelCatalog";
import {
  isTauriRuntime,
  summarizeConversationChunk,
} from "./providerService";

export interface CompactableMessage {
  role: string;
  content: string;
}

export interface CompactionSplit<T extends CompactableMessage> {
  toSummarize: T[];
  kept: T[];
}

export interface CompactionSummaryResult {
  summary: string;
  usages: UsageInfo[];
}

/**
 * Splits messages so older ones can be summarized while the kept tail starts
 * at a user message. Returns an empty `toSummarize` when there is nothing
 * safe to compact.
 */
export function splitMessagesForCompaction<T extends CompactableMessage>(
  messages: T[],
  keepRecent: number,
): CompactionSplit<T> {
  if (messages.length < 3) {
    return { toSummarize: [], kept: messages };
  }
  const targetKeep = Math.max(
    1,
    Math.min(messages.length, Math.floor(keepRecent) || 1),
  );
  let start = messages.length - targetKeep;
  while (start > 0 && start < messages.length && messages[start].role !== "user") {
    start += 1;
  }
  if (start >= messages.length) {
    let lastUser = -1;
    for (let index = messages.length - 1; index > 0; index -= 1) {
      if (messages[index].role === "user") {
        lastUser = index;
        break;
      }
    }
    if (lastUser > 0) {
      start = lastUser;
    } else {
      return { toSummarize: [], kept: messages };
    }
  }
  if (start <= 0) {
    return { toSummarize: [], kept: messages };
  }
  return {
    toSummarize: messages.slice(0, start),
    kept: messages.slice(start),
  };
}

function truncateToTokenBudget(content: string, budgetTokens: number): string {
  if (budgetTokens <= 0) return "…";
  if (estimateTokens(content) <= budgetTokens) return content;
  let length = Math.max(40, Math.floor(content.length * (budgetTokens / Math.max(1, estimateTokens(content)))));
  let result = `${content.slice(0, length).trimEnd()}…`;
  while (estimateTokens(result) > budgetTokens && result.length > 8) {
    length = Math.floor(length * 0.8);
    result = `${content.slice(0, Math.max(1, length)).trimEnd()}…`;
  }
  return result;
}

export function chunkMessagesForSummary(
  messages: CompactableMessage[],
  budgetTokens: number,
): CompactableMessage[][] {
  const budget = Math.max(400, budgetTokens);
  const chunks: CompactableMessage[][] = [];
  let current: CompactableMessage[] = [];
  let currentTokens = 0;

  for (const message of messages) {
    const role = message.role === "assistant" ? "Assistant" : "User";
    const lineOverhead = 8;
    const available = Math.max(120, budget - lineOverhead - 200);
    const content = truncateToTokenBudget(message.content, available);
    const cost = estimateTokens(`${role}: ${content}`) + lineOverhead;
    if (current.length > 0 && currentTokens + cost > budget) {
      chunks.push(current);
      current = [];
      currentTokens = 0;
    }
    current.push({ role: message.role, content });
    currentTokens += cost;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export function buildLocalSummary(
  previousSummary: string | undefined,
  messages: CompactableMessage[],
): string {
  const parts: string[] = [];
  if (previousSummary?.trim()) {
    parts.push(previousSummary.trim());
  }

  const excerpts: string[] = [];
  for (const message of messages) {
    const text = message.content.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const excerpt = text.length > 160 ? `${text.slice(0, 157).trimEnd()}…` : text;
    excerpts.push(
      `- ${message.role === "user" ? "User" : "Assistant"}: ${excerpt}`,
    );
    if (excerpts.length >= 16) break;
  }

  if (excerpts.length > 0) {
    parts.push(`Earlier conversation excerpts:\n${excerpts.join("\n")}`);
  }

  return parts.join("\n\n").trim();
}

export async function summarizeConversationForCompaction(options: {
  providerId: string;
  modelInfo?: ModelInfo;
  previousSummary?: string;
  messages: CompactableMessage[];
}): Promise<CompactionSummaryResult> {
  const { providerId, modelInfo, previousSummary, messages } = options;

  if (providerId === "mock" || !isTauriRuntime()) {
    return {
      summary: buildLocalSummary(previousSummary, messages),
      usages: [],
    };
  }

  const budget = Math.max(
    1200,
    Math.min(
      24_000,
      Math.floor((modelInfo?.contextWindow ?? 16_000) * 0.45 - 1200),
    ),
  );
  const chunks = chunkMessagesForSummary(messages, budget);
  if (chunks.length === 0) {
    throw new Error("No conversation content to summarize.");
  }

  let rollingSummary = previousSummary?.trim() ?? "";
  const usages: UsageInfo[] = [];
  for (const chunk of chunks) {
    const response = await summarizeConversationChunk(
      providerId,
      chunk,
      rollingSummary || undefined,
    );
    const summary = response.summary?.trim();
    if (!summary) {
      throw new Error("Provider returned an empty summary.");
    }
    rollingSummary = summary;
    if (response.usage) usages.push(response.usage);
  }

  return { summary: rollingSummary, usages };
}
