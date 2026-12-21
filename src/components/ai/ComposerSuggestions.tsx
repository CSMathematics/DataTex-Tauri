import React from "react";
import { useTranslation } from "react-i18next";
import { Loader } from "@mantine/core";
import { IconCommand, IconSparkles } from "@tabler/icons-react";
import type { PromptCommandDefinition, SkillDefinition } from "../../services/ai/aiAssets";
import type { BuiltInCommandId } from "../../services/ai/builtInCommands";
import type { DatabaseSuggestion } from "../../services/ai/databaseMentions";
import {
  attachmentToneColor,
  AttachmentIcon,
  commandToneColor,
} from "./AttachmentIcon";
import styles from "./ChatPanel.module.css";

export interface ComposerSuggestion {
  key: string;
  type: "resource" | "builtin" | "command" | "skill";
  id: string;
  title: string;
  description?: string;
  meta?: string;
  snippet?: string;
  hint?: string;
  source?: "project" | "global";
  resource?: DatabaseSuggestion;
  skill?: SkillDefinition;
  command?: PromptCommandDefinition;
  builtinId?: BuiltInCommandId;
}

export interface ComposerSuggestionGroup {
  type: "resource" | "command" | "skill";
  items: ComposerSuggestion[];
}

interface ComposerSuggestionsProps {
  id: string;
  open: boolean;
  groups: ComposerSuggestionGroup[];
  activeIndex: number;
  loading: boolean;
  emptyLabel?: string;
  onHover: (index: number) => void;
  onSelect: (item: ComposerSuggestion, index: number) => void;
}

export const ComposerSuggestions: React.FC<ComposerSuggestionsProps> = ({
  id,
  open,
  groups,
  activeIndex,
  loading,
  emptyLabel,
  onHover,
  onSelect,
}) => {
  const { t } = useTranslation();
  if (!open) return null;

  const groupLabels: Record<ComposerSuggestionGroup["type"], string> = {
    resource: t("ai.composer.suggestions.files"),
    command: t("ai.composer.suggestions.commands"),
    skill: t("ai.composer.suggestions.skills"),
  };

  let cursor = -1;
  const hasItems = groups.some((group) => group.items.length > 0);

  return (
    <div
      id={id}
      className={styles.suggestionsPanel}
      role="listbox"
      aria-label={t("ai.composer.suggestions.label")}
    >
      <div className={styles.suggestionsScroll}>
        {groups.map((group) => (
          <div key={group.type} className={styles.suggestionsGroup}>
            <div className={styles.suggestionsLabel}>{groupLabels[group.type]}</div>
            {group.items.map((item) => {
              cursor += 1;
              const index = cursor;
              const active = index === activeIndex;
              const sourceBadge =
                item.type === "builtin"
                  ? t("ai.composer.suggestions.builtinBadge")
                  : item.source === "project"
                    ? t("ai.composer.suggestions.projectBadge")
                    : item.source === "global"
                      ? t("ai.composer.suggestions.userBadge")
                      : undefined;
              const iconColor =
                item.type === "resource"
                  ? attachmentToneColor(
                      "resource",
                      item.resource?.kind,
                      item.resource?.path,
                    )
                  : item.type === "skill"
                    ? attachmentToneColor("skill")
                    : commandToneColor(item.type);
              const secondary =
                item.description ||
                item.snippet ||
                (item.type === "resource" ? item.meta : undefined);
              const tooltip = item.type === "resource" ? item.meta : undefined;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  id={`${id}-option-${index}`}
                  aria-selected={active}
                  title={tooltip}
                  className={`${styles.suggestionItem} ${
                    active ? styles.suggestionItemActive : ""
                  }`}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => onHover(index)}
                  onClick={() => onSelect(item, index)}
                >
                  <span
                    className={styles.suggestionIcon}
                    style={{
                      color: iconColor,
                      backgroundColor: `color-mix(in srgb, ${iconColor}, transparent 87%)`,
                    }}
                    aria-hidden="true"
                  >
                    {item.type === "resource" ? (
                      <AttachmentIcon
                        attachmentKind="resource"
                        resourceKind={item.resource?.kind}
                        path={item.resource?.path ?? item.meta}
                        size={12}
                      />
                    ) : item.type === "skill" ? (
                      <IconSparkles size={12} />
                    ) : (
                      <IconCommand size={12} />
                    )}
                  </span>
                  <span className={styles.suggestionText}>
                    <span className={styles.suggestionTitleRow}>
                      <span className={styles.suggestionTitle}>{item.title}</span>
                      {sourceBadge && (
                        <span className={styles.suggestionBadge}>{sourceBadge}</span>
                      )}
                      {item.hint && (
                        <span className={styles.suggestionHint}>{item.hint}</span>
                      )}
                    </span>
                    {secondary && (
                      <span className={styles.suggestionDesc}>{secondary}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
        {!hasItems && !loading && emptyLabel && (
          <div className={styles.suggestionsEmpty}>{emptyLabel}</div>
        )}
        {!hasItems && loading && (
          <div className={styles.suggestionsEmpty}>
            {t("ai.composer.suggestions.loading")}
          </div>
        )}
      </div>
      <div className={styles.suggestionsFooter}>
        {loading && <Loader size={10} aria-hidden="true" />}
        <span>{t("ai.composer.suggestions.hint")}</span>
      </div>
    </div>
  );
};
