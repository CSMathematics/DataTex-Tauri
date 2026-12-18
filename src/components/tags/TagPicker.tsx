import React, { useEffect, useMemo, useRef, useState } from "react";
import { Box, Input, Paper, ScrollArea, Text, UnstyledButton } from "@mantine/core";
import { useTagStore } from "../../stores/tagStore";
import { TagChip } from "./TagChip";

interface TagPickerProps {
  label?: string;
  placeholder?: string;
  value: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
}

/**
 * Multi-select for tags with colored chips, search, and inline create.
 * Values are tag names (matching typed metadata `customTags`).
 */
export const TagPicker: React.FC<TagPickerProps> = ({
  label,
  placeholder = "Search or create tags...",
  value,
  onChange,
  disabled = false,
}) => {
  const tags = useTagStore((state) => state.tags);
  const loadTags = useTagStore((state) => state.loadTags);
  const createTag = useTagStore((state) => state.createTag);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (tags.length === 0) void loadTags();
  }, [tags.length, loadTags]);

  useEffect(() => {
    const onDocMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  const byKey = useMemo(() => {
    const map = new Map<string, { name: string; color?: string | null }>();
    for (const tag of tags) map.set(tag.nameKey, tag);
    for (const name of value) {
      const key = name.trim().toLowerCase();
      if (!map.has(key)) map.set(key, { name });
    }
    return map;
  }, [tags, value]);

  const selectedKeys = useMemo(
    () => new Set(value.map((v) => v.trim().toLowerCase())),
    [value],
  );

  const normalizedQuery = query.trim().toLowerCase();
  const activeTags = tags.filter((tag) => !tag.archived);
  const options = activeTags.filter(
    (tag) =>
      !selectedKeys.has(tag.nameKey) &&
      (!normalizedQuery || tag.name.toLowerCase().includes(normalizedQuery)),
  );
  const exactActive = normalizedQuery
    ? activeTags.find((tag) => tag.nameKey === normalizedQuery)
    : undefined;
  const exactArchived = normalizedQuery
    ? tags.find((tag) => tag.archived && tag.nameKey === normalizedQuery)
    : undefined;
  const exactExists =
    !!normalizedQuery &&
    (selectedKeys.has(normalizedQuery) || !!exactActive || !!exactArchived);

  const addValue = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (selectedKeys.has(key)) return;
    const existing = activeTags.find((tag) => tag.nameKey === key);
    onChange([...value, existing ? existing.name : trimmed]);
  };

  const removeValue = (name: string) => {
    const key = name.trim().toLowerCase();
    onChange(value.filter((v) => v.trim().toLowerCase() !== key));
  };

  const createAndAdd = async () => {
    const name = query.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      const tag = await createTag({ name });
      addValue(tag.name);
      setQuery("");
    } catch (error) {
      console.warn("Failed to create tag:", error);
      addValue(name);
      setQuery("");
    } finally {
      setCreating(false);
    }
  };

  return (
    <Input.Wrapper label={label}>
      <Box ref={rootRef} style={{ position: "relative" }}>
        <Box
          onClick={() => !disabled && setOpen(true)}
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 4,
            alignItems: "center",
            padding: "4px 6px",
            minHeight: 36,
            border: "1px solid var(--mantine-color-default-border)",
            borderRadius: 4,
            backgroundColor: "var(--mantine-color-body)",
            cursor: disabled ? "not-allowed" : "text",
          }}
        >
          {value.map((name) => {
            const tag = byKey.get(name.trim().toLowerCase());
            return (
              <TagChip
                key={name}
                name={name}
                color={tag?.color}
                onRemove={(event) => {
                  event.stopPropagation();
                  if (!disabled) removeValue(name);
                }}
              />
            );
          })}
          <input
            aria-label={label || placeholder}
            value={query}
            disabled={disabled}
            placeholder={value.length === 0 ? placeholder : ""}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (query.trim()) {
                  if (exactActive) addValue(exactActive.name);
                  else if (!exactArchived && !selectedKeys.has(normalizedQuery)) {
                    void createAndAdd();
                  }
                }
              } else if (
                event.key === "Backspace" &&
                query === "" &&
                value.length > 0
              ) {
                removeValue(value[value.length - 1]);
              } else if (event.key === "Escape") {
                setOpen(false);
              }
            }}
            style={{
              flex: 1,
              minWidth: 80,
              border: 0,
              outline: "none",
              background: "transparent",
              color: "inherit",
              fontSize: 13,
              padding: "2px 4px",
            }}
          />
        </Box>
        {open && !disabled && (
          <Paper
            shadow="md"
            withBorder
            style={{
              position: "absolute",
              zIndex: 400,
              top: "calc(100% + 4px)",
              left: 0,
              right: 0,
              maxHeight: 240,
              overflow: "hidden",
            }}
          >
            <ScrollArea.Autosize mah={240}>
              <Box p={4}>
                {options.map((tag) => (
                  <UnstyledButton
                    key={tag.id}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      addValue(tag.name);
                      setQuery("");
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      width: "100%",
                      padding: "4px 6px",
                      borderRadius: 4,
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
                    <Text size="xs" style={{ flex: 1 }}>
                      {tag.name}
                    </Text>
                    <Text size="10px" c="dimmed">
                      {tag.total}
                    </Text>
                  </UnstyledButton>
                ))}
                {exactArchived && (
                  <Text size="xs" c="dimmed" p={6}>
                    {`${exactArchived.name} (archived)`}
                  </Text>
                )}
                {normalizedQuery && !exactExists && (
                  <UnstyledButton
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => void createAndAdd()}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      width: "100%",
                      padding: "4px 6px",
                      borderRadius: 4,
                      color: "var(--mantine-color-blue-6)",
                    }}
                  >
                    <Text size="xs">
                      {creating
                        ? "Creating..."
                        : `+ Create "${query.trim()}"`}
                    </Text>
                  </UnstyledButton>
                )}
                {options.length === 0 && !normalizedQuery && (
                  <Text size="xs" c="dimmed" p={6}>
                    No tags yet
                  </Text>
                )}
              </Box>
            </ScrollArea.Autosize>
          </Paper>
        )}
      </Box>
    </Input.Wrapper>
  );
};
