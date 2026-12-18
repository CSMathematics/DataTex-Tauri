import { afterEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import {
  getProviderDefinition,
  isLocalBaseUrl,
  isValidBaseUrl,
  matchesProviderSearch,
  PROVIDER_DEFINITIONS,
} from "./aiProviders";
import {
  buildRuntimeProviderConfig,
  getProviderQuota,
  listProviderModels,
  saveProviderKey,
  deleteProviderKey,
} from "./providerService";
import { modelOverrideKey, resolveModelInfo } from "./modelCatalog";
import {
  buildLocalSummary,
  chunkMessagesForSummary,
  splitMessagesForCompaction,
  summarizeConversationForCompaction,
} from "./conversationCompaction";
import {
  addUsageToAggregate,
  combineUsage,
  computeContextUsage,
  dateKey,
  EMPTY_USAGE_AGGREGATE,
  estimateCostUsd,
  estimateTokens,
  formatTokenCount,
  splitUsageBucketKey,
  usageBucketKey,
} from "./aiUsage";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));
import {
  createDefaultProviderConfigs,
  migratePersistedAIState,
  useAIStore,
} from "../stores/aiStore";

afterEach(() => {
  useAIStore.setState({
    provider: "mock",
    providerConfigs: createDefaultProviderConfigs(),
    keyStatus: {},
    sessionKeys: {},
    keychainAvailable: null,
    legacySecrets: null,
    generation: { effort: "auto", showReasoning: true },
    modelOverrides: {},
    usageDaily: {},
    compaction: { enabled: true, thresholdPercent: 80, keepRecentMessages: 6 },
  });
});

describe("provider catalog", () => {
  it("contains the nine core providers and a custom endpoint", () => {
    const ids = PROVIDER_DEFINITIONS.map((definition) => definition.id);
    for (const id of [
      "openai",
      "gemini",
      "anthropic",
      "openrouter",
      "groq",
      "mistral",
      "deepseek",
      "xai",
      "ollama",
      "custom",
    ]) {
      expect(ids).toContain(id);
    }
    expect(PROVIDER_DEFINITIONS.filter((definition) => definition.popular)).toHaveLength(6);
  });

  it("searches by aliases and validates URLs", () => {
    const claude = getProviderDefinition("anthropic");
    expect(claude && matchesProviderSearch(claude, "claude")).toBe(true);
    expect(claude && matchesProviderSearch(claude, "gemini")).toBe(false);
    expect(isValidBaseUrl("https://api.example.com/v1/")).toBe(true);
    expect(isValidBaseUrl("not a url")).toBe(false);
    expect(isLocalBaseUrl("http://localhost:1234/v1")).toBe(true);
    expect(isLocalBaseUrl("https://api.example.com/v1")).toBe(false);
  });
});

describe("AI store migration", () => {
  it("moves v1 keys to transient legacy secrets and preserves models", () => {
    const migrated = migratePersistedAIState(
      {
        provider: "openai",
        openaiKey: "sk-old",
        openaiModel: "gpt-4.1",
        geminiKey: "gem-old",
        geminiModel: "gemini-2.5-flash",
        ollamaUrl: "http://192.168.1.4:11434",
        ollamaModel: "qwen2.5-coder",
        agents: [{ id: "a1", name: "Custom", description: "", systemPrompt: "" }],
        conversations: [{ id: "c1", title: "Chat", messages: [] }],
        activeConversationId: "c1",
      },
      1,
    );

    expect(migrated.provider).toBe("openai");
    expect(migrated.providerConfigs.openai.model).toBe("gpt-4.1");
    expect(migrated.providerConfigs.gemini.model).toBe("gemini-2.5-flash");
    expect(migrated.providerConfigs.ollama).toMatchObject({
      baseUrl: "http://192.168.1.4:11434",
      model: "qwen2.5-coder",
    });
    expect(migrated.legacySecrets).toEqual({
      openaiKey: "sk-old",
      geminiKey: "gem-old",
    });
    expect(migrated.openaiKey).toBeUndefined();
    expect(migrated.agents).toHaveLength(1);
    expect(migrated.conversations).toHaveLength(1);
  });
});

describe("runtime provider config", () => {
  it("uses stored config, catalog defaults and session keys", () => {
    useAIStore.setState({
      providerConfigs: {
        ...createDefaultProviderConfigs(),
        anthropic: { model: "claude-test" },
      },
      sessionKeys: { anthropic: "sk-session" },
    });

    const config = buildRuntimeProviderConfig("anthropic");
    expect(config).toEqual({
      provider: "anthropic",
      protocol: "anthropic",
      api_key: "sk-session",
      model: "claude-test",
      url: "https://api.anthropic.com/v1",
    });
  });

  it("falls back to suggested models outside the desktop runtime", async () => {
    const models = await listProviderModels("openai");
    expect(models).toContain("gpt-4o");
  });
});

describe("key storage flow", () => {
  it("saves keys to the keychain and falls back to session-only on failure", async () => {
    (window as any).__TAURI_INTERNALS__ = {};
    const invokeMock = vi.mocked(invoke);

    invokeMock.mockResolvedValueOnce(undefined);
    const saved = await saveProviderKey("openai", "sk-keychain");
    expect(saved).toEqual({ persisted: true });
    expect(invokeMock).toHaveBeenCalledWith("save_provider_key", {
      providerId: "openai",
      apiKey: "sk-keychain",
    });
    expect(useAIStore.getState().keyStatus.openai).toBe(true);
    expect(useAIStore.getState().sessionKeys.openai).toBeUndefined();
    expect(useAIStore.getState().keychainAvailable).toBe(true);

    invokeMock.mockRejectedValueOnce(new Error("keychain unavailable"));
    const fallback = await saveProviderKey("groq", "gsk-session");
    expect(fallback.persisted).toBe(false);
    expect(useAIStore.getState().sessionKeys.groq).toBe("gsk-session");
    expect(useAIStore.getState().keyStatus.groq).toBe(true);
    expect(useAIStore.getState().keychainAvailable).toBe(false);

    invokeMock.mockResolvedValueOnce(undefined);
    await deleteProviderKey("groq");
    expect(useAIStore.getState().sessionKeys.groq).toBeUndefined();
    expect(useAIStore.getState().keyStatus.groq).toBe(false);

    delete (window as any).__TAURI_INTERNALS__;
  });
});

describe("model metadata and usage helpers", () => {
  it("resolves curated metadata and applies user overrides", () => {
    const anthropic = resolveModelInfo("anthropic", "claude-sonnet-4-20250514");
    expect(anthropic.contextWindow).toBe(200000);
    expect(anthropic.supportsReasoning).toBe(true);
    expect(anthropic.supportsThinkingBudget).toBe(true);
    expect(anthropic.source).toBe("catalog");

    const overridden = resolveModelInfo("custom", "my-model", {
      contextWindow: 64000,
      supportsReasoning: true,
    });
    expect(overridden.contextWindow).toBe(64000);
    expect(overridden.supportsReasoning).toBe(true);
    expect(overridden.source).toBe("user");
  });

  it("estimates context usage, cost and combines usage events", () => {
    const info = resolveModelInfo("openai", "gpt-4o-mini");
    const usage = {
      promptTokens: 1000,
      completionTokens: 500,
      totalTokens: 1500,
      cachedTokens: 200,
      latencyMs: 1200,
    };
    const cost = estimateCostUsd(info, usage);
    expect(cost).toBeCloseTo((800 * 0.15 + 200 * 0.075 + 500 * 0.6) / 1_000_000, 10);

    const combined = combineUsage([
      { promptTokens: 100, completionTokens: 20, totalTokens: 120, latencyMs: 500 },
      { promptTokens: 200, completionTokens: 30, totalTokens: 230, latencyMs: 700, rateLimitRemainingTokens: 42 },
    ]);
    expect(combined).toMatchObject({
      promptTokens: 300,
      completionTokens: 50,
      totalTokens: 350,
      latencyMs: 1200,
      rateLimitRemainingTokens: 42,
    });

    const context = computeContextUsage(
      [
        { role: "user", content: "Hello" },
        { role: "assistant", content: "Hi", contextTokens: 1000 },
        { role: "user", content: "More" },
      ],
      "Draft",
      info,
      { maxOutputTokens: 500 },
    );
    expect(context.limitTokens).toBe(128000);
    expect(context.reservedTokens).toBe(500);
    expect(context.usedTokens).toBeGreaterThan(1000);
    expect(context.remainingTokens).toBeLessThan(128000);
    expect(estimateTokens("hello world")).toBeGreaterThan(0);
    expect(formatTokenCount(128000)).toBe("128k");
  });

  it("records usage aggregates in the store and respects model overrides", () => {
    useAIStore.setState({
      providerConfigs: {
        ...createDefaultProviderConfigs(),
        anthropic: { model: "claude-sonnet-4-20250514" },
      },
      generation: {
        effort: "high",
        thinkingBudget: 2048,
        maxOutputTokens: 1000,
        showReasoning: true,
      },
    });

    const config = buildRuntimeProviderConfig("anthropic");
    expect(config).toMatchObject({
      effort: "high",
      thinking: true,
      thinking_budget: 2048,
      max_output_tokens: 1000,
    });

    // Non-reasoning model: effort/thinking must not be sent.
    useAIStore.setState({
      providerConfigs: {
        ...createDefaultProviderConfigs(),
        openai: { model: "gpt-4o" },
      },
    });
    const openaiConfig = buildRuntimeProviderConfig("openai");
    expect(openaiConfig.effort).toBeUndefined();
    expect(openaiConfig.thinking).toBeUndefined();
    expect(openaiConfig.max_output_tokens).toBe(1000);

    useAIStore.getState().recordUsage("openai", "gpt-4o", {
      promptTokens: 1000,
      completionTokens: 500,
      totalTokens: 1500,
      latencyMs: 800,
    });
    const daily = useAIStore.getState().usageDaily;
    const bucketKey = usageBucketKey("openai", "gpt-4o", dateKey());
    expect(daily[bucketKey]).toMatchObject({
      requests: 1,
      promptTokens: 1000,
      completionTokens: 500,
      totalTokens: 1500,
    });
    expect(daily[bucketKey].costUsd).toBeGreaterThan(0);
    expect(splitUsageBucketKey(bucketKey).providerId).toBe("openai");

    // Override makes the model reasoning-capable.
    const key = modelOverrideKey("openai", "gpt-4o");
    useAIStore.getState().setModelOverride(key, { supportsReasoning: true });
    const overriddenConfig = buildRuntimeProviderConfig("openai");
    expect(overriddenConfig.effort).toBe("high");

    const aggregate = addUsageToAggregate({ ...EMPTY_USAGE_AGGREGATE }, { totalTokens: 10 });
    expect(aggregate.totalTokens).toBe(10);

    useAIStore.getState().clearUsageHistory();
    expect(useAIStore.getState().usageDaily).toEqual({});
  });

  it("returns an unavailable quota outside the desktop runtime", async () => {
    const quota = await getProviderQuota("openrouter");
    expect(quota.available).toBe(false);
  });
});

describe("conversation compaction", () => {
  const messages: Array<{ role: "user" | "assistant"; content: string }> = [
    { role: "user", content: "First question about a LaTeX table" },
    { role: "assistant", content: "Use tabularx for the table." },
    { role: "user", content: "How do I add a caption?" },
    { role: "assistant", content: "Wrap the tabular in table and use \\caption." },
    { role: "user", content: "Now fix the column widths." },
    { role: "assistant", content: "Use X columns with tabularx." },
    { role: "user", content: "Can you summarize the steps?" },
    { role: "assistant", content: "Load tabularx, add X columns and a caption." },
  ];

  it("splits older messages while keeping a user-aligned recent tail", () => {
    const split = splitMessagesForCompaction(messages, 4);
    expect(split.toSummarize).toHaveLength(4);
    expect(split.kept).toHaveLength(4);
    expect(split.kept[0].role).toBe("user");
    expect(split.kept[0].content).toContain("Now fix the column widths");

    const tight = splitMessagesForCompaction(messages, 1);
    expect(tight.kept).toHaveLength(2);
    expect(tight.kept[0].role).toBe("user");

    expect(splitMessagesForCompaction(messages.slice(0, 2), 4).toSummarize).toHaveLength(0);
  });

  it("chunks long transcripts and builds a local summary", () => {
    const longMessages = Array.from({ length: 8 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      content: `Message ${index} `.repeat(120),
    }));
    const chunks = chunkMessagesForSummary(longMessages, 400);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.reduce((total, chunk) => total + chunk.length, 0)).toBe(8);

    const summary = buildLocalSummary("Existing summary.", messages.slice(0, 2));
    expect(summary).toContain("Existing summary.");
    expect(summary).toContain("First question about a LaTeX table");
  });

  it("compacts a conversation in the store and accounts for the summary in context", async () => {
    const conversation = {
      id: "conv-1",
      title: "Tables",
      messages: messages.map((message, index) => ({
        ...message,
        createdAt: index,
        contextTokens: 5000,
      })),
      createdAt: 1,
      updatedAt: 1,
    };
    useAIStore.setState({
      conversations: [conversation],
      activeConversationId: "conv-1",
    });

    const split = splitMessagesForCompaction(conversation.messages, 4);
    const result = await summarizeConversationForCompaction({
      providerId: "mock",
      messages: split.toSummarize,
    });
    expect(result.summary.length).toBeGreaterThan(0);
    expect(result.usages).toEqual([]);

    useAIStore
      .getState()
      .compactConversation("conv-1", result.summary, split.kept, split.toSummarize.length);
    const updated = useAIStore.getState().conversations[0];
    expect(updated.summary).toBe(result.summary);
    expect(updated.summaryCoveredMessages).toBe(4);
    expect(updated.messages).toHaveLength(4);
    expect(updated.messages.every((message) => message.contextTokens === undefined)).toBe(true);

    const info = resolveModelInfo("openai", "gpt-4o");
    const context = computeContextUsage(
      updated.messages,
      "",
      info,
      { maxOutputTokens: 1000 },
      updated.summary,
    );
    expect(context.estimated).toBe(true);
    expect(context.usedTokens).toBeGreaterThan(1200);

    useAIStore.getState().clearMessages();
    const cleared = useAIStore.getState().conversations[0];
    expect(cleared.messages).toEqual([]);
    expect(cleared.summary).toBeUndefined();
    expect(cleared.summaryCoveredMessages).toBeUndefined();
  });
});
