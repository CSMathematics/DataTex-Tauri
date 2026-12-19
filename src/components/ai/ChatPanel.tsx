import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollArea } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconArrowDown,
  IconSparkles,
} from "@tabler/icons-react";
import {
  currentProvider,
  getCurrentAgentRunId,
  stopCurrentAgentRun,
} from "../../services/aiService";
import {
  getProviderDefinition,
  getProviderDisplayName,
  PROVIDER_DEFINITIONS,
} from "../../services/aiProviders";
import { Message, ToolCallTrace, useAIStore } from "../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import {
  combineUsage,
  computeContextUsage,
  ContextUsage,
  estimateTokens,
  UsageInfo,
} from "../../services/aiUsage";
import {
  modelOverrideKey,
  resolveModelInfo,
} from "../../services/modelCatalog";
import { toErrorMessage } from "../../services/providerService";
import {
  splitMessagesForCompaction,
  summarizeConversationForCompaction,
} from "../../services/conversationCompaction";
import { MessageItem } from "./MessageItem";
import { ConversationSummary } from "./ConversationSummary";
import { WorkLog, WorkLogEntry } from "./WorkLog";
import { ChatComposer, ModelOptionGroup } from "./ChatComposer";
import styles from "./ChatPanel.module.css";

interface ChatPanelProps {
  onInsertCode: (code: string) => void;
  onOpenSettings?: (target?: "providers" | "usage") => void;
}

const SUGGESTION_KEYS = [
  "ai.suggestion1",
  "ai.suggestion2",
  "ai.suggestion3",
] as const;

const SUMMARY_HISTORY_PREFIX =
  "Summary of earlier conversation (older messages were compacted):";

const EMPTY_MESSAGES = [] as Message[];

function contentWithToolHistory(message: Message): string {
  if (message.role !== "assistant" || !message.toolCalls?.length) {
    return message.content;
  }
  const traceLines = message.toolCalls
    .map((trace) => {
      const result = (trace.resultPreview ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 800);
      return `- ${trace.name} [${trace.status}]${result ? `: ${result}` : ""}`;
    })
    .join("\n")
    .slice(0, 3000);
  if (!traceLines) return message.content;
  return `${message.content}\n\n[Tool executions from this turn]\n${traceLines}`;
}

function applyDraftToContextUsage(
  base: ContextUsage,
  draftInput: string,
): ContextUsage {
  if (!draftInput.trim()) return base;
  const usedTokens = base.usedTokens + estimateTokens(draftInput) + 4;
  const limitTokens = base.limitTokens;
  const reservedTokens = base.reservedTokens;
  const remainingTokens =
    limitTokens !== undefined
      ? Math.max(0, limitTokens - usedTokens - reservedTokens)
      : undefined;
  const percent =
    limitTokens && limitTokens > 0
      ? Math.min(100, (usedTokens / limitTokens) * 100)
      : undefined;
  return {
    usedTokens,
    limitTokens,
    reservedTokens,
    remainingTokens,
    percent,
    estimated: true,
    overLimit:
      limitTokens !== undefined && usedTokens + reservedTokens > limitTokens,
  };
}

const ChatPanelComponent: React.FC<ChatPanelProps> = ({
  onInsertCode,
  onOpenSettings,
}) => {
  const { t } = useTranslation();
  const {
    activeConversationId,
    activeMessages,
    activeSummary,
    activeSummaryCovered,
    activeSummaryUpdatedAt,
    hasConversations,
    addMessageToConversation,
    deleteMessage,
    provider,
    setProvider,
    providerConfigs,
    updateProviderConfig,
    generation,
    setGeneration,
    modelOverrides,
    providerModels,
    compaction,
    createConversation,
    updateConversationTitle,
  } = useAIStore(
    useShallow((state) => {
      const active = state.conversations.find(
        (c) => c.id === state.activeConversationId,
      );
      return {
        activeConversationId: state.activeConversationId,
        activeMessages: active ? active.messages : EMPTY_MESSAGES,
        activeSummary: active?.summary,
        activeSummaryCovered: active?.summaryCoveredMessages,
        activeSummaryUpdatedAt: active?.summaryUpdatedAt,
        hasConversations: state.conversations.length > 0,
        addMessageToConversation: state.addMessageToConversation,
        deleteMessage: state.deleteMessage,
        provider: state.provider,
        setProvider: state.setProvider,
        providerConfigs: state.providerConfigs,
        updateProviderConfig: state.updateProviderConfig,
        generation: state.generation,
        setGeneration: state.setGeneration,
        modelOverrides: state.modelOverrides,
        providerModels: state.providerModels,
        compaction: state.compaction,
        createConversation: state.createConversation,
        updateConversationTitle: state.updateConversationTitle,
      };
    }),
  );
  const currentModel = providerConfigs[provider]?.model ?? "";
  const currentModelValue = `${provider}:${currentModel}`;

  const modelInfo = useMemo(
    () =>
      resolveModelInfo(
        provider,
        currentModel,
        modelOverrides[modelOverrideKey(provider, currentModel)],
        providerModels[provider]?.models.find(
          (entry) => entry.id === currentModel,
        ),
      ),
    [provider, currentModel, modelOverrides, providerModels],
  );

  const modelOptions = useMemo<ModelOptionGroup[]>(() => {
    return PROVIDER_DEFINITIONS.filter(
      (definition) =>
        definition.id === provider ||
        Boolean(providerConfigs[definition.id]) ||
        definition.id === "mock",
    )
      .map((definition) => {
        const config = providerConfigs[definition.id];
        const models = new Set<string>();
        if (definition.id === "mock") models.add("");
        if (config?.model) models.add(config.model);
        if (definition.id !== "mock" && definition.id !== "custom") {
          for (const suggested of definition.suggestedModels) {
            models.add(suggested);
          }
        }
        const groupLabel = getProviderDisplayName(definition, t, config);
        return {
          group: groupLabel,
          items: Array.from(models).map((model) => ({
            value: `${definition.id}:${model}`,
            label: model || groupLabel,
          })),
        };
      })
      .filter((group) => group.items.length > 0);
  }, [provider, providerConfigs, t]);

  const modelLabel = useMemo(
    () =>
      modelOptions
        .flatMap((group) => group.items)
        .find((item) => item.value === currentModelValue)?.label ||
      currentModel ||
      getProviderDefinition(provider)?.name ||
      provider,
    [modelOptions, currentModelValue, currentModel, provider],
  );

  const handleModelChange = useCallback(
    (val: string | null) => {
      if (!val) return;
      const separator = val.indexOf(":");
      if (separator < 0) return;
      const newProvider = val.slice(0, separator);
      const newModel = val.slice(separator + 1);
      setProvider(newProvider);
      updateProviderConfig(newProvider, { model: newModel });
      useAIStore.getState().addRecentModel(newProvider, newModel);
    },
    [setProvider, updateProviderConfig],
  );

  // Initialize ONLY if absolutely no conversations exist
  useEffect(() => {
    if (!hasConversations) {
      createConversation();
    }
  }, [hasConversations, createConversation]);

  const [input, setInput] = useState("");
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [compactingId, setCompactingId] = useState<string | null>(null);
  const onInsertCodeRef = useRef(onInsertCode);
  onInsertCodeRef.current = onInsertCode;
  const handleInsertCode = useCallback((code: string) => {
    onInsertCodeRef.current(code);
  }, []);
  const loading =
    loadingId !== null && loadingId === activeConversationId;
  const compacting =
    compactingId !== null && compactingId === activeConversationId;
  const [thoughts, setThoughts] = useState<WorkLogEntry[]>([]);
  const [showJump, setShowJump] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pendingUsageRef = useRef<UsageInfo[]>([]);
  const toolTraceRef = useRef<ToolCallTrace[]>([]);
  const inFlightRef = useRef(false);
  const previousConversationIdRef = useRef<string | null>(activeConversationId);

  const contextBaseUsage = useMemo(
    () =>
      computeContextUsage(
        activeMessages,
        "",
        modelInfo,
        generation,
        activeSummary,
      ),
    [activeMessages, modelInfo, generation, activeSummary],
  );

  const contextUsage = useMemo(
    () => applyDraftToContextUsage(contextBaseUsage, input),
    [contextBaseUsage, input],
  );

  // Reset per-conversation UI state and stop an in-flight request when switching chats.
  useEffect(() => {
    const previousId = previousConversationIdRef.current;
    previousConversationIdRef.current = activeConversationId;
    setThoughts([]);
    toolTraceRef.current = [];
    setInput("");
    nearBottomRef.current = true;
    setShowJump(false);
    if (
      inFlightRef.current &&
      previousId !== null &&
      previousId !== activeConversationId
    ) {
      inFlightRef.current = false;
      void stopCurrentAgentRun();
    }
  }, [activeConversationId]);

  // Listen for Agent Thoughts & Observations
  useEffect(() => {
    let cancelled = false;
    const unlisteners: Array<() => void> = [];

    void import("@tauri-apps/api/event")
      .then(async ({ listen }) => {
        const register = async (
          eventName: string,
          handler: (event: any) => void,
        ) => {
          const unlisten = await listen(eventName, handler);
          if (cancelled) {
            unlisten();
          } else {
            unlisteners.push(unlisten);
          }
        };

        const eventMatchesRun = (payload: any): boolean =>
          !payload ||
          typeof payload !== "object" ||
          !("runId" in payload) ||
          payload.runId === getCurrentAgentRunId();
        const eventText = (payload: any, key = "text"): string =>
          typeof payload === "string" ? payload : String(payload?.[key] ?? "");

        await register("agent-thought", (event: any) => {
          if (!eventMatchesRun(event.payload)) return;
          const text = eventText(event.payload);
          if (!text) return;
          setThoughts((prev) => [...prev, { kind: "thought", text }]);
        });
        await register("agent-observation", (event: any) => {
          if (!eventMatchesRun(event.payload)) return;
          const observation = eventText(event.payload);
          if (!observation) return;
          const abbreviated =
            observation.length > 400
              ? `${observation.substring(0, 400)}…`
              : observation;
          setThoughts((prev) => [
            ...prev,
            { kind: "observation", text: abbreviated },
          ]);
        });
        await register("agent-reasoning", (event: any) => {
          if (!eventMatchesRun(event.payload)) return;
          if (!useAIStore.getState().generation.showReasoning) return;
          const reasoning = eventText(event.payload);
          if (!reasoning.trim()) return;
          setThoughts((prev) => [
            ...prev,
            { kind: "thought", text: reasoning },
          ]);
        });
        await register("agent-usage", (event: any) => {
          if (!eventMatchesRun(event.payload)) return;
          const payload = event.payload;
          const usage =
            payload && typeof payload === "object" && "usage" in payload
              ? payload.usage
              : payload;
          if (usage && typeof usage === "object") {
            pendingUsageRef.current.push(usage as UsageInfo);
          }
        });
        await register("agent-tool-call", (event: any) => {
          const payload = event.payload;
          if (!eventMatchesRun(payload) || !payload || typeof payload !== "object") {
            return;
          }
          const trace: ToolCallTrace = {
            callId: typeof payload.callId === "string" ? payload.callId : undefined,
            name: String(payload.name ?? "tool"),
            status: "running",
            argumentsPreview:
              typeof payload.arguments === "string"
                ? payload.arguments
                    .replace(
                      /("?(?:api[_-]?key|token|password|secret|sessionKey)"?\s*[:=]\s*"?)([^",\s}]+)/gi,
                      "$1[redacted]",
                    )
                    .slice(0, 300)
                : undefined,
          };
          toolTraceRef.current = [...toolTraceRef.current, trace];
          setThoughts((prev) => [
            ...prev,
            { kind: "tool", text: `Calling ${trace.name}` },
          ]);
        });
        await register("agent-tool-result", (event: any) => {
          const payload = event.payload;
          if (!eventMatchesRun(payload) || !payload || typeof payload !== "object") {
            return;
          }
          const callId = typeof payload.callId === "string" ? payload.callId : undefined;
          const name = String(payload.name ?? "tool");
          const content = String(payload.content ?? "");
          let rejected = false;
          let resultOk = !payload.isError;
          try {
            const parsed = JSON.parse(content);
            if (parsed && typeof parsed === "object") {
              rejected = Boolean(parsed.rejected);
              resultOk = Boolean(parsed.ok) && !payload.isError;
            }
          } catch {
            // Non-JSON tool output uses the backend isError flag.
          }
          const status: ToolCallTrace["status"] = rejected
            ? "rejected"
            : resultOk
              ? "success"
              : "error";
          let matched = false;
          toolTraceRef.current = toolTraceRef.current.map((entry) => {
            if (matched) return entry;
            if (callId ? entry.callId === callId : entry.name === name) {
              matched = true;
              return {
                ...entry,
                status,
                resultPreview: content.slice(0, 2000),
              };
            }
            return entry;
          });
          if (!matched) {
            toolTraceRef.current = [
              ...toolTraceRef.current,
              { callId, name, status, resultPreview: content.slice(0, 2000) },
            ];
          }
          setThoughts((prev) => [
            ...prev,
            { kind: "tool", text: `${name}: ${status}` },
          ]);
        });
      })
      .catch(() => {
        // Tauri events are unavailable outside the desktop runtime
      });

    return () => {
      cancelled = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = viewport.current;
    if (!el) return;
    const reduceMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth && !reduceMotion ? "smooth" : "auto",
    });
    nearBottomRef.current = true;
    setShowJump(false);
  }, []);

  const handleViewportScroll = useCallback(() => {
    const el = viewport.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distance < 80;
    nearBottomRef.current = nearBottom;
    if (nearBottom) setShowJump(false);
  }, []);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    el.addEventListener("scroll", handleViewportScroll, { passive: true });
    return () => el.removeEventListener("scroll", handleViewportScroll);
  }, [handleViewportScroll, activeMessages.length, loading]);

  useEffect(() => {
    if (nearBottomRef.current) {
      scrollToBottom(false);
      setShowJump(false);
    } else if (activeMessages.length > 0) {
      setShowJump(true);
    }
  }, [activeMessages, loading, thoughts, scrollToBottom]);

  const addResponseFor = async (
    conversationId: string,
    history: Message[],
    userText: string,
    isFirstMessage: boolean,
  ) => {
    pendingUsageRef.current = [];
    toolTraceRef.current = [];
    const requestProvider = useAIStore.getState().provider;
    const requestModel =
      useAIStore.getState().providerConfigs[requestProvider]?.model ?? "";
    inFlightRef.current = true;
    try {
      const response = await currentProvider.chat(history);
      const usageEvents = pendingUsageRef.current;
      pendingUsageRef.current = [];
      const combined = combineUsage(usageEvents);
      const lastUsage = usageEvents[usageEvents.length - 1];
      const lastTotal =
        (lastUsage?.promptTokens ?? 0) + (lastUsage?.completionTokens ?? 0);
      const contextTokens = lastTotal > 0 ? lastTotal : lastUsage?.totalTokens ?? undefined;

      for (const eventUsage of usageEvents) {
        useAIStore
          .getState()
          .recordUsage(requestProvider, requestModel, eventUsage);
      }

      addMessageToConversation(conversationId, {
        role: "assistant",
        content: response,
        createdAt: Date.now(),
        model: modelLabel,
        providerId: requestProvider,
        modelId: requestModel,
        usage: combined,
        contextTokens: contextTokens ?? undefined,
        toolCalls:
          toolTraceRef.current.length > 0
            ? [...toolTraceRef.current]
            : undefined,
      });

      if (isFirstMessage) {
        const title = userText.trim().split(/\s+/).slice(0, 5).join(" ");
        if (title) updateConversationTitle(conversationId, title);
      }
    } catch (e: any) {
      pendingUsageRef.current = [];
      if (e?.name === "AgentRunStoppedError") {
        return;
      }
      addMessageToConversation(conversationId, {
        role: "assistant",
        content: e?.message || t("ai.genericError"),
        isError: true,
        createdAt: Date.now(),
      });
    } finally {
      inFlightRef.current = false;
      setLoadingId((current) =>
        current === conversationId ? null : current,
      );
    }
  };

  const performCompaction = async (
    conversationId: string,
    messages: Message[],
    previousSummary: string | undefined,
    keepRecent: number,
  ): Promise<{ kept: Message[]; summary: string } | null> => {
    const split = splitMessagesForCompaction(messages, keepRecent);
    const summarizable = split.toSummarize.filter((message) => !message.isError);
    if (summarizable.length === 0) return null;

    const state = useAIStore.getState();
    const providerId = state.provider;
    const modelId = state.providerConfigs[providerId]?.model ?? "";
    const info = resolveModelInfo(
      providerId,
      modelId,
      state.modelOverrides[modelOverrideKey(providerId, modelId)],
      state.providerModels[providerId]?.models.find(
        (entry) => entry.id === modelId,
      ),
    );
    const result = await summarizeConversationForCompaction({
      providerId,
      modelInfo: info,
      previousSummary,
      messages: summarizable,
    });
    if (!result.summary.trim()) {
      throw new Error(t("ai.summary.emptyError"));
    }
    for (const usage of result.usages) {
      state.recordUsage(providerId, modelId, usage);
    }
    state.compactConversation(
      conversationId,
      result.summary,
      split.kept,
      split.toSummarize.length,
    );
    return { kept: split.kept, summary: result.summary };
  };

  const handleManualCompact = async () => {
    if (loading || compacting || !activeConversationId) return;
    const conversationId = activeConversationId;
    setCompactingId(conversationId);
    setThoughts([]);
    try {
      const result = await performCompaction(
        conversationId,
        activeMessages,
        activeSummary,
        2,
      );
      if (!result) {
        notifications.show({
          title: t("ai.summary.nothingTitle"),
          message: t("ai.summary.nothingMessage"),
          color: "yellow",
        });
      }
    } catch (error) {
      notifications.show({
        title: t("ai.summary.failedTitle"),
        message: toErrorMessage(error),
        color: "red",
      });
    } finally {
      setCompactingId((current) =>
        current === conversationId ? null : current,
      );
    }
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text || loading || compacting) return;

    const conversationId = activeConversationId ?? createConversation();
    let workingMessages = activeMessages;
    let workingSummary = activeSummary;

    const shouldCompact =
      compaction.enabled &&
      activeMessages.length >= 3 &&
      (contextUsage.overLimit ||
        (contextUsage.percent !== undefined &&
          contextUsage.percent >= compaction.thresholdPercent));

    if (shouldCompact) {
      const split = splitMessagesForCompaction(
        activeMessages,
        compaction.keepRecentMessages,
      );
      if (split.toSummarize.length > 0) {
        setCompactingId(conversationId);
        try {
          const result = await performCompaction(
            conversationId,
            activeMessages,
            activeSummary,
            compaction.keepRecentMessages,
          );
          if (result) {
            workingMessages = result.kept;
            workingSummary = result.summary;
          }
        } catch (error) {
          notifications.show({
            title: t("ai.summary.failedTitle"),
            message: toErrorMessage(error),
            color: "yellow",
          });
        } finally {
          setCompactingId((current) =>
            current === conversationId ? null : current,
          );
        }
      }
    }

    const userMsg: Message = {
      role: "user",
      content: text,
      createdAt: Date.now(),
    };
    addMessageToConversation(conversationId, userMsg);
    setInput("");
    setThoughts([]);
    setLoadingId(conversationId);
    nearBottomRef.current = true;
    setShowJump(false);

    const history: Message[] = [
      ...(workingSummary
        ? [
            {
              role: "system" as const,
              content: `${SUMMARY_HISTORY_PREFIX}\n${workingSummary}`,
            },
          ]
        : []),
      ...workingMessages.map((message) => ({
        role: message.role,
        content: contentWithToolHistory(message),
      })),
      userMsg,
    ];
    await addResponseFor(
      conversationId,
      history,
      text,
      workingMessages.length === 0,
    );
  };

  const handleRetry = (errorIndex: number) => {
    if (loading || compacting || !activeConversationId) return;
    const history = activeMessages
      .slice(0, errorIndex)
      .filter((m) => !m.isError);
    const lastUser = [...history].reverse().find((m) => m.role === "user");
    if (!lastUser) return;

    deleteMessage(errorIndex);
    setThoughts([]);
    setLoadingId(activeConversationId);
    nearBottomRef.current = true;
    setShowJump(false);

    const cleanHistory: Message[] = [
      ...(activeSummary
        ? [
            {
              role: "system" as const,
              content: `${SUMMARY_HISTORY_PREFIX}\n${activeSummary}`,
            },
          ]
        : []),
      ...history.map((message) => ({
        role: message.role,
        content: contentWithToolHistory(message),
      })),
    ];
    void addResponseFor(
      activeConversationId,
      cleanHistory,
      lastUser.content,
      false,
    );
  };

  const handleSuggestion = (text: string) => {
    setInput(text);
    inputRef.current?.focus();
  };

  const showEmpty = activeMessages.length === 0 && !loading && !compacting;

  return (
    <div className={styles.panel}>
      {showEmpty ? (
        <div className={styles.emptyState}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <IconSparkles size={18} />
          </span>
          <div className={styles.emptyTitle}>{t("ai.emptyTitle")}</div>
          <div className={styles.emptySubtitle}>{t("ai.emptySubtitle")}</div>
          <div className={styles.suggestions}>
            {SUGGESTION_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                className={styles.suggestionChip}
                onClick={() => handleSuggestion(t(key))}
              >
                {t(key)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <ScrollArea
          className={styles.scrollArea}
          viewportRef={viewport}
          type="auto"
        >
          <div className={styles.messages}>
            {activeSummary && (
              <ConversationSummary
                summary={activeSummary}
                coveredMessages={activeSummaryCovered}
                updatedAt={activeSummaryUpdatedAt}
              />
            )}
            {activeMessages.map((msg, idx) => {
              const isLast = idx === activeMessages.length - 1;
              const logBefore =
                isLast &&
                !loading &&
                msg.role === "assistant" &&
                thoughts.length > 0;
              return (
                <React.Fragment key={idx}>
                  {logBefore && <WorkLog entries={thoughts} />}
                  <MessageItem
                    message={msg}
                    index={idx}
                    onInsertCode={handleInsertCode}
                    onDelete={loading ? undefined : deleteMessage}
                    onRetry={
                      msg.isError && isLast && !loading
                        ? () => handleRetry(idx)
                        : undefined
                    }
                  />
                </React.Fragment>
              );
            })}

            {compacting && (
              <div className={styles.compactingRow} role="status" aria-live="polite">
                <span>{t("ai.compacting")}</span>
              </div>
            )}

            {thoughts.length > 0 &&
              (loading ||
                activeMessages[activeMessages.length - 1]?.role !==
                  "assistant" ||
                activeMessages[activeMessages.length - 1]?.isError) && (
                <WorkLog entries={thoughts} />
              )}

            {loading && (
              <div className={styles.loadingRow} aria-busy="true">
                <span
                  className={`${styles.avatar} ${styles.assistantAvatar}`}
                  aria-hidden="true"
                >
                  <IconSparkles size={14} />
                </span>
                <div className={styles.loadingBubble} role="status">
                  <span className={styles.dots} aria-hidden="true">
                    <span className={styles.dot} />
                    <span className={styles.dot} />
                    <span className={styles.dot} />
                  </span>
                  <span>{t("ai.typing")}</span>
                </div>
              </div>
            )}
          </div>
        </ScrollArea>
      )}

      {showJump && (
        <button
          type="button"
          className={styles.jumpButton}
          onClick={() => scrollToBottom(true)}
        >
          <IconArrowDown size={12} aria-hidden="true" />
          {t("ai.jumpToLatest")}
        </button>
      )}

      <ChatComposer
        input={input}
        onInputChange={setInput}
        onSend={() => void handleSend()}
        loading={loading || compacting}
        modelValue={currentModelValue}
        modelOptions={modelOptions}
        onModelChange={handleModelChange}
        textareaRef={inputRef}
        contextUsage={contextUsage}
        generation={generation}
        modelInfo={modelInfo}
        onGenerationChange={setGeneration}
        onCompact={() => void handleManualCompact()}
        canCompact={!loading && !compacting && activeMessages.length >= 3}
        compacting={compacting}
        onOpenSettings={onOpenSettings}
      />
    </div>
  );
};

export const ChatPanel = React.memo(ChatPanelComponent);
ChatPanel.displayName = "ChatPanel";
