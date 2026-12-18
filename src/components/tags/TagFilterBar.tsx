import React, { useMemo, useState } from "react";
import { Button, Group, Select } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { Tag, TagFilter } from "../../types/tags";
import { TagChip } from "./TagChip";

interface TagFilterBarProps {
  tags: Tag[];
  filter: TagFilter;
  onChange: (filter: TagFilter) => void;
}

type ToggleMode = "AND" | "OR" | "NOT";

export const TagFilterBar: React.FC<TagFilterBarProps> = ({
  tags,
  filter,
  onChange,
}) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<ToggleMode>("AND");
  const [tagValue, setTagValue] = useState<string | null>(null);

  const { byId, byNameKey } = useMemo(() => {
    const ids = new Map<string, Tag>();
    const keys = new Map<string, Tag>();
    for (const tag of tags) {
      ids.set(tag.id, tag);
      keys.set(tag.nameKey, tag);
    }
    return { byId: ids, byNameKey: keys };
  }, [tags]);

  const tagOptions = useMemo(
    () =>
      tags
        .filter((tag) => !tag.archived && !tag.isGroup)
        .map((tag) => ({ value: tag.id, label: `${tag.name} (${tag.total})` })),
    [tags],
  );

  const addFilter = () => {
    if (!tagValue) return;
    const value = tagValue;
    if (!filter.allOf.includes(value) && !filter.anyOf.includes(value) && !filter.noneOf.includes(value)) {
      if (mode === "AND") onChange({ ...filter, allOf: [...filter.allOf, value] });
      if (mode === "OR") onChange({ ...filter, anyOf: [...filter.anyOf, value] });
      if (mode === "NOT") onChange({ ...filter, noneOf: [...filter.noneOf, value] });
    }
    setTagValue(null);
  };

  const remove = (kind: keyof TagFilter, value: string) => {
    onChange({ ...filter, [kind]: filter[kind].filter((v) => v !== value) });
  };

  const hasFilters =
    filter.allOf.length + filter.anyOf.length + filter.noneOf.length > 0;

  const resolveTag = (value: string) =>
    byId.get(value) ?? byNameKey.get(value.trim().toLowerCase());
  const displayOf = (value: string) => resolveTag(value)?.name ?? value;
  const colorOf = (value: string) => resolveTag(value)?.color;

  return (
    <Group gap={6} wrap="wrap" align="center">
      <Select
        size="xs"
        w={170}
        placeholder={t("tags.filter.addTag", { defaultValue: "Filter by tag" })}
        data={tagOptions}
        value={tagValue}
        onChange={setTagValue}
        searchable
        clearable
        onKeyDown={(event) => {
          if (event.key === "Enter") addFilter();
        }}
      />
      <Select
        size="xs"
        w={84}
        data={["AND", "OR", "NOT"]}
        value={mode}
        onChange={(value) => setMode((value as ToggleMode) || "AND")}
        allowDeselect={false}
        aria-label={t("tags.filter.mode", { defaultValue: "Filter mode" })}
      />
      <Button size="compact-xs" variant="light" onClick={addFilter} disabled={!tagValue}>
        {t("tags.filter.add", { defaultValue: "Add" })}
      </Button>
      {filter.allOf.map((value) => (
        <Group key={`and-${value}`} gap={2} wrap="nowrap">
          <span style={{ fontSize: 10, fontWeight: 700, opacity: 0.65 }}>AND</span>
          <TagChip name={displayOf(value)} color={colorOf(value)} onRemove={() => remove("allOf", value)} />
        </Group>
      ))}
      {filter.anyOf.map((value) => (
        <Group key={`or-${value}`} gap={2} wrap="nowrap">
          <span style={{ fontSize: 10, fontWeight: 700, opacity: 0.65 }}>OR</span>
          <TagChip name={displayOf(value)} color={colorOf(value)} onRemove={() => remove("anyOf", value)} />
        </Group>
      ))}
      {filter.noneOf.map((value) => (
        <Group key={`not-${value}`} gap={2} wrap="nowrap">
          <span style={{ fontSize: 10, fontWeight: 700, opacity: 0.65 }}>NOT</span>
          <TagChip name={displayOf(value)} color={colorOf(value)} onRemove={() => remove("noneOf", value)} />
        </Group>
      ))}
      {hasFilters && (
        <Button
          size="compact-xs"
          variant="subtle"
          color="gray"
          onClick={() => onChange({ allOf: [], anyOf: [], noneOf: [] })}
        >
          {t("tags.filter.clear", { defaultValue: "Clear" })}
        </Button>
      )}
    </Group>
  );
};
