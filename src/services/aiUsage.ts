import type { ModelInfo } from "./modelCatalog";

export interface UsageInfo {
  promptTokens?: number | null;
  completionTokens?: number | null;
  reasoningTokens?: number | null;
  cachedTokens?: number | null;
  totalTokens?: number | null;
  latencyMs?: number | null;
  rateLimitRemainingTokens?: number | null;
  rateLimitRemainingRequests?: number | null;
  rateLimitReset?: string | null;
}

export interface UsageAggregate {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  cachedTokens: number;
  totalTokens: number;
  costUsd: number;
  totalLatencyMs: number;
}

export const EMPTY_USAGE_AGGREGATE: UsageAggregate = {
  requests: 0,
  promptTokens: 0,
  completionTokens: 0,
  reasoningTokens: 0,
  cachedTokens: 0,
  totalTokens: 0,
  costUsd: 0,
  totalLatencyMs: 0,
};

export function dateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function usageBucketKey(
  providerId: string,
  modelId: string,
  date: string = dateKey(),
): string {
  return `${date}::${providerId}::${modelId}`;
}

function numeric(value: number | null | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function sumOptional(
  usages: UsageInfo[],
  pick: (usage: UsageInfo) => number | null | undefined,
): number | undefined {
  let found = false;
  let total = 0;
  for (const usage of usages) {
    const value = numeric(pick(usage));
    if (value !== undefined) {
      found = true;
      total += value;
    }
  }
  return found ? total : undefined;
}

export function combineUsage(usages: UsageInfo[]): UsageInfo | undefined {
  if (usages.length === 0) return undefined;
  let rateLimitRemainingTokens: number | undefined;
  let rateLimitRemainingRequests: number | undefined;
  let rateLimitReset: string | undefined;
  for (const usage of usages) {
    const tokens = numeric(usage.rateLimitRemainingTokens);
    if (tokens !== undefined) rateLimitRemainingTokens = tokens;
    const requests = numeric(usage.rateLimitRemainingRequests);
    if (requests !== undefined) rateLimitRemainingRequests = requests;
    if (usage.rateLimitReset) rateLimitReset = usage.rateLimitReset;
  }

  const combined: UsageInfo = {
    promptTokens: sumOptional(usages, (u) => u.promptTokens),
    completionTokens: sumOptional(usages, (u) => u.completionTokens),
    reasoningTokens: sumOptional(usages, (u) => u.reasoningTokens),
    cachedTokens: sumOptional(usages, (u) => u.cachedTokens),
    totalTokens: sumOptional(usages, (u) => u.totalTokens),
    latencyMs: sumOptional(usages, (u) => u.latencyMs),
    rateLimitRemainingTokens,
    rateLimitRemainingRequests,
    rateLimitReset,
  };
  if (
    combined.totalTokens === undefined &&
    combined.promptTokens === undefined &&
    combined.completionTokens === undefined
  ) {
    return undefined;
  }
  return combined;
}

export function estimateCostUsd(
  modelInfo: ModelInfo | undefined,
  usage: UsageInfo,
): number | undefined {
  const pricing = modelInfo?.pricing;
  if (!pricing) return undefined;
  const prompt = numeric(usage.promptTokens) ?? 0;
  const completion = numeric(usage.completionTokens) ?? 0;
  const cached = Math.min(prompt, numeric(usage.cachedTokens) ?? 0);
  if (prompt === 0 && completion === 0) return 0;

  const cachedPrice = pricing.cachedInputPerMillion ?? pricing.inputPerMillion;
  const cost =
    ((prompt - cached) * pricing.inputPerMillion +
      cached * cachedPrice +
      completion * pricing.outputPerMillion) /
    1_000_000;
  return cost;
}

export function addUsageToAggregate(
  aggregate: UsageAggregate | undefined,
  usage: UsageInfo,
  costUsd?: number,
): UsageAggregate {
  const base = aggregate ?? { ...EMPTY_USAGE_AGGREGATE };
  return {
    requests: base.requests + 1,
    promptTokens: base.promptTokens + (numeric(usage.promptTokens) ?? 0),
    completionTokens:
      base.completionTokens + (numeric(usage.completionTokens) ?? 0),
    reasoningTokens:
      base.reasoningTokens + (numeric(usage.reasoningTokens) ?? 0),
    cachedTokens: base.cachedTokens + (numeric(usage.cachedTokens) ?? 0),
    totalTokens: base.totalTokens + (numeric(usage.totalTokens) ?? 0),
    costUsd: base.costUsd + (costUsd ?? 0),
    totalLatencyMs: base.totalLatencyMs + (numeric(usage.latencyMs) ?? 0),
  };
}

/**
 * Rough, local token estimate. Used for the context meter until the provider
 * reports actual usage. Latin text averages ~4 chars/token, Greek/Cyrillic
 * and CJK text need more tokens per character.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let weighted = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x2e80) {
      weighted += 1.0;
    } else if (code > 0x7f) {
      weighted += 0.65;
    } else {
      weighted += 0.25;
    }
  }
  return Math.ceil(weighted);
}

export function formatTokenCount(tokens: number): string {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  }
  if (tokens >= 10_000) {
    return `${(tokens / 1000).toFixed(tokens >= 100_000 ? 0 : 1)}k`;
  }
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(1)}k`;
  }
  return String(Math.round(tokens));
}

export function formatUsd(value: number): string {
  if (value === 0) return "$0";
  if (value < 0.0001) return "<$0.0001";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

export function splitUsageBucketKey(key: string): {
  date: string;
  providerId: string;
  modelId: string;
} {
  const [date, providerId, modelId] = key.split("::");
  return {
    date: date ?? "",
    providerId: providerId ?? "",
    modelId: modelId ?? "",
  };
}

export interface ContextMessageLike {
  role: string;
  content: string;
  contextTokens?: number;
}

export interface ContextUsage {
  usedTokens: number;
  limitTokens?: number;
  reservedTokens: number;
  remainingTokens?: number;
  percent?: number;
  estimated: boolean;
  overLimit: boolean;
}

export const CONTEXT_OVERHEAD_TOKENS = 1200;

export function computeContextUsage(
  messages: ContextMessageLike[],
  draftInput: string,
  modelInfo: ModelInfo,
  generation: { maxOutputTokens?: number },
  summaryText?: string,
): ContextUsage {
  let base = 0;
  let estimated = true;
  let lastContextIndex = -1;

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const contextTokens = messages[index].contextTokens;
    if (typeof contextTokens === "number" && contextTokens > 0) {
      base = contextTokens;
      lastContextIndex = index;
      estimated = false;
      break;
    }
  }

  if (lastContextIndex === -1) {
    base = CONTEXT_OVERHEAD_TOKENS;
    if (summaryText?.trim()) {
      base += estimateTokens(summaryText) + 4;
    }
    for (const message of messages) {
      base += estimateTokens(message.content) + 4;
    }
  } else {
    for (let index = lastContextIndex + 1; index < messages.length; index += 1) {
      base += estimateTokens(messages[index].content) + 4;
    }
  }

  if (draftInput.trim()) {
    base += estimateTokens(draftInput) + 4;
    estimated = true;
  }

  const limitTokens = modelInfo.contextWindow;
  const reservedTokens =
    generation.maxOutputTokens && generation.maxOutputTokens > 0
      ? generation.maxOutputTokens
      : Math.min(
          modelInfo.maxOutputTokens ?? 4096,
          4096,
          limitTokens !== undefined ? Math.floor(limitTokens * 0.25) : 4096,
        );
  const remainingTokens =
    limitTokens !== undefined
      ? Math.max(0, limitTokens - base - reservedTokens)
      : undefined;
  const percent =
    limitTokens && limitTokens > 0
      ? Math.min(100, (base / limitTokens) * 100)
      : undefined;

  return {
    usedTokens: base,
    limitTokens,
    reservedTokens,
    remainingTokens,
    percent,
    estimated,
    overLimit:
      limitTokens !== undefined && base + reservedTokens > limitTokens,
  };
}
