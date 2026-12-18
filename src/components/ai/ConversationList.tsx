import React, { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Text,
  ActionIcon,
  ScrollArea,
  Button,
  TextInput,
  Tooltip,
  Modal,
  Group,
} from "@mantine/core";
import {
  IconPlus,
  IconTrash,
  IconPencil,
  IconSearch,
  IconMessage,
  IconMessages,
  IconX,
} from "@tabler/icons-react";
import { startOfDay, subDays } from "date-fns";
import { useAIStore, Conversation } from "../../stores/aiStore";
import styles from "./ConversationList.module.css";

interface ConversationListProps {
  onClose?: () => void;
}

function formatRelativeTime(ts: number, lang: string): string | null {
  const diffSec = Math.round((ts - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return null;
  try {
    const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
    if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
    if (abs < 86400 * 30) return rtf.format(Math.round(diffSec / 86400), "day");
    return new Intl.DateTimeFormat(lang, {
      month: "short",
      day: "numeric",
    }).format(ts);
  } catch {
    return new Date(ts).toLocaleDateString();
  }
}

export const ConversationList: React.FC<ConversationListProps> = ({
  onClose,
}) => {
  const { t, i18n } = useTranslation();
  const {
    conversations,
    activeConversationId,
    setActiveConversation,
    deleteConversation,
    createConversation,
    updateConversationTitle,
  } = useAIStore();

  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const skipBlurCommitRef = useRef(false);

  const handleCreate = () => {
    createConversation();
    if (onClose) onClose();
  };

  const handleSelect = (id: string) => {
    setActiveConversation(id);
    if (onClose) onClose();
  };

  const startRename = (conv: Conversation) => {
    skipBlurCommitRef.current = false;
    setEditingId(conv.id);
    setEditValue(conv.title || "");
    requestAnimationFrame(() => editInputRef.current?.select());
  };

  const commitRename = (id: string) => {
    const next = editValue.trim();
    if (next) updateConversationTitle(id, next);
    skipBlurCommitRef.current = true;
    setEditingId(null);
    setEditValue("");
  };

  const cancelRename = () => {
    skipBlurCommitRef.current = true;
    setEditingId(null);
    setEditValue("");
  };

  const confirmDelete = () => {
    if (pendingDelete) deleteConversation(pendingDelete.id);
    setPendingDelete(null);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) =>
      (c.title || "").toLowerCase().includes(q),
    );
  }, [conversations, query]);

  const groups = useMemo(() => {
    const today = startOfDay(new Date()).getTime();
    const yesterday = startOfDay(subDays(new Date(), 1)).getTime();
    const weekStart = startOfDay(subDays(new Date(), 7)).getTime();

    const sorted = [...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
    const buckets: { key: string; label: string; items: Conversation[] }[] = [
      { key: "today", label: t("ai.historyToday"), items: [] },
      { key: "yesterday", label: t("ai.historyYesterday"), items: [] },
      { key: "week", label: t("ai.historyPrevious7Days"), items: [] },
      { key: "older", label: t("ai.historyOlder"), items: [] },
    ];

    for (const conv of sorted) {
      if (conv.updatedAt >= today) buckets[0].items.push(conv);
      else if (conv.updatedAt >= yesterday) buckets[1].items.push(conv);
      else if (conv.updatedAt >= weekStart) buckets[2].items.push(conv);
      else buckets[3].items.push(conv);
    }
    return buckets.filter((b) => b.items.length > 0);
  }, [filtered, t]);

  return (
    <>
      <Modal
        opened={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title={t("ai.deleteConfirmTitle")}
        centered
        size="xs"
      >
        <Text size="xs" c="dimmed" mb="md">
          {t("ai.deleteConfirmMessage", {
            title: pendingDelete?.title || t("ai.newChat"),
          })}
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button
            size="xs"
            variant="default"
            onClick={() => setPendingDelete(null)}
          >
            {t("ai.cancel")}
          </Button>
          <Button size="xs" color="red" onClick={confirmDelete}>
            {t("ai.deleteAction")}
          </Button>
        </Group>
      </Modal>

      <div className={styles.list}>
        <Button
          className={styles.newButton}
          variant="light"
          leftSection={<IconPlus size={16} />}
          fullWidth
          onClick={handleCreate}
        >
          {t("ai.newChat")}
        </Button>

        <TextInput
          className={styles.search}
          size="xs"
          placeholder={t("ai.searchConversations")}
          aria-label={t("ai.searchConversations")}
          leftSection={<IconSearch size={14} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          rightSection={
            query ? (
              <ActionIcon
                variant="subtle"
                color="gray"
                size="xs"
                aria-label={t("ai.clearSearch")}
                onClick={() => setQuery("")}
              >
                <IconX size={12} />
              </ActionIcon>
            ) : null
          }
        />

        <ScrollArea className={styles.scroll} type="auto">
          {filtered.length === 0 ? (
            <div className={styles.empty}>
              {query ? (
                <IconSearch size={20} className={styles.emptyIcon} />
              ) : (
                <IconMessages size={20} className={styles.emptyIcon} />
              )}
              <Text size="xs" c="dimmed">
                {query ? t("ai.noSearchResults") : t("ai.noConversations")}
              </Text>
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.key} className={styles.group}>
                <div className={styles.groupLabel}>{group.label}</div>
                <div className={styles.items} role="list">
                  {group.items.map((conv) => {
                    const isActive = conv.id === activeConversationId;
                    const isEditing = editingId === conv.id;
                    const relative = formatRelativeTime(
                      conv.updatedAt,
                      i18n.language,
                    );
                    const messageCount = conv.messages.length;
                    return (
                      <div
                        key={conv.id}
                        role="listitem"
                        className={`${styles.itemRow} ${
                          isActive ? styles.itemRowActive : ""
                        }`}
                      >
                        {isEditing ? (
                          <TextInput
                            ref={editInputRef}
                            className={styles.renameInput}
                            size="xs"
                            aria-label={t("ai.renameConversation")}
                            value={editValue}
                            onChange={(e) =>
                              setEditValue(e.currentTarget.value)
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                commitRename(conv.id);
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                cancelRename();
                              }
                            }}
                            onBlur={() => {
                              if (skipBlurCommitRef.current) {
                                skipBlurCommitRef.current = false;
                                return;
                              }
                              commitRename(conv.id);
                            }}
                            autoFocus
                          />
                        ) : (
                          <>
                            <button
                              type="button"
                              className={styles.itemMain}
                              onClick={() => handleSelect(conv.id)}
                              aria-current={isActive ? "true" : undefined}
                            >
                              <span
                                className={`${styles.itemTitle} ${
                                  isActive ? styles.itemTitleActive : ""
                                }`}
                              >
                                {conv.title || t("ai.newChat")}
                              </span>
                              <span className={styles.itemMeta}>
                                <IconMessage size={12} aria-hidden="true" />
                                {t("ai.messageCount", { count: messageCount })}
                                {relative ? ` · ${relative}` : ""}
                              </span>
                            </button>
                            <div className={styles.itemActions}>
                              <Tooltip label={t("ai.renameConversation")}>
                                <ActionIcon
                                  variant="subtle"
                                  color="gray"
                                  size="sm"
                                  aria-label={t("ai.renameConversation")}
                                  onClick={() => startRename(conv)}
                                >
                                  <IconPencil size={14} />
                                </ActionIcon>
                              </Tooltip>
                              <Tooltip label={t("ai.deleteConversation")}>
                                <ActionIcon
                                  variant="subtle"
                                  color="red"
                                  size="sm"
                                  aria-label={t("ai.deleteConversation")}
                                  onClick={() => setPendingDelete(conv)}
                                >
                                  <IconTrash size={14} />
                                </ActionIcon>
                              </Tooltip>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </ScrollArea>
      </div>
    </>
  );
};
