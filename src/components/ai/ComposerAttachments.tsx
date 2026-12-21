import React from "react";
import { useTranslation } from "react-i18next";
import { Loader } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import type { DraftAttachment } from "../../services/ai/databaseMentions";
import {
  attachmentToneColor,
  AttachmentIcon,
} from "./AttachmentIcon";
import styles from "./ChatPanel.module.css";

interface ComposerAttachmentsProps {
  attachments: DraftAttachment[];
  onRemove: (key: string) => void;
}

export const ComposerAttachments: React.FC<ComposerAttachmentsProps> = ({
  attachments,
  onRemove,
}) => {
  const { t } = useTranslation();
  if (attachments.length === 0) return null;

  return (
    <div
      className={styles.composerAttachments}
      aria-label={t("ai.composer.attachmentsLabel")}
    >
      {attachments.map((draft) => {
        const attachment = draft.attachment;
        const truncated = Boolean(attachment?.truncated);
        return (
          <span
            key={draft.key}
            className={`${styles.attachmentChip} ${
              draft.status === "loading" ? styles.attachmentChipLoading : ""
            } ${draft.status === "error" ? styles.attachmentChipError : ""}`}
            title={draft.meta}
            data-kind={draft.kind}
          >
            <span
              className={styles.attachmentChipIcon}
              style={{
                color:
                  draft.kind === "skill"
                    ? attachmentToneColor("skill")
                    : attachmentToneColor(
                        "resource",
                        attachment?.kind === "resource"
                          ? attachment.resourceKind
                          : undefined,
                        attachment?.kind === "resource" ? attachment.path : undefined,
                      ),
              }}
              aria-hidden="true"
            >
              <AttachmentIcon
                attachmentKind={draft.kind}
                resourceKind={
                  attachment?.kind === "resource"
                    ? attachment.resourceKind
                    : undefined
                }
                path={
                  attachment?.kind === "resource"
                    ? attachment.path
                    : attachment?.kind === "skill"
                      ? attachment.path
                      : undefined
                }
                size={12}
              />
            </span>
            <span className={styles.attachmentChipLabel}>{draft.label}</span>
            {draft.status === "loading" && (
              <span className={styles.attachmentChipMeta}>
                {t("ai.composer.suggestions.loading")}
              </span>
            )}
            {truncated && draft.status === "ready" && (
              <span className={styles.attachmentChipMeta}>
                {t("ai.composer.suggestions.truncated")}
              </span>
            )}
            <button
              type="button"
              className={styles.attachmentChipRemove}
              onClick={() => onRemove(draft.key)}
              aria-label={t("ai.composer.suggestions.removeAttachment", {
                title: draft.label,
              })}
            >
              <IconX size={11} aria-hidden="true" />
            </button>
            {draft.status === "loading" && (
              <Loader size={10} aria-hidden="true" />
            )}
          </span>
        );
      })}
    </div>
  );
};
