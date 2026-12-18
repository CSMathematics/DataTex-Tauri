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
  const [tagName, setTagName] = useState<string | null>(null);

  const byKey = useMemo(() => {
    const map = new Map<string, Tag>();
    for (const tag of tags) map.set(tag.nameKey, tag);
    return map;
  }, [tags]);

  const tagOptions = useMemo(
    () =>
      tags
        .filter((tag) => !tag.archived)
        .map((tag) => ({ value: tag.name, label: `${tag.name} (${tag.total})` })),
    [tags],
  );

  const addFilter = () => {
    if (!tagName) return;
    const name = tagName;
    if (!filter.allOf.includes(name) && !filter.anyOf.includes(name) && !filter.noneOf.includes(name)) {
      if (mode === "AND") onChange({ ...filter, allOf: [...filter.allOf, name] });
      if (mode === "OR") onChange({ ...filter, anyOf: [...filter.anyOf, name] });
      if (mode === "NOT") onChange({ ...filter, noneOf: [...filter.noneOf, name] });
    }
    setTagName(null);
  };

  const remove = (kind: keyof TagFilter, name: string) => {
    onChange({ ...filter, [kind]: filter[kind].filter((v) => v !== name) });
  };

  const hasFilters =
    filter.allOf.length + filter.anyOf.length + filter.noneOf.length > 0;

  const colorOf = (name: string) => byKey.get(name.trim().toLowerCase())?.color;

  return (
    <Group gap={6} wrap="wrap" align="center">
      <Select
        size="xs"
        w={170}
        placeholder={t("tags.filter.addTag", { defaultValue: "Filter by tag" })}
        data={tagOptions}
        value={tagName}
        onChange={setTagName}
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
      <Button size="compact-xs" variant="light" onClick={addFilter} disabled={!tagName}>
        {t("tags.filter.add", { defaultValue: "Add" })}
      </Button>
      {filter.allOf.map((name) => (
        <Group key={`and-${name}`} gap={2} wrap="nowrap">
          <span style={{ fontSize: 10, fontWeight: 700, opacity: 0.65 }}>AND</span>
          <TagChip name={name} color={colorOf(name)} onRemove={() => remove("allOf", name)} />
        </Group>
      ))}
      {filter.anyOf.map((name) => (
        <Group key={`or-${name}`} gap={2} wrap="nowrap">
          <span style={{ fontSize: 10, fontWeight: 700, opacity: 0.65 }}>OR</span>
          <TagChip name={name} color={colorOf(name)} onRemove={() => remove("anyOf", name)} />
        </Group>
      ))}
      {filter.noneOf.map((name) => (
        <Group key={`not-${name}`} gap={2} wrap="nowrap">
          <span style={{ fontSize: 10, fontWeight: 700, opacity: 0.65 }}>NOT</span>
          <TagChip name={name} color={colorOf(name)} onRemove={() => remove("noneOf", name)} />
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
