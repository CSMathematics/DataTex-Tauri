import React, { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Box,
  Button,
  ScrollArea,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMagnifyingGlass, faTags } from "@fortawesome/free-solid-svg-icons";
import { useTagStore } from "../../stores/tagStore";
import type { Tag } from "../../types/tags";

interface TagSidebarPanelProps {
  onOpenStudio?: (tagId?: string) => void;
  /** Opens the database table; the tag filter is already set in the store. */
  onFilterTag?: (tag: Tag) => void;
}

export const TagSidebarPanel: React.FC<TagSidebarPanelProps> = ({
  onOpenStudio,
  onFilterTag,
}) => {
  const { t } = useTranslation();
  const tags = useTagStore((state) => state.tags);
  const loading = useTagStore((state) => state.loading);
  const loadTags = useTagStore((state) => state.loadTags);
  const setSelectedTagId = useTagStore((state) => state.setSelectedTagId);
  const setTableTagFilter = useTagStore((state) => state.setTableTagFilter);
  const [search, setSearch] = useState("");

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const usage = (tag: Tag) => tag.total + (tag.bibEntries || 0);
    return tags
      .filter((tag) => !tag.archived)
      .filter((tag) => !query || tag.name.toLowerCase().includes(query))
      .sort((a, b) => {
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
        return usage(b) - usage(a) || a.name.localeCompare(b.name);
      });
  }, [tags, search]);

  const filterByTag = (tag: Tag) => {
    setSelectedTagId(tag.id);
    setTableTagFilter({
      allOf: [tag.name],
      anyOf: [],
      noneOf: [],
    });
    onFilterTag?.(tag);
  };

  return (
    <Stack gap="xs" p="xs" style={{ height: "100%" }}>
      <TextInput
        size="xs"
        placeholder={t("tags.studio.search", { defaultValue: "Search tags" })}
        leftSection={
          <FontAwesomeIcon icon={faMagnifyingGlass} style={{ width: 12 }} />
        }
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
      />
      <Button
        size="xs"
        variant="light"
        leftSection={<FontAwesomeIcon icon={faTags} style={{ width: 12 }} />}
        onClick={() => onOpenStudio?.()}
      >
        {t("tags.studio.open", { defaultValue: "Open Tag Studio" })}
      </Button>
      <ScrollArea style={{ flex: 1 }}>
        <Stack gap={2}>
          {visible.length === 0 && !loading && (
            <Text size="xs" c="dimmed" ta="center" mt="md">
              {t("tags.empty", { defaultValue: "No tags yet" })}
            </Text>
          )}
          {visible.map((tag) => (
            <Box
              key={tag.id}
              role="button"
              tabIndex={0}
              onClick={() => filterByTag(tag)}
              onKeyDown={(event) => {
                if (event.key === "Enter") filterByTag(tag);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 6px",
                borderRadius: 4,
                cursor: "pointer",
                paddingLeft: tag.parentId ? 18 : 6,
              }}
            >
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  backgroundColor: tag.color || "#868e96",
                  flexShrink: 0,
                }}
              />
              <Text size="xs" style={{ flex: 1 }} truncate>
                {tag.name}
              </Text>
              <Badge size="xs" variant="light" color="gray">
                {tag.total + tag.bibEntries}
              </Badge>
            </Box>
          ))}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};
