import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActionIcon,
  Button,
  Loader,
  NumberInput,
  Popover,
  Progress,
  SegmentedControl,
  Switch,
  TextInput,
  Textarea,
  Tooltip,
} from "@mantine/core";
import {
  IconArrowUp,
  IconBrain,
  IconChartBar,
  IconCheck,
  IconChevronDown,
  IconGauge,
  IconPlugConnected,
  IconPlus,
  IconRefresh,
  IconRobot,
  IconSearch,
  IconSparkles,
  IconStar,
  IconStarFilled,
} from "@tabler/icons-react";
import {
  EffortLevel,
  GenerationSettings,
  getProviderDefinition,
  getProviderDisplayName,
  PROVIDER_DEFINITIONS,
  ProviderDefinition,
} from "../../services/aiProviders";
import {
  ContextUsage,
  dateKey,
  estimateCostUsd,
  formatTokenCount,
  formatUsd,
  splitUsageBucketKey,
  UsageInfo,
} from "../../services/aiUsage";
import {
  modelOverrideKey,
  ModelInfo,
  resolveModelInfo,
} from "../../services/modelCatalog";
import {
  listProviderModelDetails,
  ProviderModelEntry,
  toErrorMessage,
} from "../../services/providerService";
import { useAIStore } from "../../stores/aiStore";
import { ProviderIcon } from "./settings/ProviderIcon";
import styles from "./ChatPanel.module.css";

export interface ModelOptionGroup {
  group: string;
  items: { value: string; label: string }[];
}

type PickerTab = "models" | "effort" | "context" | "stats";

interface ChatComposerProps {
  input: string;
  onInputChange: (value: string) => void;
  onSend: () => void;
  loading: boolean;
  modelValue: string;
  modelOptions: ModelOptionGroup[];
  onModelChange: (value: string | null) => void;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  contextUsage?: ContextUsage;
  generation?: GenerationSettings;
  modelInfo?: ModelInfo;
  onGenerationChange?: (patch: Partial<GenerationSettings>) => void;
  onCompact?: () => void;
  canCompact?: boolean;
  compacting?: boolean;
  onOpenSettings?: (target?: "providers" | "usage") => void;
}

function cleanModelName(name: string): string {
  const separator = name.indexOf(": ");
  return (separator >= 0 ? name.slice(separator + 2) : name).trim();
}

function formatContextBadge(tokens?: number | null): string | null {
  if (!tokens || tokens <= 0) return null;
  if (tokens >= 1_000_000) {
    const value = tokens / 1_000_000;
    const rounded = Number.isInteger(value)
      ? String(value)
      : value.toFixed(1).replace(/\.0$/, "");
    return `${rounded}M`;
  }
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`;
  return String(tokens);
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  input,
  onInputChange,
  onSend,
  loading,
  modelValue,
  modelOptions,
  onModelChange,
  textareaRef,
  contextUsage,
  generation,
  modelInfo,
  onGenerationChange,
  onCompact,
  canCompact = false,
  compacting = false,
  onOpenSettings,
}) => {
  const { t } = useTranslation();
  const {
    provider,
    providerConfigs,
    keyStatus,
    legacySecrets,
    modelOverrides,
    providerModels,
    recentModels,
    favoriteModels,
    conversations,
    activeConversationId,
    usageDaily,
    toggleFavoriteModel,
  } = useAIStore();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<PickerTab>("models");
  const [modelQuery, setModelQuery] = useState("");
  const [loadingProviders, setLoadingProviders] = useState<
    Record<string, boolean>
  >({});
  const attemptedRefreshRef = useRef<Set<string>>(new Set());

  const canSend = Boolean(input.trim()) && !loading;
  const contextDanger =
    (contextUsage?.percent ?? 0) >= 90 || contextUsage?.overLimit;
  const contextWarn = !contextDanger && (contextUsage?.percent ?? 0) >= 75;

  const contextLabel = contextUsage
    ? contextUsage.limitTokens !== undefined
      ? `${formatTokenCount(contextUsage.usedTokens)} / ${formatTokenCount(
          contextUsage.limitTokens,
        )}`
      : `${contextUsage.estimated ? "~" : ""}${formatTokenCount(
          contextUsage.usedTokens,
        )}`
    : "";

  const separator = modelValue.indexOf(":");
  const activeProviderId =
    separator >= 0 ? modelValue.slice(0, separator) : provider;
  const activeModelId = separator >= 0 ? modelValue.slice(separator + 1) : modelValue;
  const activeDefinition = getProviderDefinition(activeProviderId);
  const activeConfig = providerConfigs[activeProviderId];
  const cachedActiveModel = providerModels[activeProviderId]?.models.find(
    (entry) => entry.id === activeModelId,
  );
  const selectedLabel =
    (cachedActiveModel?.name && cleanModelName(cachedActiveModel.name)) ||
    modelOptions
      .flatMap((group) => group.items)
      .find((item) => item.value === modelValue)?.label ||
    (activeModelId || (activeDefinition
      ? getProviderDisplayName(activeDefinition, t, activeConfig)
      : activeProviderId));

  const thinkingActive =
    generation !== undefined &&
    generation.effort !== "auto" &&
    generation.effort !== "off";

  const isProviderConnected = (definition: ProviderDefinition): boolean => {
    if (definition.id === "mock") {
      return provider === "mock" || Boolean(providerConfigs.mock);
    }
    if (definition.id === "ollama") {
      return Boolean(providerConfigs.ollama);
    }
    if (definition.id === "custom") {
      return Boolean(providerConfigs.custom?.baseUrl?.trim());
    }
    const hasLegacyKey =
      (definition.id === "openai" && Boolean(legacySecrets?.openaiKey)) ||
      (definition.id === "gemini" && Boolean(legacySecrets?.geminiKey));
    const hasKey = Boolean(keyStatus[definition.id]) || hasLegacyKey;
    return Boolean(providerConfigs[definition.id]) && hasKey;
  };

  const connectedDefinitions = PROVIDER_DEFINITIONS.filter(
    isProviderConnected,
  );

  const refreshModels = async (providerId: string) => {
    setLoadingProviders((prev) => ({ ...prev, [providerId]: true }));
    try {
      const entries = await listProviderModelDetails(providerId);
      useAIStore.getState().setProviderModels(providerId, entries);
    } catch (error) {
      const existing =
        useAIStore.getState().providerModels[providerId]?.models ?? [];
      useAIStore
        .getState()
        .setProviderModels(providerId, existing, toErrorMessage(error));
    } finally {
      setLoadingProviders((prev) => ({ ...prev, [providerId]: false }));
    }
  };

  useEffect(() => {
    if (!pickerOpen) {
      attemptedRefreshRef.current.clear();
      return;
    }
    if (pickerTab !== "models") return;
    const now = Date.now();
    for (const definition of PROVIDER_DEFINITIONS) {
      if (!isProviderConnected(definition)) continue;
      const cache = providerModels[definition.id];
      const stale = !cache || now - cache.fetchedAt > 10 * 60 * 1000;
      if (
        !stale ||
        loadingProviders[definition.id] ||
        attemptedRefreshRef.current.has(definition.id)
      ) {
        continue;
      }
      attemptedRefreshRef.current.add(definition.id);
      void refreshModels(definition.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    pickerOpen,
    pickerTab,
    providerModels,
    providerConfigs,
    keyStatus,
    legacySecrets,
    provider,
    loadingProviders,
  ]);

  const handleSelectModel = (providerId: string, modelId: string) => {
    onModelChange(`${providerId}:${modelId}`);
    setPickerOpen(false);
  };

  const getModelDisplayName = (
    providerId: string,
    entry: ProviderModelEntry,
  ): string => {
    if (entry.name?.trim()) return cleanModelName(entry.name);
    if (providerId === "mock") return t("ai.provider.mock");
    return entry.id;
  };

  const getModelContextLabel = (
    providerId: string,
    entry: ProviderModelEntry,
  ): string | null => {
    const direct = formatContextBadge(entry.contextWindow);
    if (direct) return direct;
    const info = resolveModelInfo(
      providerId,
      entry.id,
      modelOverrides[modelOverrideKey(providerId, entry.id)],
    );
    return formatContextBadge(info.contextWindow);
  };

  const modelEntriesFor = (
    definition: ProviderDefinition,
  ): ProviderModelEntry[] => {
    if (definition.id === "mock") {
      return [{ id: "", name: t("ai.provider.mock") }];
    }
    const cache = providerModels[definition.id];
    if (cache?.models.length) return cache.models;
    const ids = Array.from(
      new Set(
        [
          providerConfigs[definition.id]?.model ?? "",
          definition.defaultModel,
          ...definition.suggestedModels,
        ].filter((id) => Boolean(id)),
      ),
    );
    return ids.map((id) => ({ id }));
  };

  const normalizedQuery = modelQuery.trim().toLowerCase();

  const matchesQuery = (
    definition: ProviderDefinition,
    entry: ProviderModelEntry,
  ): boolean => {
    if (!normalizedQuery) return true;
    const providerName = definition.name.toLowerCase();
    const displayName = getModelDisplayName(definition.id, entry).toLowerCase();
    return (
      entry.id.toLowerCase().includes(normalizedQuery) ||
      displayName.includes(normalizedQuery) ||
      providerName.includes(normalizedQuery)
    );
  };

  const recentEntries = useMemo(() => {
    if (normalizedQuery) return [];
    return recentModels
      .map((entry) => {
        const definition = getProviderDefinition(entry.providerId);
        if (!definition || !entry.modelId) return null;
        const cacheEntry = providerModels[entry.providerId]?.models.find(
          (model) => model.id === entry.modelId,
        );
        return {
          providerId: entry.providerId,
          modelId: entry.modelId,
          definition,
          model: cacheEntry ?? { id: entry.modelId },
        };
      })
      .filter(
        (
          entry,
        ): entry is {
          providerId: string;
          modelId: string;
          definition: ProviderDefinition;
          model: ProviderModelEntry;
        } => entry !== null,
      )
      .slice(0, 5);
  }, [recentModels, providerModels, normalizedQuery]);

  const filteredGroups = useMemo(() => {
    return connectedDefinitions
      .map((definition) => ({
        definition,
        entries: modelEntriesFor(definition).filter((entry) =>
          matchesQuery(definition, entry),
        ),
      }))
      .filter((group) => group.entries.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    provider,
    providerConfigs,
    keyStatus,
    legacySecrets,
    providerModels,
    modelOverrides,
    normalizedQuery,
    t,
  ]);

  const conversationStats = useMemo(() => {
    const conversation = conversations.find(
      (item) => item.id === activeConversationId,
    );
    const messages = conversation?.messages ?? [];
    let requests = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    let reasoningTokens = 0;
    let cachedTokens = 0;
    let totalTokens = 0;
    let costUsd = 0;
    let totalLatencyMs = 0;
    let lastUsage: UsageInfo | undefined;

    for (const message of messages) {
      if (message.role !== "assistant" || !message.usage || message.isError) {
        continue;
      }
      requests += 1;
      lastUsage = message.usage;
      promptTokens += message.usage.promptTokens ?? 0;
      completionTokens += message.usage.completionTokens ?? 0;
      reasoningTokens += message.usage.reasoningTokens ?? 0;
      cachedTokens += message.usage.cachedTokens ?? 0;
      totalTokens +=
        message.usage.totalTokens ??
        (message.usage.promptTokens ?? 0) +
          (message.usage.completionTokens ?? 0);
      totalLatencyMs += message.usage.latencyMs ?? 0;
      const statProvider = message.providerId ?? provider;
      const statModel = message.modelId ?? activeModelId;
      const info = resolveModelInfo(
        statProvider,
        statModel,
        modelOverrides[modelOverrideKey(statProvider, statModel)],
      );
      costUsd += estimateCostUsd(info, message.usage) ?? 0;
    }

    const today = dateKey();
    let todayRequests = 0;
    let todayTokens = 0;
    let todayCostUsd = 0;
    for (const [key, aggregate] of Object.entries(usageDaily)) {
      if (splitUsageBucketKey(key).date !== today) continue;
      todayRequests += aggregate.requests;
      todayTokens += aggregate.totalTokens;
      todayCostUsd += aggregate.costUsd;
    }

    return {
      requests,
      promptTokens,
      completionTokens,
      reasoningTokens,
      cachedTokens,
      totalTokens,
      costUsd,
      avgLatencyMs: requests > 0 ? totalLatencyMs / requests : 0,
      lastUsage,
      todayRequests,
      todayTokens,
      todayCostUsd,
    };
  }, [
    conversations,
    activeConversationId,
    provider,
    activeModelId,
    modelOverrides,
    usageDaily,
  ]);

  const renderModelRow = (
    providerId: string,
    entry: ProviderModelEntry,
  ) => {
    const isSelected =
      providerId === activeProviderId && entry.id === activeModelId;
    const favoriteKey = modelOverrideKey(providerId, entry.id);
    const isFavorite = favoriteModels.includes(favoriteKey);
    const displayName = getModelDisplayName(providerId, entry);
    const contextBadge = getModelContextLabel(providerId, entry);

    return (
      <div
        key={`${providerId}::${entry.id}`}
        className={`${styles.pickerModelItem} ${
          isSelected ? styles.pickerModelItemActive : ""
        }`}
      >
        <button
          type="button"
          className={styles.pickerModelMain}
          onClick={() => handleSelectModel(providerId, entry.id)}
          aria-label={`${displayName}${contextBadge ? `, ${contextBadge}` : ""}${
            isSelected ? `, ${t("ai.picker.selected")}` : ""
          }`}
        >
          <span className={styles.pickerModelIcon} aria-hidden="true">
            <ProviderIcon providerId={providerId} size={13} />
          </span>
          <span className={styles.pickerModelName}>{displayName}</span>
          {contextBadge && (
            <span className={styles.pickerModelContext}>{contextBadge}</span>
          )}
          {isSelected && (
            <IconCheck
              size={13}
              className={styles.pickerModelCheck}
              aria-hidden="true"
            />
          )}
        </button>
        {providerId !== "mock" && (
          <button
            type="button"
            className={`${styles.pickerStarButton} ${
              isFavorite ? styles.pickerStarButtonActive : ""
            }`}
            onClick={() => toggleFavoriteModel(favoriteKey)}
            aria-label={
              isFavorite
                ? t("ai.picker.removeFavorite", { model: displayName })
                : t("ai.picker.addFavorite", { model: displayName })
            }
            aria-pressed={isFavorite}
          >
            {isFavorite ? (
              <IconStarFilled size={12} aria-hidden="true" />
            ) : (
              <IconStar size={12} aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    );
  };

  const renderModelsTab = () => (
    <>
      <div className={styles.pickerSearchRow}>
        <TextInput
          className={styles.pickerSearch}
          size="xs"
          radius="md"
          leftSection={<IconSearch size={13} aria-hidden="true" />}
          placeholder={t("ai.picker.searchModels")}
          aria-label={t("ai.picker.searchModels")}
          value={modelQuery}
          onChange={(event) => setModelQuery(event.currentTarget.value)}
        />
        <button
          type="button"
          className={styles.pickerAddProvider}
          onClick={() => {
            setPickerOpen(false);
            onOpenSettings?.("providers");
          }}
        >
          <IconPlus size={12} aria-hidden="true" />
          <span>{t("ai.picker.addProvider")}</span>
        </button>
      </div>

      <div className={styles.pickerBody}>
        {!normalizedQuery && recentEntries.length > 0 && (
          <div className={styles.pickerGroup}>
            <div className={styles.pickerSectionLabel}>
              {t("ai.picker.recent")}
            </div>
            {recentEntries.map((entry) =>
              renderModelRow(entry.providerId, entry.model),
            )}
          </div>
        )}

        {filteredGroups.map(({ definition, entries }) => {
          const cache = providerModels[definition.id];
          const isLoading = Boolean(loadingProviders[definition.id]);
          const providerName = getProviderDisplayName(
            definition,
            t,
            providerConfigs[definition.id],
          );
          return (
            <div key={definition.id} className={styles.pickerGroup}>
              <div className={styles.pickerGroupHeader}>
                <span className={styles.pickerGroupTitle}>
                  <ProviderIcon providerId={definition.id} size={13} />
                  <span>{providerName}</span>
                </span>
                {definition.id !== "mock" && (
                  <button
                    type="button"
                    className={styles.pickerRefreshButton}
                    onClick={() => void refreshModels(definition.id)}
                    aria-label={t("ai.picker.refreshModels", {
                      provider: providerName,
                    })}
                    title={t("ai.picker.refreshModels", {
                      provider: providerName,
                    })}
                  >
                    {isLoading ? (
                      <Loader size={10} />
                    ) : (
                      <IconRefresh size={11} aria-hidden="true" />
                    )}
                  </button>
                )}
              </div>
              {cache?.error && !isLoading && (
                <div className={styles.pickerStatusError}>
                  {t("ai.picker.modelsError", { message: cache.error })}
                </div>
              )}
              {isLoading && entries.length === 0 && (
                <div className={styles.pickerStatus}>
                  {t("ai.picker.loadingModels")}
                </div>
              )}
              {entries.map((entry) =>
                renderModelRow(definition.id, entry),
              )}
            </div>
          );
        })}

        {recentEntries.length === 0 && filteredGroups.length === 0 && (
          <div className={styles.pickerEmpty}>
            {normalizedQuery
              ? t("ai.picker.noModels")
              : t("ai.picker.noConnectedProviders")}
          </div>
        )}
      </div>
    </>
  );

  const renderEffortTab = () => {
    if (!generation || !modelInfo || !onGenerationChange) {
      return (
        <div className={styles.pickerBody}>
          <div className={styles.pickerEmpty}>
            {t("ai.picker.effortUnavailable")}
          </div>
        </div>
      );
    }
    return (
      <div className={styles.pickerBody}>
        <div className={styles.pickerPaneTitle}>
          {t("ai.generation.title")}
        </div>
        <div className={styles.pickerHint}>
          {activeModelId || selectedLabel}
          <span className={styles.pickerModelContext}>
            {getModelContextLabel(activeProviderId, {
              id: activeModelId,
            }) ?? ""}
          </span>
        </div>

        <div className={styles.pickerField}>
          <span className={styles.popoverLabel}>
            {t("ai.generation.effort")}
          </span>
          <SegmentedControl
            size="xs"
            fullWidth
            radius="md"
            disabled={!modelInfo.supportsReasoning}
            value={generation.effort}
            onChange={(value) =>
              onGenerationChange({ effort: value as EffortLevel })
            }
            data={[
              { label: t("ai.effort.auto"), value: "auto" },
              { label: t("ai.effort.off"), value: "off" },
              { label: t("ai.effort.low"), value: "low" },
              { label: t("ai.effort.medium"), value: "medium" },
              { label: t("ai.effort.high"), value: "high" },
            ]}
          />
          <span className={styles.popoverHint}>
            {modelInfo.supportsReasoning
              ? t("ai.settings.modelBehavior.effortHint")
              : t("ai.generation.unsupportedEffort")}
          </span>
        </div>

        {modelInfo.supportsThinkingBudget &&
          modelInfo.supportsReasoning &&
          thinkingActive && (
            <NumberInput
              size="xs"
              label={t("ai.generation.thinkingBudget")}
              placeholder="4096"
              min={1024}
              step={1024}
              value={generation.thinkingBudget ?? ""}
              onChange={(value) =>
                onGenerationChange({
                  thinkingBudget:
                    typeof value === "number" && value > 0 ? value : undefined,
                })
              }
            />
          )}

        <NumberInput
          size="xs"
          label={t("ai.generation.maxOutputTokens")}
          placeholder={t("ai.generation.autoPlaceholder")}
          min={64}
          step={256}
          value={generation.maxOutputTokens ?? ""}
          onChange={(value) =>
            onGenerationChange({
              maxOutputTokens:
                typeof value === "number" && value > 0 ? value : undefined,
            })
          }
        />

        <Switch
          size="xs"
          label={t("ai.generation.showReasoning")}
          checked={generation.showReasoning}
          onChange={(event) =>
            onGenerationChange({
              showReasoning: event.currentTarget.checked,
            })
          }
        />
      </div>
    );
  };

  const renderContextTab = () => {
    if (!contextUsage) {
      return (
        <div className={styles.pickerBody}>
          <div className={styles.pickerEmpty}>
            {t("ai.picker.contextUnavailable")}
          </div>
        </div>
      );
    }
    return (
      <div className={styles.pickerBody}>
        <div className={styles.pickerPaneTitle}>{t("ai.context.title")}</div>

        {contextUsage.percent !== undefined && (
          <Progress
            value={contextUsage.percent}
            size="sm"
            radius="xl"
            color={contextDanger ? "red" : contextWarn ? "yellow" : "blue"}
            aria-label={t("ai.context.used")}
          />
        )}

        <div className={styles.popoverRows}>
          <div className={styles.popoverRow}>
            <span className={styles.popoverLabel}>
              {t("ai.context.used")}
            </span>
            <span className={styles.popoverValue}>
              {contextUsage.estimated ? "~" : ""}
              {formatTokenCount(contextUsage.usedTokens)}
            </span>
          </div>
          <div className={styles.popoverRow}>
            <span className={styles.popoverLabel}>
              {t("ai.context.reserved")}
            </span>
            <span className={styles.popoverValue}>
              {formatTokenCount(contextUsage.reservedTokens)}
            </span>
          </div>
          {contextUsage.limitTokens !== undefined && (
            <>
              <div className={styles.popoverRow}>
                <span className={styles.popoverLabel}>
                  {t("ai.context.limit")}
                </span>
                <span className={styles.popoverValue}>
                  {formatTokenCount(contextUsage.limitTokens)}
                </span>
              </div>
              <div className={styles.popoverRow}>
                <span className={styles.popoverLabel}>
                  {t("ai.context.remaining")}
                </span>
                <span className={styles.popoverValue}>
                  {formatTokenCount(contextUsage.remainingTokens ?? 0)}
                </span>
              </div>
            </>
          )}
        </div>

        {contextUsage.overLimit && (
          <div className={styles.popoverWarning}>
            {t("ai.context.overLimit")}
          </div>
        )}
        {contextWarn && !contextUsage.overLimit && (
          <div className={styles.popoverWarning}>
            {t("ai.context.nearLimit")}
          </div>
        )}
        <div className={styles.popoverHint}>
          {contextUsage.limitTokens === undefined
            ? t("ai.context.unknownLimit")
            : t("ai.context.estimateHint")}
        </div>
        {onCompact && (
          <Button
            size="xs"
            variant="light"
            fullWidth
            mt="sm"
            leftSection={<IconSparkles size={13} />}
            loading={compacting}
            disabled={!canCompact}
            onClick={onCompact}
          >
            {t("ai.context.compactNow")}
          </Button>
        )}
      </div>
    );
  };

  const renderStatsTab = () => (
    <div className={styles.pickerBody}>
      <div className={styles.pickerPaneTitle}>{t("ai.picker.statsTitle")}</div>
      <div className={styles.pickerSectionLabel}>
        {t("ai.picker.thisConversation")}
      </div>
      <div className={styles.pickerStatGrid}>
        <div className={styles.pickerStatCard}>
          <span className={styles.statLabel}>{t("ai.settings.usage.requests")}</span>
          <span className={styles.pickerStatValue}>
            {conversationStats.requests}
          </span>
        </div>
        <div className={styles.pickerStatCard}>
          <span className={styles.statLabel}>{t("ai.settings.usage.totalTokens")}</span>
          <span className={styles.pickerStatValue}>
            {formatTokenCount(conversationStats.totalTokens)}
          </span>
        </div>
        <div className={styles.pickerStatCard}>
          <span className={styles.statLabel}>
            {t("ai.settings.usage.estimatedCost")}
          </span>
          <span className={styles.pickerStatValue}>
            {conversationStats.costUsd > 0
              ? `~${formatUsd(conversationStats.costUsd)}`
              : "—"}
          </span>
        </div>
        <div className={styles.pickerStatCard}>
          <span className={styles.statLabel}>{t("ai.settings.usage.avgLatency")}</span>
          <span className={styles.pickerStatValue}>
            {conversationStats.requests > 0
              ? `${(conversationStats.avgLatencyMs / 1000).toFixed(1)}s`
              : "—"}
          </span>
        </div>
      </div>

      {conversationStats.lastUsage && (
        <div className={styles.pickerUsageDetail}>
          <div className={styles.pickerSectionLabel}>
            {t("ai.picker.lastResponse")}
          </div>
          <div className={styles.popoverRow}>
            <span className={styles.popoverLabel}>{t("ai.usage.in")}</span>
            <span className={styles.popoverValue}>
              {formatTokenCount(conversationStats.lastUsage.promptTokens ?? 0)}
            </span>
          </div>
          <div className={styles.popoverRow}>
            <span className={styles.popoverLabel}>{t("ai.usage.out")}</span>
            <span className={styles.popoverValue}>
              {formatTokenCount(
                conversationStats.lastUsage.completionTokens ?? 0,
              )}
            </span>
          </div>
          {(conversationStats.lastUsage.reasoningTokens ?? 0) > 0 && (
            <div className={styles.popoverRow}>
              <span className={styles.popoverLabel}>
                {t("ai.usage.thinking")}
              </span>
              <span className={styles.popoverValue}>
                {formatTokenCount(
                  conversationStats.lastUsage.reasoningTokens ?? 0,
                )}
              </span>
            </div>
          )}
          {(conversationStats.lastUsage.cachedTokens ?? 0) > 0 && (
            <div className={styles.popoverRow}>
              <span className={styles.popoverLabel}>
                {t("ai.usage.cached")}
              </span>
              <span className={styles.popoverValue}>
                {formatTokenCount(
                  conversationStats.lastUsage.cachedTokens ?? 0,
                )}
              </span>
            </div>
          )}
        </div>
      )}

      <div className={styles.pickerSectionLabel}>{t("ai.picker.today")}</div>
      <div className={styles.pickerStatGrid}>
        <div className={styles.pickerStatCard}>
          <span className={styles.statLabel}>{t("ai.settings.usage.requests")}</span>
          <span className={styles.pickerStatValue}>
            {conversationStats.todayRequests}
          </span>
        </div>
        <div className={styles.pickerStatCard}>
          <span className={styles.statLabel}>{t("ai.settings.usage.totalTokens")}</span>
          <span className={styles.pickerStatValue}>
            {formatTokenCount(conversationStats.todayTokens)}
          </span>
        </div>
        <div className={styles.pickerStatCard}>
          <span className={styles.statLabel}>
            {t("ai.settings.usage.estimatedCost")}
          </span>
          <span className={styles.pickerStatValue}>
            {conversationStats.todayCostUsd > 0
              ? `~${formatUsd(conversationStats.todayCostUsd)}`
              : "—"}
          </span>
        </div>
      </div>

      <Button
        size="xs"
        variant="light"
        fullWidth
        mt="sm"
        leftSection={<IconChartBar size={13} />}
        onClick={() => {
          setPickerOpen(false);
          onOpenSettings?.("usage");
        }}
      >
        {t("ai.picker.openStats")}
      </Button>
      <div className={styles.popoverHint}>{t("ai.settings.usage.costHint")}</div>
    </div>
  );

  return (
    <div className={styles.composer}>
      <div className={styles.composerBox}>
        <Textarea
          ref={textareaRef}
          classNames={{ input: styles.textarea }}
          variant="unstyled"
          placeholder={t("ai.inputPlaceholder")}
          aria-label={t("ai.inputPlaceholder")}
          value={input}
          onChange={(e) => onInputChange(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onSend();
            }
          }}
          autosize
          minRows={1}
          maxRows={8}
          size="sm"
        />
        <div className={styles.composerToolbar}>
          <Popover
            opened={pickerOpen}
            onChange={setPickerOpen}
            position="top-start"
            shadow="md"
            radius="md"
            withinPortal
            offset={8}
          >
            <Popover.Target>
              <div className={styles.pickerTargets}>
                <button
                  type="button"
                  className={styles.modelPickerButton}
                  onClick={() => {
                    setPickerTab("models");
                    setPickerOpen(true);
                  }}
                  aria-label={t("ai.picker.openModels", {
                    model: selectedLabel,
                  })}
                  aria-expanded={pickerOpen && pickerTab === "models"}
                >
                  <span className={styles.modelPickerIcon} aria-hidden="true">
                    <ProviderIcon providerId={activeProviderId} size={13} />
                  </span>
                  <span className={styles.modelPickerLabel}>
                    {selectedLabel}
                  </span>
                  <IconChevronDown
                    size={13}
                    className={styles.modelPickerChevron}
                    aria-hidden="true"
                  />
                </button>

                {contextUsage && (
                  <button
                    type="button"
                    className={`${styles.contextButton} ${
                      contextDanger
                        ? styles.contextButtonDanger
                        : contextWarn
                          ? styles.contextButtonWarn
                          : ""
                    }`}
                    aria-label={`${t("ai.context.title")}: ${contextLabel}`}
                    onClick={() => {
                      setPickerTab("context");
                      setPickerOpen(true);
                    }}
                  >
                    <IconGauge size={12} aria-hidden="true" />
                    <span>{contextLabel}</span>
                  </button>
                )}
              </div>
            </Popover.Target>

            <Popover.Dropdown
              className={styles.pickerDropdown}
              p={0}
              w={370}
              maw="calc(100vw - 24px)"
            >
              <div className={styles.picker}>
                <div
                  className={styles.pickerRail}
                  role="tablist"
                  aria-orientation="vertical"
                  aria-label={t("ai.picker.tabsLabel")}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={pickerTab === "models"}
                    aria-label={t("ai.picker.tabs.models")}
                    title={t("ai.picker.tabs.models")}
                    className={`${styles.pickerRailButton} ${
                      pickerTab === "models" ? styles.pickerRailButtonActive : ""
                    }`}
                    onClick={() => setPickerTab("models")}
                  >
                    <IconRobot size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={pickerTab === "effort"}
                    aria-label={t("ai.picker.tabs.effort")}
                    title={t("ai.picker.tabs.effort")}
                    className={`${styles.pickerRailButton} ${
                      pickerTab === "effort" ? styles.pickerRailButtonActive : ""
                    }`}
                    onClick={() => setPickerTab("effort")}
                  >
                    <IconBrain size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={pickerTab === "context"}
                    aria-label={t("ai.picker.tabs.context")}
                    title={t("ai.picker.tabs.context")}
                    className={`${styles.pickerRailButton} ${
                      pickerTab === "context" ? styles.pickerRailButtonActive : ""
                    }`}
                    onClick={() => setPickerTab("context")}
                  >
                    <IconGauge size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={pickerTab === "stats"}
                    aria-label={t("ai.picker.tabs.stats")}
                    title={t("ai.picker.tabs.stats")}
                    className={`${styles.pickerRailButton} ${
                      pickerTab === "stats" ? styles.pickerRailButtonActive : ""
                    }`}
                    onClick={() => setPickerTab("stats")}
                  >
                    <IconChartBar size={15} aria-hidden="true" />
                  </button>
                  <div className={styles.pickerRailSpacer} />
                  <button
                    type="button"
                    className={styles.pickerRailButton}
                    aria-label={t("ai.picker.tabs.providers")}
                    title={t("ai.picker.tabs.providers")}
                    onClick={() => {
                      setPickerOpen(false);
                      onOpenSettings?.("providers");
                    }}
                  >
                    <IconPlugConnected size={15} aria-hidden="true" />
                  </button>
                </div>

                <div className={styles.pickerMain} role="tabpanel">
                  {pickerTab === "models" && renderModelsTab()}
                  {pickerTab === "effort" && renderEffortTab()}
                  {pickerTab === "context" && renderContextTab()}
                  {pickerTab === "stats" && renderStatsTab()}
                  <div className={styles.pickerFooter}>
                    {t("ai.picker.footer")}
                  </div>
                </div>
              </div>
            </Popover.Dropdown>
          </Popover>

          <span className={styles.composerHint}>{t("ai.sendHint")}</span>
          <Tooltip label={t("ai.send")}>
            <ActionIcon
              className={`${styles.sendButton}`}
              variant="filled"
              radius="xl"
              size="md"
              onClick={onSend}
              disabled={!canSend}
              aria-label={t("ai.send")}
              aria-busy={loading}
            >
              {loading ? (
                <Loader size={14} color="white" />
              ) : (
                <IconArrowUp size={16} />
              )}
            </ActionIcon>
          </Tooltip>
        </div>
      </div>
      <div className={styles.disclaimer}>{t("ai.disclaimer")}</div>
    </div>
  );
};
