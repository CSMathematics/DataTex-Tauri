import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  ActionIcon,
  Box,
  Button,
  Group,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowDown,
  faArrowUp,
  faBookmark,
  faFilePdf,
  faSyncAlt,
  faTimes,
  faTriangleExclamation,
} from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { readFile, readTextFile, stat } from "@tauri-apps/plugin-fs";
import {
  useInsertBasketStore,
  type InsertBasketItem,
} from "../../stores/insertBasketStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { PdfViewerContainer } from "./PdfViewerContainer";
import { EmptyState, LoadingState } from "../ui";
import { loadLocalMonaco } from "../../services/monacoLoader";
import { configureLatexMonaco } from "../../services/latexMonaco";
import {
  packageLabel,
  requiredLatexFiles,
} from "../../services/latexRequirements";
import { BasketSetsModal } from "./BasketSetsModal";

const CodeEditor = lazy(() =>
  loadLocalMonaco().then(({ reactMonaco }) => ({
    default: reactMonaco.default,
  })),
);

const pdfPathFor = (path: string) => path.replace(/\.tex$/i, ".pdf");

/** Keeps the first real LaTeX error instead of the whole compiler output. */
const formatCompileError = (raw: unknown): string => {
  const lines = String(raw)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const start = lines.findIndex((line) => line.startsWith("!"));
  const picked =
    start >= 0 ? lines.slice(start, start + 3) : lines.slice(0, 3);
  const text = picked.join(" ");
  return text.length > 400 ? `${text.slice(0, 400)}…` : text;
};

/**
 * PDF pane of the basket. A sibling PDF is shown only when it is not older
 * than the .tex file, so an old build can never pass as a preview. Otherwise
 * the pane asks for a build. A fragment without `\documentclass` is compiled
 * inside a small default preamble.
 */
function PdfPreview({ item }: { item: InsertBasketItem }) {
  const { t } = useTranslation();
  const compileResource = useDatabaseStore((state) => state.compileResource);
  const pdfPath = pdfPathFor(item.path);

  const [refresh, setRefresh] = useState(0);
  const [checking, setChecking] = useState(true);
  const [pdf, setPdf] = useState<{ path: string; url: string } | null>(null);
  const [pdfTime, setPdfTime] = useState<Date | null>(null);
  const [stale, setStale] = useState(false);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);

  const replacePdf = (next: { path: string; url: string } | null) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = next?.url ?? null;
    setPdf(next);
  };

  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setChecking(true);
    setError(null);
    setStale(false);
    replacePdf(null);

    const load = async () => {
      let sourceTime: Date | null = null;
      let builtTime: Date | null = null;
      try {
        sourceTime = (await stat(item.path)).mtime ?? null;
      } catch {
        sourceTime = null;
      }
      try {
        builtTime = (await stat(pdfPath)).mtime ?? null;
      } catch {
        builtTime = null;
      }
      if (cancelled) return;

      // No timestamps means we cannot prove the PDF matches the source.
      const fresh = Boolean(
        sourceTime &&
          builtTime &&
          builtTime.getTime() >= sourceTime.getTime(),
      );
      setPdfTime(builtTime);
      if (!fresh) {
        setStale(Boolean(builtTime));
        setChecking(false);
        return;
      }

      try {
        const bytes = await readFile(pdfPath);
        if (cancelled) return;
        if (bytes.byteLength === 0) throw new Error("empty");
        replacePdf({
          path: pdfPath,
          url: URL.createObjectURL(
            new Blob([bytes], { type: "application/pdf" }),
          ),
        });
      } catch {
        if (!cancelled) setStale(true);
      } finally {
        if (!cancelled) setChecking(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [item.path, pdfPath, refresh]);

  const handleBuild = async () => {
    setBuilding(true);
    setError(null);
    try {
      const source = await readTextFile(item.path);
      const preamble = /\\documentclass/.test(source)
        ? undefined
        : await invoke<string>("fragment_preamble_cmd");
      await compileResource(item.id, preamble);
      setRefresh((key) => key + 1);
    } catch (err) {
      setError(formatCompileError(err));
    } finally {
      setBuilding(false);
    }
  };

  if (checking) return <LoadingState message={t("common.loading")} />;

  if (!pdf) {
    return (
      <ScrollArea h="100%">
        <Stack align="center" justify="center" gap="xs" p="md">
          <Text size="xs" c="dimmed" ta="center">
            {stale
              ? t("database.basket.pdfStale")
              : t("database.basket.pdfMissing")}
          </Text>
          <Button
            size="compact-xs"
            variant="light"
            leftSection={<FontAwesomeIcon icon={faFilePdf} />}
            loading={building}
            onClick={handleBuild}
          >
            {t("database.basket.compile")}
          </Button>
          {error && (
            <Text
              size="xs"
              c="red"
              ta="center"
              style={{ userSelect: "text" }}
            >
              {t("database.basket.buildFailed")} {error}
            </Text>
          )}
        </Stack>
      </ScrollArea>
    );
  }

  return (
    <Box style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <Group justify="space-between" gap="xs" px="xs" py={2}>
        <Text size="xs" c="dimmed" truncate>
          {t("database.basket.pdfBuiltAt", {
            date: pdfTime ? pdfTime.toLocaleString() : "—",
          })}
        </Text>
        <Tooltip label={t("database.basket.rebuild")}>
          <ActionIcon
            size="sm"
            variant="subtle"
            color="gray"
            aria-label={t("database.basket.rebuild")}
            loading={building}
            onClick={handleBuild}
          >
            <FontAwesomeIcon icon={faSyncAlt} style={{ height: 12 }} />
          </ActionIcon>
        </Tooltip>
      </Group>
      {error && (
        <Text size="xs" c="red" px="xs" pb={4} style={{ userSelect: "text" }}>
          {t("database.basket.buildFailed")} {error}
        </Text>
      )}
      <Box style={{ flex: 1, position: "relative", minHeight: 0 }}>
        <PdfViewerContainer
          pdfPath={pdf.path}
          pdfUrl={pdf.url}
          isVisible
        />
      </Box>
    </Box>
  );
}

/**
 * Right-panel basket: ordered list of the files picked in the table, with a
 * read-only code view and a PDF preview of the selected file.
 */
export const InsertBasketPanel = () => {
  const { t } = useTranslation();
  const items = useInsertBasketStore((state) => state.items);
  const removeItem = useInsertBasketStore((state) => state.remove);
  const moveItem = useInsertBasketStore((state) => state.move);
  const editorTheme = useSettingsStore((state) => state.settings.editor.theme);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<"code" | "pdf" | "merged">("code");
  const [codeContent, setCodeContent] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [sources, setSources] = useState<Record<string, string>>({});
  const [missingFiles, setMissingFiles] = useState<string[]>([]);
  const [setsOpen, setSetsOpen] = useState(false);

  const selectedItem: InsertBasketItem | undefined = useMemo(() => {
    if (items.length === 0) return undefined;
    return items.find((item) => item.id === selectedId) ?? items[0];
  }, [items, selectedId]);

  // Keep the selection valid when the list changes.
  useEffect(() => {
    if (!selectedItem) {
      if (selectedId !== null) setSelectedId(null);
      return;
    }
    if (selectedItem.id !== selectedId) setSelectedId(selectedItem.id);
  }, [selectedItem, selectedId]);

  // Read every basket file once: the merged preview and the package check
  // both need the sources.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const next: Record<string, string> = {};
      await Promise.all(
        items.map(async (item) => {
          try {
            next[item.id] = await readTextFile(item.path);
          } catch {
            // Mark the file as read so the preview can finish. Its block
            // stays empty.
            next[item.id] = "";
          }
        }),
      );
      if (!cancelled) setSources(next);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [items]);

  // Warn about LaTeX files that are not installed.
  useEffect(() => {
    let cancelled = false;
    const files = requiredLatexFiles(Object.values(sources));
    if (files.length === 0) {
      setMissingFiles([]);
      return;
    }
    invoke<string[]>("missing_latex_files_cmd", { files })
      .then((missing) => {
        if (!cancelled) setMissingFiles(missing);
      })
      .catch(() => {
        if (!cancelled) setMissingFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, [sources]);

  const mergedContent = useMemo(
    () =>
      items
        .map(
          (item) =>
            `% Inserted from: ${item.title || item.path}\n${(
              sources[item.id] ?? ""
            ).replace(/\s+$/, "")}`,
        )
        .join("\n\n"),
    [items, sources],
  );
  const sourcesReady = items.every((item) => sources[item.id] !== undefined);

  // Load the source of the selected file.
  useEffect(() => {
    setCodeContent(null);
    setCodeError(null);
    if (!selectedItem) return;
    let cancelled = false;
    const path = selectedItem.path;

    readTextFile(path)
      .then((text) => {
        if (!cancelled) setCodeContent(text);
      })
      .catch((err) => {
        if (!cancelled) setCodeError(String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [selectedItem?.path]);

  if (items.length === 0) {
    return <EmptyState message={t("database.basket.empty")} />;
  }

  return (
    <Box style={{ height: "100%", display: "flex", minHeight: 0 }}>
      {/* Ordered list */}
      <Box
        style={{
          width: 185,
          minWidth: 155,
          borderRight: "1px solid var(--mantine-color-default-border)",
          display: "flex",
          flexDirection: "column",
          minHeight: 0,
        }}
      >
        <Group justify="space-between" gap="xs" px="xs" py={4} wrap="nowrap">
          <Text size="xs" fw={700} c="dimmed">
            {t("database.basket.order")}
          </Text>
          <Tooltip label={t("database.basket.sets.open")}>
            <ActionIcon
              size="sm"
              variant="subtle"
              color="gray"
              aria-label={t("database.basket.sets.open")}
              onClick={() => setSetsOpen(true)}
            >
              <FontAwesomeIcon icon={faBookmark} style={{ height: 12 }} />
            </ActionIcon>
          </Tooltip>
        </Group>
        <ScrollArea style={{ flex: 1 }}>
          <Stack gap={2} p={4}>
            {items.map((item, index) => {
              const isSelected = selectedItem?.id === item.id;
              return (
                <Box
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedId(item.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedId(item.id);
                    }
                  }}
                  p={4}
                  style={{
                    cursor: "pointer",
                    borderRadius: 4,
                    backgroundColor: isSelected
                      ? "var(--mantine-color-default-hover)"
                      : undefined,
                    boxShadow: isSelected
                      ? "inset 2px 0 0 var(--app-accent-color)"
                      : undefined,
                  }}
                >
                  <Group gap={4} wrap="nowrap">
                    <Text size="xs" c="dimmed" w={14} ta="right">
                      {index + 1}
                    </Text>
                    <Text
                      size="xs"
                      truncate
                      style={{ flex: 1 }}
                      title={item.path}
                    >
                      {item.title || item.path.split(/[/\\]/).pop() || item.id}
                    </Text>
                    <Tooltip label={t("database.basket.moveUp")}>
                      <ActionIcon
                        size={18}
                        variant="subtle"
                        color="gray"
                        disabled={index === 0}
                        aria-label={t("database.basket.moveUp")}
                        onClick={(event) => {
                          event.stopPropagation();
                          moveItem(item.id, -1);
                        }}
                      >
                        <FontAwesomeIcon
                          icon={faArrowUp}
                          style={{ height: 10 }}
                        />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label={t("database.basket.moveDown")}>
                      <ActionIcon
                        size={18}
                        variant="subtle"
                        color="gray"
                        disabled={index === items.length - 1}
                        aria-label={t("database.basket.moveDown")}
                        onClick={(event) => {
                          event.stopPropagation();
                          moveItem(item.id, 1);
                        }}
                      >
                        <FontAwesomeIcon
                          icon={faArrowDown}
                          style={{ height: 10 }}
                        />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label={t("database.basket.remove")}>
                      <ActionIcon
                        size={18}
                        variant="subtle"
                        color="gray"
                        aria-label={t("database.basket.remove")}
                        onClick={(event) => {
                          event.stopPropagation();
                          removeItem(item.id);
                        }}
                      >
                        <FontAwesomeIcon
                          icon={faTimes}
                          style={{ height: 10 }}
                        />
                      </ActionIcon>
                    </Tooltip>
                  </Group>
                </Box>
              );
            })}
          </Stack>
        </ScrollArea>
      </Box>

      {/* Preview of the selected file */}
      <Box
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <Group
          justify="space-between"
          gap="xs"
          p={4}
          style={{
            borderBottom: "1px solid var(--mantine-color-default-border)",
          }}
        >
          <SegmentedControl
            size="xs"
            value={mode}
            onChange={(value) => setMode(value as "code" | "pdf")}
            data={[
              { value: "code", label: t("database.basket.code") },
              { value: "pdf", label: t("database.basket.pdf") },
              { value: "merged", label: t("database.basket.merged") },
            ]}
          />
        </Group>

        {missingFiles.length > 0 && (
          <Group gap={4} px="xs" py={2} wrap="nowrap">
            <FontAwesomeIcon
              icon={faTriangleExclamation}
              style={{ height: 10, color: "var(--mantine-color-yellow-5)" }}
            />
            <Text
              size="xs"
              c="yellow.5"
              truncate
              title={missingFiles.join(", ")}
            >
              {t("database.basket.missingFiles", {
                list: missingFiles.map(packageLabel).join(", "),
              })}
            </Text>
          </Group>
        )}

        <Box style={{ flex: 1, position: "relative", minHeight: 0 }}>
          {mode === "merged" ? (
            sourcesReady ? (
              <Suspense
                fallback={<LoadingState message={t("common.loading")} />}
              >
                <CodeEditor
                  value={mergedContent}
                  language="my-latex"
                  beforeMount={configureLatexMonaco}
                  theme={editorTheme}
                  options={{
                    readOnly: true,
                    minimap: { enabled: false },
                    lineNumbers: "on",
                    scrollBeyondLastLine: false,
                    wordWrap: "on",
                    fontSize: 11,
                  }}
                />
              </Suspense>
            ) : (
              <LoadingState message={t("common.loading")} />
            )
          ) : selectedItem && mode === "code" ? (
            codeError ? (
              <EmptyState message={codeError} />
            ) : codeContent === null ? (
              <LoadingState message={t("common.loading")} />
            ) : (
              <Suspense
                fallback={<LoadingState message={t("common.loading")} />}
              >
                <CodeEditor
                  value={codeContent}
                  language="my-latex"
                  beforeMount={configureLatexMonaco}
                  theme={editorTheme}
                  options={{
                    readOnly: true,
                    minimap: { enabled: false },
                    lineNumbers: "on",
                    scrollBeyondLastLine: false,
                    wordWrap: "on",
                    fontSize: 11,
                  }}
                />
              </Suspense>
            )
          ) : selectedItem && mode === "pdf" ? (
            <PdfPreview item={selectedItem} />
          ) : null}
        </Box>
      </Box>

      <BasketSetsModal
        opened={setsOpen}
        onClose={() => setSetsOpen(false)}
      />
    </Box>
  );
};
