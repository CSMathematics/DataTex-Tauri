import React from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  NumberInput,
  SegmentedControl,
  Switch,
} from "@mantine/core";
import {
  getProviderDefinition,
  getProviderDisplayName,
} from "../../../services/aiProviders";
import { formatTokenCount } from "../../../services/aiUsage";
import {
  modelOverrideKey,
  resolveModelInfo,
} from "../../../services/modelCatalog";
import { resolveEffectiveEffort } from "../../../services/effortCapabilities";
import { useAIStore } from "../../../stores/aiStore";
import { useShallow } from "zustand/react/shallow";
import { EffortLevelSelector } from "../EffortLevelSelector";
import { ProviderIcon } from "./ProviderIcon";
import styles from "./AISettingsPanel.module.css";

export const ModelBehaviorSettings: React.FC = () => {
  const { t } = useTranslation();
  const {
    provider,
    providerConfigs,
    generation,
    setGeneration,
    modelOverrides,
    setModelOverride,
    providerModels,
    compaction,
    setCompaction,
  } = useAIStore(
    useShallow((state) => ({
      provider: state.provider,
      providerConfigs: state.providerConfigs,
      generation: state.generation,
      setGeneration: state.setGeneration,
      modelOverrides: state.modelOverrides,
      setModelOverride: state.setModelOverride,
      providerModels: state.providerModels,
      compaction: state.compaction,
      setCompaction: state.setCompaction,
    })),
  );

  const definition = getProviderDefinition(provider);
  const config = providerConfigs[provider];
  const modelId = config?.model ?? "";
  const overrideKey = modelOverrideKey(provider, modelId);
  const override = modelOverrides[overrideKey];
  const modelInfo = resolveModelInfo(
    provider,
    modelId,
    override,
    providerModels[provider]?.models.find((entry) => entry.id === modelId),
  );
  const capabilities = modelInfo.effortCapabilities;
  const effectiveEffort = resolveEffectiveEffort(
    generation.effort,
    capabilities,
  );
  const providerName = definition
    ? getProviderDisplayName(definition, t, config)
    : provider;

  const contextDisplay =
    modelInfo.contextWindow !== undefined
      ? formatTokenCount(modelInfo.contextWindow)
      : t("ai.settings.modelBehavior.unknown");
  const outputDisplay =
    modelInfo.maxOutputTokens !== undefined
      ? formatTokenCount(modelInfo.maxOutputTokens)
      : t("ai.settings.modelBehavior.unknown");
  const sourceLabel =
    modelInfo.source === "user"
      ? t("ai.settings.modelBehavior.sourceUser")
      : modelInfo.source === "catalog"
        ? t("ai.settings.modelBehavior.sourceCatalog")
        : t("ai.settings.modelBehavior.sourceHeuristic");

  const updateOverride = (patch: {
    contextWindow?: number;
    maxOutputTokens?: number;
    supportsReasoning?: boolean;
  }) => {
    setModelOverride(overrideKey, { ...(override ?? {}), ...patch });
  };

  const thinkingActive =
    capabilities.supported &&
    effectiveEffort !== "auto" &&
    effectiveEffort !== "off";

  return (
    <div className={styles.formStack}>
      <div className={styles.card}>
        <div className={styles.detailHero}>
          <span className={styles.detailIcon}>
            <ProviderIcon providerId={provider} size={19} />
          </span>
          <div className={styles.detailText}>
            <span className={styles.detailName}>
              {modelId || t("ai.settings.notConfigured")}
            </span>
            <span className={styles.detailDesc}>{providerName}</span>
          </div>
        </div>
        <div className={styles.badgeRow}>
          <span className={styles.badge}>
            {t("ai.settings.modelBehavior.contextWindow")}: {contextDisplay}
          </span>
          <span className={styles.badge}>
            {t("ai.settings.modelBehavior.maxOutput")}: {outputDisplay}
          </span>
          <span
            className={`${styles.badge} ${
              modelInfo.supportsReasoning ? styles.badgeAccent : ""
            }`}
          >
            {t("ai.settings.modelBehavior.reasoning")}:{" "}
            {modelInfo.supportsReasoning
              ? t("ai.settings.modelBehavior.supported")
              : t("ai.settings.modelBehavior.notSupported")}
          </span>
          <span className={styles.badge}>{sourceLabel}</span>
        </div>
        {modelInfo.pricing && (
          <span className={styles.fieldHint}>
            {modelInfo.pricing.inputPerMillion === 0 &&
            modelInfo.pricing.outputPerMillion === 0
              ? t("ai.settings.modelBehavior.localPricing")
              : t("ai.settings.modelBehavior.pricing", {
                  input: modelInfo.pricing.inputPerMillion,
                  output: modelInfo.pricing.outputPerMillion,
                })}
          </span>
        )}
      </div>

      <div className={styles.card}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderText}>
            <h2 className={styles.sectionTitle}>
              {t("ai.settings.modelBehavior.generationTitle")}
            </h2>
          </div>
        </div>

        <div className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>
            {t("ai.settings.modelBehavior.effort")}
          </span>
          {capabilities.supported ? (
            <EffortLevelSelector
              levels={capabilities.levels}
              value={effectiveEffort}
              onChange={(value) =>
                setGeneration({
                  effort: value as typeof generation.effort,
                })
              }
              ariaLabel={t("ai.settings.modelBehavior.effort")}
            />
          ) : (
            modelId.trim() && (
              <Button
                size="xs"
                variant="light"
                onClick={() =>
                  setModelOverride(overrideKey, {
                    ...(override ?? {}),
                    supportsReasoning: true,
                  })
                }
              >
                {t("ai.generation.enableReasoning")}
              </Button>
            )
          )}
          <span className={styles.fieldHint}>
            {capabilities.supported
              ? t("ai.settings.modelBehavior.effortHint")
              : t("ai.settings.modelBehavior.effortUnsupported")}
          </span>
        </div>

        {capabilities.supportsThinkingBudget &&
          capabilities.supported &&
          thinkingActive && (
            <NumberInput
              size="xs"
              label={t("ai.settings.modelBehavior.thinkingBudget")}
              description={t("ai.settings.modelBehavior.thinkingBudgetHint")}
              placeholder={t("ai.settings.modelBehavior.autoPlaceholder")}
              min={Math.max(1024, capabilities.minThinkingBudget)}
              step={1024}
              value={generation.thinkingBudget ?? ""}
              onChange={(value) =>
                setGeneration({
                  thinkingBudget:
                    typeof value === "number" && value > 0
                      ? value
                      : undefined,
                })
              }
            />
          )}

        <NumberInput
          size="xs"
          label={t("ai.settings.modelBehavior.maxOutputTokens")}
          description={t("ai.settings.modelBehavior.maxOutputHint")}
          placeholder={t("ai.settings.modelBehavior.autoPlaceholder")}
          min={64}
          step={256}
          value={generation.maxOutputTokens ?? ""}
          onChange={(value) =>
            setGeneration({
              maxOutputTokens:
                typeof value === "number" && value > 0 ? value : undefined,
            })
          }
        />

        <Switch
          size="xs"
          label={t("ai.settings.modelBehavior.showReasoning")}
          checked={generation.showReasoning}
          onChange={(event) =>
            setGeneration({ showReasoning: event.currentTarget.checked })
          }
        />
      </div>


      <div className={styles.card}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderText}>
            <h2 className={styles.sectionTitle}>
              {t("ai.settings.modelBehavior.compactionTitle")}
            </h2>
            <p className={styles.fieldHint}>
              {t("ai.settings.modelBehavior.compactionHint")}
            </p>
          </div>
        </div>

        <Switch
          size="xs"
          label={t("ai.settings.modelBehavior.autoCompact")}
          checked={compaction.enabled}
          onChange={(event) =>
            setCompaction({ enabled: event.currentTarget.checked })
          }
        />

        <div className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>
            {t("ai.settings.modelBehavior.compactionThreshold")}
          </span>
          <SegmentedControl
            size="xs"
            fullWidth
            radius="md"
            disabled={!compaction.enabled}
            value={String(compaction.thresholdPercent)}
            onChange={(value) =>
              setCompaction({ thresholdPercent: Number(value) })
            }
            data={[
              { label: "70%", value: "70" },
              { label: "80%", value: "80" },
              { label: "90%", value: "90" },
            ]}
          />
        </div>

        <NumberInput
          size="xs"
          label={t("ai.settings.modelBehavior.keepRecentMessages")}
          description={t("ai.settings.modelBehavior.keepRecentHint")}
          min={2}
          max={20}
          step={1}
          disabled={!compaction.enabled}
          value={compaction.keepRecentMessages}
          onChange={(value) =>
            setCompaction({
              keepRecentMessages:
                typeof value === "number"
                  ? Math.min(20, Math.max(2, Math.round(value)))
                  : 6,
            })
          }
        />
      </div>

      <div className={styles.card}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderText}>
            <h2 className={styles.sectionTitle}>
              {t("ai.settings.modelBehavior.overridesTitle")}
            </h2>
            <p className={styles.fieldHint}>
              {t("ai.settings.modelBehavior.overridesHint")}
            </p>
          </div>
        </div>

        <NumberInput
          size="xs"
          label={t("ai.settings.modelBehavior.contextOverride")}
          placeholder={
            modelInfo.contextWindow !== undefined
              ? String(modelInfo.contextWindow)
              : t("ai.settings.modelBehavior.unknown")
          }
          min={1024}
          step={1024}
          value={override?.contextWindow ?? ""}
          onChange={(value) =>
            updateOverride({
              contextWindow:
                typeof value === "number" && value > 0 ? value : undefined,
            })
          }
        />

        <Switch
          size="xs"
          label={t("ai.settings.modelBehavior.supportsReasoningOverride")}
          checked={modelInfo.supportsReasoning}
          onChange={(event) =>
            updateOverride({ supportsReasoning: event.currentTarget.checked })
          }
        />

        <Button
          size="xs"
          variant="subtle"
          disabled={!override}
          onClick={() => setModelOverride(overrideKey, null)}
        >
          {t("ai.settings.modelBehavior.resetOverrides")}
        </Button>
      </div>
    </div>
  );
};
