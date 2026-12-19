import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  IconChevronRight,
  IconSparkles,
} from "@tabler/icons-react";
import styles from "./ChatPanel.module.css";

interface ConversationSummaryProps {
  summary: string;
  coveredMessages?: number;
  updatedAt?: number;
}

const ConversationSummaryComponent: React.FC<ConversationSummaryProps> = ({
  summary,
  coveredMessages,
  updatedAt,
}) => {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const preview = summary.length > 180 ? `${summary.slice(0, 177)}…` : summary;
  const updatedLabel = updatedAt
    ? new Date(updatedAt).toLocaleTimeString(i18n.language || "en", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <div className={styles.summaryCard}>
      <button
        type="button"
        className={styles.summaryToggle}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <IconChevronRight
          size={13}
          className={`${styles.summaryChevron} ${
            open ? styles.summaryChevronOpen : ""
          }`}
          aria-hidden="true"
        />
        <span className={styles.summaryIcon} aria-hidden="true">
          <IconSparkles size={12} />
        </span>
        <span className={styles.summaryHeading}>
          {t("ai.summary.title")}
        </span>
        {coveredMessages ? (
          <span className={styles.summaryMeta}>
            {t("ai.summary.covered", { count: coveredMessages })}
          </span>
        ) : null}
        {updatedLabel ? (
          <span className={styles.summaryMeta}>{updatedLabel}</span>
        ) : null}
      </button>
      {open ? (
        <div className={styles.summaryBody}>{summary}</div>
      ) : (
        <div className={styles.summaryPreview}>{preview}</div>
      )}
    </div>
  );
};

export const ConversationSummary = React.memo(ConversationSummaryComponent);
ConversationSummary.displayName = "ConversationSummary";
