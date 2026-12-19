import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Group, Progress } from "@mantine/core";
import { IconPlayerStop, IconRefresh } from "@tabler/icons-react";
import { indexingService } from "../../../services/indexingService";
import { getProviderDefinition } from "../../../services/aiProviders";
import { useAIStore } from "../../../stores/aiStore";
import styles from "./AISettingsPanel.module.css";

export const KnowledgeSettings: React.FC = () => {
  const { t } = useTranslation();
  const provider = useAIStore((state) => state.provider);
  const [isIndexing, setIsIndexing] = useState(indexingService.isIndexing);
  const [indexProgress, setIndexProgress] = useState(
    indexingService.total > 0
      ? (indexingService.progress / indexingService.total) * 100
      : 0,
  );

  const definition = getProviderDefinition(provider);
  const supportsEmbeddings = Boolean(definition?.capabilities.embeddings);

  const handleIndex = async () => {
    try {
      if (indexingService.isIndexing) {
        indexingService.stop();
        setIsIndexing(false);
      } else {
        setIsIndexing(true);
        setIndexProgress(0);
        await indexingService.buildIndex((current, total) => {
          setIndexProgress(total > 0 ? (current / total) * 100 : 0);
        });
        setIsIndexing(false);
      }
    } catch (error) {
      console.error("Indexing failed:", error);
      setIsIndexing(false);
    }
  };

  return (
    <section className={styles.card} aria-busy={isIndexing}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionHeaderText}>
          <h2 className={styles.sectionTitle}>
            {t("ai.settings.knowledgeBase")}
          </h2>
          <p className={styles.fieldHint}>
            {t("ai.settings.indexingHint")}
          </p>
        </div>
      </div>

      {!supportsEmbeddings && !isIndexing && (
        <div className={styles.notice}>
          <span>{t("ai.settings.embeddingsUnsupported")}</span>
        </div>
      )}

      <Group justify="space-between" gap="xs" wrap="nowrap">
        <span className={styles.kbTitle}>
          {t("ai.settings.projectIndexing")}
        </span>
        <Button
          size="xs"
          variant="light"
          color={isIndexing ? "red" : "blue"}
          leftSection={
            isIndexing ? (
              <IconPlayerStop size={13} />
            ) : (
              <IconRefresh size={13} />
            )
          }
          onClick={() => void handleIndex()}
          disabled={!supportsEmbeddings && !isIndexing}
        >
          {isIndexing ? t("ai.settings.stop") : t("ai.settings.buildIndex")}
        </Button>
      </Group>

      {(isIndexing || indexProgress > 0) && (
        <div className={styles.progressWrap}>
          <Progress
            value={indexProgress}
            size="sm"
            animated={isIndexing}
            aria-label={t("ai.settings.projectIndexing")}
          />
          <span className={styles.progressLabel}>
            {Math.round(indexProgress)}%
          </span>
        </div>
      )}
    </section>
  );
};
