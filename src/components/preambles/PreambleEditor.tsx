import { Alert, Box, Button, Center, Loader, Stack, Text } from "@mantine/core";
import Editor from "@monaco-editor/react";
import { useTranslation } from "react-i18next";
import { configureLatexMonaco } from "../../services/latexMonaco";
import { useSettingsStore } from "../../stores/settingsStore";

export function PreambleEditor({ name, content, readOnly, loading, readError, onRetry, onChange }: {
  name: string;
  content: string;
  readOnly: boolean;
  loading: boolean;
  readError?: string;
  onRetry: () => void;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const theme = useSettingsStore((state) => state.settings.editor.theme);
  const fontSize = useSettingsStore((state) => state.settings.editor.fontSize);

  if (loading) {
    return (
      <Center style={{ flex: 1 }}>
        <Stack align="center" gap="xs" role="status">
          <Loader size="sm" />
          <Text size="sm">{t("preambles.loadingContent", { defaultValue: "Loading preamble…" })}</Text>
        </Stack>
      </Center>
    );
  }
  if (readError) {
    return (
      <Box p="md" style={{ flex: 1, overflow: "auto" }}>
        <Stack align="flex-start" gap="sm">
          <Alert color="red" role="alert" title={t("preambles.readError", { defaultValue: "Could not read the preamble" })}>
            {readError}
          </Alert>
          <Button variant="light" onClick={onRetry}>{t("preambles.retry", { defaultValue: "Retry" })}</Button>
        </Stack>
      </Box>
    );
  }
  return (
    <Box style={{ flex: 1, minHeight: 0 }}>
      <Editor
        height="100%"
        defaultLanguage="my-latex"
        beforeMount={configureLatexMonaco}
        value={content}
        theme={theme}
        onChange={(value) => onChange(value ?? "")}
        options={{
          ariaLabel: t("preambles.editorLabel", { defaultValue: "LaTeX source of {{name}}", name }),
          readOnly,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          wordWrap: "on",
          fontSize,
          automaticLayout: true,
        }}
      />
    </Box>
  );
}
