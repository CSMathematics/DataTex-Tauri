import React, { useEffect, useMemo, useState } from "react";
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  Group,
  Paper,
  ScrollArea,
  Select,
  Stack,
  Text,
  TextInput,
  Textarea,
  Tooltip,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowLeft,
  faPlus,
  faStar,
  faArchive,
  faTrash,
  faLink,
  faMagnifyingGlass,
} from "@fortawesome/free-solid-svg-icons";
import { useTagStore } from "../../stores/tagStore";
import { TAG_PALETTE, type Tag } from "../../types/tags";
import { TagChip } from "./TagChip";

interface TagStudioWorkspaceProps {
  onBack?: () => void;
}

const countParts = (tag: Tag): string[] => {
  const parts: string[] = [];
  if (tag.files) parts.push(`files ${tag.files}`);
  if (tag.documents) parts.push(`documents ${tag.documents}`);
  if (tag.tables) parts.push(`tables ${tag.tables}`);
  if (tag.figures) parts.push(`figures ${tag.figures}`);
  if (tag.commands) parts.push(`commands ${tag.commands}`);
  if (tag.packages) parts.push(`packages ${tag.packages}`);
  if (tag.classes) parts.push(`classes ${tag.classes}`);
  if (tag.preambles) parts.push(`preambles ${tag.preambles}`);
  if (tag.bibliography) parts.push(`bibliography ${tag.bibliography}`);
  if (tag.bibEntries) parts.push(`bib entries ${tag.bibEntries}`);
  return parts;
};

export const TagStudioWorkspace: React.FC<TagStudioWorkspaceProps> = ({
  onBack,
}) => {
  const { t } = useTranslation();
  const tags = useTagStore((state) => state.tags);
  const loading = useTagStore((state) => state.loading);
  const selectedTagId = useTagStore((state) => state.selectedTagId);
  const setSelectedTagId = useTagStore((state) => state.setSelectedTagId);
  const loadTags = useTagStore((state) => state.loadTags);
  const createTag = useTagStore((state) => state.createTag);
  const updateTag = useTagStore((state) => state.updateTag);
  const deleteTag = useTagStore((state) => state.deleteTag);
  const mergeTags = useTagStore((state) => state.mergeTags);

  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [groupFilter, setGroupFilter] = useState<string | null>("all");
  const [newTagName, setNewTagName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState<string>("");
  const [editDescription, setEditDescription] = useState("");
  const [editGroup, setEditGroup] = useState<string | null>(null);
  const [editFavorite, setEditFavorite] = useState(false);
  const [editArchived, setEditArchived] = useState(false);
  const [mergeTarget, setMergeTarget] = useState<string | null>(null);

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  const selected = useMemo(
    () => tags.find((tag) => tag.id === selectedTagId) || null,
    [tags, selectedTagId],
  );

  useEffect(() => {
    if (!selected) return;
    setEditName(selected.name);
    setEditColor(selected.color || TAG_PALETTE[0]);
    setEditDescription(selected.description || "");
    setEditGroup(selected.parentId || null);
    setEditFavorite(selected.isFavorite);
    setEditArchived(selected.archived);
    setMergeTarget(null);
  }, [selected]);

  const rootTags = useMemo(
    () => tags.filter((tag) => !tag.archived && !tag.parentId),
    [tags],
  );

  const groupOptions = useMemo(
    () => [
      {
        value: "all",
        label: t("tags.studio.allGroups", { defaultValue: "All groups" }),
      },
      { value: "ungrouped", label: t("tags.studio.ungrouped", { defaultValue: "Ungrouped" }) },
      ...rootTags.map((tag) => ({ value: tag.id, label: tag.name })),
    ],
    [rootTags, t],
  );

  const filteredTags = useMemo(() => {
    const query = search.trim().toLowerCase();
    return tags
      .filter((tag) => (showArchived ? true : !tag.archived))
      .filter((tag) => {
        if (groupFilter === "all") return true;
        if (groupFilter === "ungrouped") return !tag.parentId;
        return tag.parentId === groupFilter;
      })
      .filter((tag) => !query || tag.name.toLowerCase().includes(query))
      .sort((a, b) => {
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
        if (!!a.parentId !== !!b.parentId) return a.parentId ? 1 : -1;
        return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
      });
  }, [tags, search, showArchived, groupFilter]);

  const groupName = (parentId?: string | null) =>
    tags.find((tag) => tag.id === parentId)?.name;

  const handleCreate = async () => {
    const name = newTagName.trim();
    if (!name || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const tag = await createTag({ name });
      setNewTagName("");
      setSelectedTagId(tag.id);
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    if (!selected || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await updateTag({
        id: selected.id,
        name: editName,
        color: editColor,
        description: editDescription,
        parentId: editGroup || "",
        isFavorite: editFavorite,
        archived: editArchived,
      });
      setMessage(t("tags.studio.saved", { defaultValue: "Saved" }));
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveToggle = async () => {
    if (!selected || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await updateTag({ id: selected.id, archived: !selected.archived });
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!selected || busy) return;
    const total = selected.total + selected.bibEntries;
    const ok = window.confirm(
      t("tags.studio.deleteConfirm", {
        name: selected.name,
        count: total,
        defaultValue: `Delete tag "${selected.name}"? It is attached to ${total} items. This cannot be undone.`,
      }),
    );
    if (!ok) return;
    setBusy(true);
    setMessage(null);
    try {
      const affected = await deleteTag(selected.id);
      setMessage(
        t("tags.studio.deleted", {
          count: affected,
          defaultValue: `Deleted tag (${affected} attachments removed)`,
        }),
      );
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleMerge = async () => {
    if (!selected || !mergeTarget || busy) return;
    const target = tags.find((tag) => tag.id === mergeTarget);
    if (!target) return;
    const ok = window.confirm(
      t("tags.studio.mergeConfirm", {
        source: selected.name,
        target: target.name,
        defaultValue: `Merge "${selected.name}" into "${target.name}"? All attachments move to the target.`,
      }),
    );
    if (!ok) return;
    setBusy(true);
    setMessage(null);
    try {
      const affected = await mergeTags([selected.id], target.id);
      setSelectedTagId(target.id);
      setMessage(
        t("tags.studio.merged", {
          count: affected,
          defaultValue: `Merged (${affected} new attachments)`,
        }),
      );
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  };

  const groupSelectData = rootTags
    .filter((tag) => tag.id !== selected?.id)
    .map((tag) => ({ value: tag.id, label: tag.name }));

  const mergeOptions = tags
    .filter((tag) => tag.id !== selected?.id)
    .map((tag) => ({ value: tag.id, label: tag.name }));

  return (
    <Box
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        backgroundColor: "var(--app-bg)",
      }}
    >
      {/* Header */}
      <Paper
        p="sm"
        style={{
          borderBottom: "1px solid var(--mantine-color-default-border)",
          borderRadius: 0,
        }}
      >
        <Group justify="space-between" wrap="wrap">
          <Group gap="sm">
            {onBack && (
              <ActionIcon variant="subtle" onClick={onBack} aria-label="Back">
                <FontAwesomeIcon icon={faArrowLeft} />
              </ActionIcon>
            )}
            <Text fw={700} size="lg">
              {t("tags.studio.title", { defaultValue: "Tag Studio" })}
            </Text>
            <Badge variant="light">
              {tags.length} {t("tags.studio.tags", { defaultValue: "tags" })}
            </Badge>
          </Group>
          <Group gap="xs">
            <TextInput
              size="xs"
              placeholder={t("tags.studio.newTag", { defaultValue: "New tag name" })}
              value={newTagName}
              onChange={(event) => setNewTagName(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleCreate();
              }}
            />
            <Button
              size="xs"
              leftSection={<FontAwesomeIcon icon={faPlus} />}
              onClick={() => void handleCreate()}
              loading={busy}
              disabled={!newTagName.trim()}
            >
              {t("tags.studio.create", { defaultValue: "New tag" })}
            </Button>
          </Group>
        </Group>
        {message && (
          <Text size="xs" c="dimmed" mt={4}>
            {message}
          </Text>
        )}
      </Paper>

      <Box style={{ flex: 1, display: "flex", minHeight: 0 }}>
        {/* Tag list */}
        <Box
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            minWidth: 0,
            borderRight: "1px solid var(--mantine-color-default-border)",
          }}
        >
          <Group p="xs" gap="xs" wrap="wrap">
            <TextInput
              size="xs"
              w={200}
              placeholder={t("tags.studio.search", { defaultValue: "Search tags" })}
              leftSection={<FontAwesomeIcon icon={faMagnifyingGlass} style={{ width: 12 }} />}
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
            <Select
              size="xs"
              w={170}
              data={groupOptions}
              value={groupFilter}
              onChange={(value) => setGroupFilter(value || "all")}
              allowDeselect={false}
              aria-label={t("tags.studio.groupFilter", { defaultValue: "Group filter" })}
            />
            <Checkbox
              size="xs"
              label={t("tags.studio.showArchived", { defaultValue: "Show archived" })}
              checked={showArchived}
              onChange={(event) => setShowArchived(event.currentTarget.checked)}
            />
            {loading && (
              <Text size="xs" c="dimmed">
                {t("common.loading", { defaultValue: "Loading..." })}
              </Text>
            )}
          </Group>
          <Divider />
          <ScrollArea style={{ flex: 1 }}>
            <Stack gap={0} p="xs">
              {filteredTags.length === 0 && (
                <Text size="sm" c="dimmed" p="md" ta="center">
                  {t("tags.empty", { defaultValue: "No tags yet" })}
                </Text>
              )}
              {filteredTags.map((tag) => {
                const parent = groupName(tag.parentId);
                const parts = countParts(tag);
                const unused = tag.total === 0 && tag.bibEntries === 0;
                return (
                  <Box
                    key={tag.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedTagId(tag.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") setSelectedTagId(tag.id);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "6px 8px",
                      borderRadius: 4,
                      cursor: "pointer",
                      backgroundColor:
                        selectedTagId === tag.id
                          ? "var(--mantine-color-default-hover)"
                          : undefined,
                      opacity: tag.archived ? 0.55 : 1,
                      paddingLeft: tag.parentId ? 24 : 8,
                    }}
                  >
                    {tag.isFavorite && (
                      <FontAwesomeIcon
                        icon={faStar}
                        style={{ width: 10, color: "#f08c00" }}
                      />
                    )}
                    <span
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: "50%",
                        backgroundColor: tag.color || "#868e96",
                        flexShrink: 0,
                      }}
                    />
                    <Box style={{ minWidth: 0, flex: 1 }}>
                      <Text size="sm" fw={500} truncate>
                        {tag.name}
                        {tag.archived && (
                          <Text span size="xs" c="dimmed">
                            {" "}
                            (archived)
                          </Text>
                        )}
                      </Text>
                      {parent && (
                        <Text size="10px" c="dimmed" truncate>
                          {parent}
                        </Text>
                      )}
                    </Box>
                    <Tooltip
                      label={parts.length > 0 ? parts.join(", ") : "unused"}
                      withArrow
                    >
                      <Badge size="xs" variant="light" color={unused ? "gray" : "blue"}>
                        {tag.total + tag.bibEntries}
                      </Badge>
                    </Tooltip>
                  </Box>
                );
              })}
            </Stack>
          </ScrollArea>
        </Box>

        {/* Details panel */}
        <Box
          style={{
            width: 360,
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <ScrollArea style={{ flex: 1 }}>
            {!selected ? (
              <Text size="sm" c="dimmed" p="lg" ta="center">
                {t("tags.studio.selectHint", {
                  defaultValue: "Select a tag to edit it.",
                })}
              </Text>
            ) : (
              <Stack gap="sm" p="md">
                <Text fw={600} size="sm">
                  {t("tags.studio.editTag", { defaultValue: "Edit tag" })}
                </Text>
                <TextInput
                  label={t("tags.studio.name", { defaultValue: "Name" })}
                  value={editName}
                  onChange={(event) => setEditName(event.currentTarget.value)}
                />
                <Box>
                  <Text size="xs" mb={4}>
                    {t("tags.studio.color", { defaultValue: "Color" })}
                  </Text>
                  <Group gap={6} mb={6}>
                    {TAG_PALETTE.map((color) => (
                      <Box
                        key={color}
                        role="button"
                        tabIndex={0}
                        aria-label={color}
                        onClick={() => setEditColor(color)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") setEditColor(color);
                        }}
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: "50%",
                          backgroundColor: color,
                          cursor: "pointer",
                          outline:
                            editColor.toLowerCase() === color.toLowerCase()
                              ? "2px solid var(--mantine-color-text)"
                              : "none",
                          outlineOffset: 2,
                        }}
                      />
                    ))}
                  </Group>
                  <TextInput
                    size="xs"
                    value={editColor}
                    onChange={(event) => setEditColor(event.currentTarget.value)}
                    placeholder="#RRGGBB"
                  />
                </Box>
                <Select
                  label={t("tags.studio.group", { defaultValue: "Group" })}
                  placeholder={t("tags.studio.noGroup", { defaultValue: "No group" })}
                  data={groupSelectData}
                  value={editGroup}
                  onChange={setEditGroup}
                  clearable
                />
                <Textarea
                  label={t("tags.studio.description", { defaultValue: "Description" })}
                  value={editDescription}
                  onChange={(event) => setEditDescription(event.currentTarget.value)}
                  autosize
                  minRows={2}
                />
                <Checkbox
                  label={t("tags.studio.favorite", { defaultValue: "Favorite" })}
                  checked={editFavorite}
                  onChange={(event) => setEditFavorite(event.currentTarget.checked)}
                />
                <Checkbox
                  label={t("tags.studio.archived", { defaultValue: "Archived" })}
                  checked={editArchived}
                  onChange={(event) => setEditArchived(event.currentTarget.checked)}
                />
                <Box>
                  <Text size="xs" c="dimmed" mb={4}>
                    {t("tags.studio.preview", { defaultValue: "Preview" })}
                  </Text>
                  <TagChip name={editName || selected.name} color={editColor} size="sm" />
                </Box>
                <Divider />
                <Box>
                  <Text size="xs" fw={600} mb={4}>
                    {t("tags.studio.usage", { defaultValue: "Used by" })}
                  </Text>
                  <Group gap={4} wrap="wrap">
                    <Badge size="xs" variant="light">
                      {t("tags.studio.total", { defaultValue: "Total" })}:{" "}
                      {selected.total + selected.bibEntries}
                    </Badge>
                    {countParts(selected).map((part) => (
                      <Badge key={part} size="xs" variant="outline">
                        {part}
                      </Badge>
                    ))}
                  </Group>
                </Box>
                <Group gap="xs">
                  <Button
                    size="xs"
                    onClick={() => void handleSave()}
                    loading={busy}
                    disabled={!editName.trim()}
                  >
                    {t("common.save", { defaultValue: "Save" })}
                  </Button>
                  <Button
                    size="xs"
                    variant="light"
                    color="gray"
                    leftSection={<FontAwesomeIcon icon={faArchive} style={{ width: 12 }} />}
                    onClick={() => void handleArchiveToggle()}
                    disabled={busy}
                  >
                    {selected.archived
                      ? t("tags.studio.unarchive", { defaultValue: "Unarchive" })
                      : t("tags.studio.archive", { defaultValue: "Archive" })}
                  </Button>
                </Group>
                <Divider
                  label={t("tags.studio.merge", { defaultValue: "Merge" })}
                  labelPosition="left"
                />
                <Group gap="xs" align="flex-end">
                  <Select
                    size="xs"
                    style={{ flex: 1 }}
                    placeholder={t("tags.studio.mergeInto", { defaultValue: "Into..." })}
                    data={mergeOptions}
                    value={mergeTarget}
                    onChange={setMergeTarget}
                    searchable
                  />
                  <Button
                    size="xs"
                    variant="light"
                    color="orange"
                    leftSection={<FontAwesomeIcon icon={faLink} style={{ width: 12 }} />}
                    disabled={!mergeTarget || busy}
                    onClick={() => void handleMerge()}
                  >
                    {t("tags.studio.mergeAction", { defaultValue: "Merge" })}
                  </Button>
                </Group>
                <Divider
                  label={t("tags.studio.danger", { defaultValue: "Danger zone" })}
                  labelPosition="left"
                  color="red"
                />
                <Button
                  size="xs"
                  variant="light"
                  color="red"
                  leftSection={<FontAwesomeIcon icon={faTrash} style={{ width: 12 }} />}
                  disabled={busy}
                  onClick={() => void handleDelete()}
                >
                  {t("tags.studio.delete", { defaultValue: "Delete permanently" })}
                </Button>
              </Stack>
            )}
          </ScrollArea>
        </Box>
      </Box>
    </Box>
  );
};
