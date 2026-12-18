import React, { useMemo } from "react";
import { Button, Group, Menu, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { useTagStore } from "../../stores/tagStore";

interface BulkTagMenuProps {
  selectedIds: string[];
}

export const BulkTagMenu: React.FC<BulkTagMenuProps> = ({ selectedIds }) => {
  const { t } = useTranslation();
  const tags = useTagStore((state) => state.tags);
  const addTags = useTagStore((state) => state.addTagsToResources);
  const removeTags = useTagStore((state) => state.removeTagsFromResources);

  const activeTags = useMemo(
    () => tags.filter((tag) => !tag.archived && !tag.isGroup),
    [tags],
  );
  if (selectedIds.length === 0) return null;

  return (
    <Group gap={4} wrap="nowrap">
      <Menu shadow="md" width={220}>
        <Menu.Target>
          <Button size="compact-xs" variant="light">
            {t("tags.bulk.add", { defaultValue: "Add tag" })} ({selectedIds.length})
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {activeTags.length === 0 && (
            <Text size="xs" c="dimmed" p={6}>
              {t("tags.empty", { defaultValue: "No tags yet" })}
            </Text>
          )}
          {activeTags.map((tag) => (
            <Menu.Item key={tag.id} onClick={() => void addTags(selectedIds, [tag.id])}>
              <Group gap={6}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    backgroundColor: tag.color || "#868e96",
                  }}
                />
                <Text size="xs">{tag.name}</Text>
              </Group>
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
      <Menu shadow="md" width={220}>
        <Menu.Target>
          <Button size="compact-xs" variant="subtle" color="gray">
            {t("tags.bulk.remove", { defaultValue: "Remove tag" })}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {activeTags.map((tag) => (
            <Menu.Item key={tag.id} onClick={() => void removeTags(selectedIds, [tag.id])}>
              <Group gap={6}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    backgroundColor: tag.color || "#868e96",
                  }}
                />
                <Text size="xs">{tag.name}</Text>
              </Group>
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
};
