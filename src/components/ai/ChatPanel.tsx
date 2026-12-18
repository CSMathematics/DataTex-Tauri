import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollArea } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconArrowDown,
  IconSparkles,
} from "@tabler/icons-react";
import { currentProvider } from "../../services/aiService";
import {
  getProviderDefinition,
  getProviderDisplayName,
  PROVIDER_DEFINITIONS,
} from "../../services/aiProviders";
import { Message, useAIStore } from "../../stores/aiStore";
import {
  combineUsage,
  computeContextUsage,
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

export const ChatPanel: React.FC<ChatPanelProps> = ({
  onInsertCode,
  onOpenSettings,
}) => {
  const { t } = useTranslation();
  const {
    conversations,
    activeConversationId,
    addMessageToConversation,
    deleteMessage,
    provider,
    setProvider,
    providerConfigs,
    updateProviderConfig,
    generation,
    setGeneration,
    modelOverrides,
    compaction,
    createConversation,
    updateConversationTitle,
  } = useAIStore();

  const activeConversation = conversations.find(
    (c) => c.id === activeConversationId,
  );
  const activeMessages = activeConversation ? activeConversation.messages : [];
  const currentModel = providerConfigs[provider]?.model ?? "";
  const currentModelValue = `${provider}:${currentModel}`;

  const modelInfo = useMemo(
    () =>
      resolveModelInfo(
        provider,
        currentModel,
        modelOverrides[modelOverrideKey(provider, currentModel)],
      ),
    [provider, currentModel, modelOverrides],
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

  const modelLabel =
    modelOptions
      .flatMap((group) => group.items)
      .find((item) => item.value === currentModelValue)?.label ||
    currentModel ||
    getProviderDefinition(provider)?.name ||
    provider;

  const handleModelChange = (val: string | null) => {
    if (!val) return;
    const separator = val.indexOf(":");
    if (separator < 0) return;
    const newProvider = val.slice(0, separator);
    const newModel = val.slice(separator + 1);
    setProvider(newProvider);
    updateProviderConfig(newProvider, { model: newModel });
    useAIStore.getState().addRecentModel(newProvider, newModel);
  };

  // Initialize ONLY if absolutely no conversations exist
  useEffect(() => {
    if (conversations.length === 0) {
      createConversation();
    }
  }, [conversations.length, createConversation]);

  const [input, setInput] = useState("");
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [compactingId, setCompactingId] = useState<string | null>(null);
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
  const inFlightRef = useRef(false);
  const previousConversationIdRef = useRef<string | null>(activeConversationId);

  const contextUsage = useMemo(
    () =>
      computeContextUsage(
        activeMessages,
        input,
        modelInfo,
        generation,
        activeConversation?.summary,
      ),
    [activeMessages, input, modelInfo, generation, activeConversation?.summary],
  );

  // Reset per-conversation UI state and stop an in-flight request when switching chats.
  useEffect(() => {
    const previousId = previousConversationIdRef.current;
    previousConversationIdRef.current = activeConversationId;
    setThoughts([]);
    setInput("");
    nearBottomRef.current = true;
    setShowJump(false);
    if (
      inFlightRef.current &&
      previousId !== null &&
      previousId !== activeConversationId
    ) {
      inFlightRef.current = false;
      void import("@tauri-apps/api/core")
        .then(({ invoke }) => invoke("stop_agent_cmd"))
        .catch(() => {
          // Tauri is unavailable outside the desktop runtime
        });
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

        await register("agent-thought", (event: any) => {
          setThoughts((prev) => [
            ...prev,
            { kind: "thought", text: String(event.payload) },
          ]);
        });
        await register("agent-observation", (event: any) => {
          const observation = String(event.payload);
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
          if (!useAIStore.getState().generation.showReasoning) return;
          const reasoning = String(event.payload);
          if (!reasoning.trim()) return;
          setThoughts((prev) => [
            ...prev,
            { kind: "thought", text: reasoning },
          ]);
        });
        await register("agent-usage", (event: any) => {
          if (event.payload && typeof event.payload === "object") {
            pendingUsageRef.current.push(event.payload as UsageInfo);
          }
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
      });

      if (isFirstMessage) {
        const title = userText.trim().split(/\s+/).slice(0, 5).join(" ");
        if (title) updateConversationTitle(conversationId, title);
      }
    } catch (e: any) {
      pendingUsageRef.current = [];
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
        activeConversation?.summary,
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
    let workingSummary = activeConversation?.summary;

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
            activeConversation?.summary,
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
      ...workingMessages.map(({ role, content }) => ({ role, content })),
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
      ...(activeConversation?.summary
        ? [
            {
              role: "system" as const,
              content: `${SUMMARY_HISTORY_PREFIX}\n${activeConversation.summary}`,
            },
          ]
        : []),
      ...history.map(({ role, content }) => ({ role, content })),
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
            {activeConversation?.summary && (
              <ConversationSummary
                summary={activeConversation.summary}
                coveredMessages={activeConversation.summaryCoveredMessages}
                updatedAt={activeConversation.summaryUpdatedAt}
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
                    onInsertCode={onInsertCode}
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
