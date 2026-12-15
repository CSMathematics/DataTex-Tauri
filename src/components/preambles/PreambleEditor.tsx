import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Center,
  Group,
  Loader,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCopy,
  faFileCode,
  faFloppyDisk,
  faLock,
  faPlay,
  faWandMagicSparkles,
} from "@fortawesome/free-solid-svg-icons";
import Editor from "@monaco-editor/react";
import type { OnMount } from "@monaco-editor/react";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { configureLatexMonaco } from "../../services/latexMonaco";
import { useSettingsStore } from "../../stores/settingsStore";
import type { PreambleEntry } from "./usePreambleLibrary";

export interface PreambleEditorProps {
  entry: PreambleEntry | null;
  content: string;
  readOnly: boolean;
  loading: boolean;
  dirty: boolean;
  busy: boolean;
  onChange: (value: string) => void;
  onSave: () => void;
  onTestCompile: () => void;
  onDuplicate: () => void;
  onCopy: () => void;
}

export const PreambleEditor = ({
  entry,
  content,
  readOnly,
  loading,
  dirty,
  busy,
  onChange,
  onSave,
  onTestCompile,
  onDuplicate,
  onCopy,
}: PreambleEditorProps) => {
  const { t } = useTranslation();
  const editorTheme = useSettingsStore((state) => state.settings.editor.theme);

  // Ctrl/Cmd+S saves the selected preamble. The ref keeps the Monaco command
  // bound to the latest handler without re-registering it on every render.
  const onSaveRef = useRef(onSave);
  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  const handleMount = useCallback<OnMount>((editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      onSaveRef.current();
    });
  }, []);

  if (!entry) {
    return (
      <Center h="100%" style={{ flex: 1 }}>
        <Stack align="center" gap="xs" maw={320}>
          <FontAwesomeIcon icon={faFileCode} size="2x" opacity={0.4} />
          <Text size="sm" c="dimmed" ta="center">
            {t("preambles.selectPrompt", {
              defaultValue:
                "Select a preamble on the left to read or edit it.",
            })}
          </Text>
        </Stack>
      </Center>
    );
  }

  return (
    <Box
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--app-bg)",
      }}
    >
      <Group
        h={44}
        px="sm"
        gap="xs"
        justify="space-between"
        wrap="nowrap"
        style={{
          flexShrink: 0,
          borderBottom: "1px solid var(--app-border-color)",
        }}
      >
        <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
          <Box c="dimmed" style={{ display: "flex" }}>
            <FontAwesomeIcon
              icon={
                entry.kind === "auto"
                  ? faWandMagicSparkles
                  : entry.kind === "builtin"
                    ? faLock
                    : faFileCode
              }
            />
          </Box>
          <Text size="sm" fw={600} truncate>
            {entry.label}
          </Text>
          {readOnly && (
            <Badge size="xs" variant="light" color="gray">
              {entry.kind === "builtin"
                ? t("preambles.readOnly", { defaultValue: "Read-only" })
                : t("preambles.generated", { defaultValue: "Generated" })}
            </Badge>
          )}
          {dirty && (
            <Badge size="xs" variant="light" color="orange">
              {t("preambles.unsaved", { defaultValue: "Unsaved" })}
            </Badge>
          )}
        </Group>
        <Group gap={4} wrap="nowrap">
          <Tooltip label={t("preambles.copy", { defaultValue: "Copy content" })}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t("preambles.copy", { defaultValue: "Copy content" })}
              onClick={onCopy}
            >
              <FontAwesomeIcon icon={faCopy} size="sm" />
            </ActionIcon>
          </Tooltip>
          {readOnly && entry.kind === "builtin" && (
            <Button
              size="xs"
              variant="default"
              leftSection={<FontAwesomeIcon icon={faCopy} />}
              onClick={onDuplicate}
            >
              {t("preambles.duplicate", { defaultValue: "Duplicate" })}
            </Button>
          )}
          <Button
            size="xs"
            variant="default"
            leftSection={<FontAwesomeIcon icon={faPlay} />}
            onClick={onTestCompile}
            disabled={!content.trim() || busy || entry.kind === "auto"}
          >
            {t("preambles.testCompile", { defaultValue: "Test compile" })}
          </Button>
          {!readOnly && (
            <Button
              size="xs"
              leftSection={<FontAwesomeIcon icon={faFloppyDisk} />}
              onClick={onSave}
              loading={busy}
              disabled={!dirty}
            >
              {t("common.save", { defaultValue: "Save" })}
            </Button>
          )}
        </Group>
      </Group>

      <Box style={{ flex: 1, minHeight: 0, position: "relative" }}>
        {loading ? (
          <Center h="100%">
            <Loader size="sm" />
          </Center>
        ) : (
          <Editor
            height="100%"
            defaultLanguage="my-latex"
            beforeMount={configureLatexMonaco}
            onMount={handleMount}
            value={content}
            theme={editorTheme}
            onChange={(value) => onChange(value ?? "")}
            options={{
              readOnly,
              minimap: { enabled: false },
              lineNumbers: "on",
              scrollBeyondLastLine: false,
              contextmenu: false,
              wordWrap: "on",
              fontFamily: "monospace",
              fontSize: 12,
              tabSize: 2,
              automaticLayout: true,
              renderWhitespace: "selection",
            }}
          />
        )}
      </Box>
    </Box>
  );
};
