import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowLeft,
  faFileCode,
  faPlus,
  faTriangleExclamation,
} from "@fortawesome/free-solid-svg-icons";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";

import type { Resource } from "../../stores/databaseStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { PreambleDetails } from "./PreambleDetails";
import { PreambleEditor } from "./PreambleEditor";
import { PreambleList } from "./PreambleList";
import {
  AUTO_PREAMBLE_ID,
  usePreambleLibrary,
} from "./usePreambleLibrary";

export interface PreambleLibraryWorkspaceProps {
  activeFilePath?: string | null;
  initialPreambleId?: string | null;
  /** Bumped by callers so a new request re-selects even for the same id. */
  requestKey?: number;
  onBackToEditor: () => void;
  onOpenResource?: (resource: Resource) => void;
}

export const PreambleLibraryWorkspace = ({
  activeFilePath,
  initialPreambleId,
  requestKey = 0,
  onBackToEditor,
  onOpenResource,
}: PreambleLibraryWorkspaceProps) => {
  const { t } = useTranslation();
  const collections = useDatabaseStore((state) => state.collections);

  const library = usePreambleLibrary({ activeFilePath });
  const {
    entries,
    autoEntry,
    builtinEntries,
    userEntries,
    missingReferences,
    selectedId,
    selectedEntry,
    content,
    dirty,
    readOnly,
    loadingContent,
    issue,
    autoContent,
    autoLoading,
    autoError,
    defaultPreambleId,
    defaultEngine,
    busy,
    error,
    notice,
    syncWarning,
    testPdf,
    activeFileResource,
    selectEntry,
    setContent,
    save: savePreamble,
    setAsDefault,
    testCompile,
    readEntryContent,
    createPreamble,
    duplicateEntry,
    renameSelected,
    removeSelected,
    assignToFile,
  } = library;

  const collectionNames = useMemo(
    () =>
      collections.map((collection) => ({
        value: collection.name,
        label: collection.name,
      })),
    [collections],
  );
  const defaultCollection = collections[0]?.name ?? null;

  const displayContent = selectedEntry?.kind === "auto" ? autoContent : content;
  const displayLoading =
    selectedEntry?.kind === "auto" ? autoLoading : loadingContent;

  // --- Selection (with an unsaved-changes guard) -------------------------

  const [pendingSelection, setPendingSelection] = useState<string | null>(null);

  const handleSelect = useCallback(
    (id: string) => {
      if (id === selectedId) return;
      if (dirty) {
        setPendingSelection(id);
        return;
      }
      selectEntry(id);
    },
    [dirty, selectedId, selectEntry],
  );

  const handleSelectRef = useRef(handleSelect);
  handleSelectRef.current = handleSelect;

  const appliedRequest = useRef<number | null>(null);
  useEffect(() => {
    if (appliedRequest.current === requestKey) return;
    if (initialPreambleId) {
      if (entries.some((entry) => entry.id === initialPreambleId)) {
        appliedRequest.current = requestKey;
        handleSelectRef.current(initialPreambleId);
      }
      return;
    }
    const fallback = entries.some((entry) => entry.id === defaultPreambleId)
      ? defaultPreambleId
      : AUTO_PREAMBLE_ID;
    appliedRequest.current = requestKey;
    handleSelectRef.current(fallback);
  }, [requestKey, initialPreambleId, entries, defaultPreambleId]);

  const discardAndSelect = useCallback(() => {
    if (pendingSelection) selectEntry(pendingSelection);
    setPendingSelection(null);
  }, [pendingSelection, selectEntry]);

  const saveAndSelect = useCallback(async () => {
    const ok = await savePreamble();
    if (ok && pendingSelection) selectEntry(pendingSelection);
    if (ok) setPendingSelection(null);
  }, [pendingSelection, savePreamble, selectEntry]);

  // --- Keyboard shortcut -------------------------------------------------

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      event.stopPropagation();
      if (!readOnly && dirty) void savePreamble();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [readOnly, dirty, savePreamble]);

  // --- Create / duplicate -------------------------------------------------

  const [createOpen, setCreateOpen] = useState(false);
  const [createSourceId, setCreateSourceId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newCollection, setNewCollection] = useState<string | null>(
    defaultCollection,
  );
  const [startFrom, setStartFrom] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const startOptions = useMemo(
    () => [
      {
        value: AUTO_PREAMBLE_ID,
        label: t("preambles.autoLabel", { defaultValue: "Auto (fragment)" }),
      },
      ...builtinEntries.map((entry) => ({
        value: entry.id,
        label: entry.label,
      })),
      ...userEntries.map((entry) => ({
        value: entry.id,
        label: entry.label,
      })),
    ],
    [builtinEntries, userEntries, t],
  );

  const openCreate = useCallback(
    (sourceId: string | null) => {
      const source = sourceId
        ? entries.find((entry) => entry.id === sourceId) ?? null
        : null;
      setCreateSourceId(sourceId);
      setNewName(source ? `${source.label} copy` : "");
      setStartFrom(sourceId);
      setNewCollection(source?.collection ?? defaultCollection);
      setModalError(null);
      setCreateOpen(true);
    },
    [entries, defaultCollection],
  );

  const closeCreate = useCallback(() => {
    setCreateOpen(false);
    setModalError(null);
  }, []);

  const handleCreate = useCallback(async () => {
    const name = newName.trim();
    if (!name) {
      setModalError(
        t("preambles.nameRequired", {
          defaultValue: "Give the preamble a file name.",
        }),
      );
      return;
    }
    if (!newCollection) {
      setModalError(
        t("preambles.collectionRequired", {
          defaultValue: "Choose a collection for the new preamble.",
        }),
      );
      return;
    }
    const fileName = name.toLowerCase().endsWith(".tex")
      ? name
      : `${name}.tex`;
    let targetPath: string | null = null;
    try {
      targetPath = await saveDialog({
        defaultPath: fileName,
        filters: [{ name: "TeX preamble", extensions: ["tex"] }],
      });
    } catch (err) {
      setModalError(err instanceof Error ? err.message : String(err));
      return;
    }
    if (!targetPath) return;
    setModalError(null);
    const initialContent = startFrom
      ? await readEntryContent(startFrom)
      : "";
    const created = createSourceId
      ? await duplicateEntry(createSourceId, targetPath, newCollection)
      : await createPreamble(targetPath, newCollection, initialContent);
    if (created) closeCreate();
  }, [
    newName,
    newCollection,
    startFrom,
    createSourceId,
    readEntryContent,
    duplicateEntry,
    createPreamble,
    closeCreate,
    t,
  ]);

  // --- Rename / delete ----------------------------------------------------

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);

  const openRename = useCallback(() => {
    if (!selectedEntry || selectedEntry.kind !== "user") return;
    setRenameValue(selectedEntry.label);
    setRenameOpen(true);
  }, [selectedEntry]);

  const handleRename = useCallback(async () => {
    const ok = await renameSelected(renameValue);
    if (ok) setRenameOpen(false);
  }, [renameSelected, renameValue]);

  const handleDelete = useCallback(async () => {
    const ok = await removeSelected();
    if (ok) setDeleteOpen(false);
  }, [removeSelected]);

  // --- Misc actions -------------------------------------------------------

  const handleCopy = useCallback(() => {
    if (displayContent) void navigator.clipboard.writeText(displayContent);
  }, [displayContent]);

  const handleOpenTestPdf = useCallback(() => {
    if (testPdf) void openPath(testPdf);
  }, [testPdf]);

  const handleOpenResource = useCallback(
    (resource: Resource) => {
      onOpenResource?.(resource);
    },
    [onOpenResource],
  );

  const hasStatus =
    Boolean(error || notice || syncWarning || autoError) ||
    Boolean(issue) ||
    missingReferences.length > 0;

  return (
    <Box
      h="100%"
      style={{
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        background: "var(--app-bg)",
      }}
    >
      <Group
        h={56}
        px="md"
        justify="space-between"
        wrap="nowrap"
        style={{
          flexShrink: 0,
          borderBottom: "1px solid var(--app-border-color)",
          background: "var(--app-header-bg)",
        }}
      >
        <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
          <ThemeIcon size={32} radius="md" variant="light" color="blue">
            <FontAwesomeIcon icon={faFileCode} />
          </ThemeIcon>
          <Box style={{ minWidth: 0 }}>
            <Text fw={600} fz="h4" truncate>
              {t("preambles.title", { defaultValue: "Preambles" })}
            </Text>
            <Text size="xs" c="dimmed" truncate>
              {t("preambles.workspaceSubtitle", {
                defaultValue:
                  "{{engine}} · {{count}} preambles · edits are saved to the .tex file",
                engine: defaultEngine,
                count: entries.length,
              })}
            </Text>
          </Box>
        </Group>
        <Group gap="xs" wrap="nowrap">
          <Button
            size="xs"
            leftSection={<FontAwesomeIcon icon={faPlus} />}
            onClick={() => openCreate(null)}
            loading={busy}
          >
            {t("preambles.new", { defaultValue: "New preamble" })}
          </Button>
          <Button
            size="xs"
            variant="light"
            color="gray"
            leftSection={<FontAwesomeIcon icon={faArrowLeft} />}
            onClick={onBackToEditor}
          >
            {t("preambles.backToEditor", { defaultValue: "Back to editor" })}
          </Button>
        </Group>
      </Group>

      <Box style={{ flex: 1, minHeight: 0, display: "flex" }}>
        <PreambleList
          autoEntry={autoEntry}
          builtinEntries={builtinEntries}
          userEntries={userEntries}
          selectedId={selectedId}
          onSelect={handleSelect}
        />
        <PreambleEditor
          entry={selectedEntry}
          content={displayContent}
          readOnly={readOnly}
          loading={displayLoading}
          dirty={dirty}
          busy={busy}
          onChange={setContent}
          onSave={() => void savePreamble()}
          onTestCompile={() => void testCompile()}
          onDuplicate={() => openCreate(selectedEntry?.id ?? null)}
          onCopy={handleCopy}
        />
        <PreambleDetails
          entry={selectedEntry}
          defaultPreambleId={defaultPreambleId}
          defaultEngine={defaultEngine}
          busy={busy}
          activeFileResource={activeFileResource}
          testPdf={testPdf}
          onSetDefault={() => setAsDefault()}
          onDuplicate={() => openCreate(selectedEntry?.id ?? null)}
          onRename={openRename}
          onDelete={() => setDeleteOpen(true)}
          onAssign={() => {
            if (selectedEntry) void assignToFile(selectedEntry.id);
          }}
          onOpenResource={handleOpenResource}
          onOpenTestPdf={handleOpenTestPdf}
        />
      </Box>

      {hasStatus && (
        <Stack
          gap={4}
          px="md"
          py={6}
          style={{
            flexShrink: 0,
            borderTop: "1px solid var(--app-border-color)",
            background: "var(--app-header-bg)",
          }}
        >
          {error && (
            <Text size="xs" c="red">
              {error}
            </Text>
          )}
          {syncWarning && (
            <Text size="xs" c="yellow.7">
              {syncWarning}
            </Text>
          )}
          {autoError && (
            <Text size="xs" c="red">
              {t("preambles.autoError", {
                defaultValue: "Could not generate the Auto preamble: {{error}}",
                error: autoError,
              })}
            </Text>
          )}
          {issue && (
            <Text size="xs" c={issue.severity === "error" ? "red" : "orange.7"}>
              {issue.message}
            </Text>
          )}
          {missingReferences.length > 0 && (
            <Group gap={4} wrap="nowrap" align="flex-start">
              <Box c="yellow.7" mt={2} style={{ display: "flex" }}>
                <FontAwesomeIcon icon={faTriangleExclamation} size="xs" />
              </Box>
              <Text size="xs" c="yellow.7">
                {t("preambles.missingReferences", {
                  defaultValue:
                    "Some files reference preambles that no longer exist: {{list}}",
                  list: missingReferences
                    .map((reference) => `${reference.id} (${reference.count})`)
                    .join(", "),
                })}
              </Text>
            </Group>
          )}
          {notice && !error && !syncWarning && (
            <Text size="xs" c="green.7">
              {notice}
            </Text>
          )}
        </Stack>
      )}

      <Modal
        opened={createOpen}
        onClose={closeCreate}
        title={
          createSourceId
            ? t("preambles.duplicateTitle", {
                defaultValue: "Duplicate preamble",
              })
            : t("preambles.createTitle", { defaultValue: "New preamble" })
        }
        centered
      >
        <Stack gap="sm">
          <TextInput
            label={t("preambles.fileName", { defaultValue: "File name" })}
            placeholder="my-preamble"
            value={newName}
            onChange={(event) => setNewName(event.currentTarget.value)}
            data-autofocus
          />
          <Select
            label={t("preambles.collection", { defaultValue: "Collection" })}
            data={collectionNames}
            value={newCollection}
            onChange={setNewCollection}
            placeholder={t("preambles.collectionPlaceholder", {
              defaultValue: "Choose a collection",
            })}
            allowDeselect={false}
          />
          <Select
            label={t("preambles.startFrom", { defaultValue: "Start from" })}
            data={startOptions}
            value={startFrom}
            onChange={setStartFrom}
            placeholder={t("preambles.blankTemplate", {
              defaultValue: "Blank template",
            })}
            clearable
          />
          <Text size="xs" c="dimmed">
            {t("preambles.createHint", {
              defaultValue:
                "You will pick where the .tex file is stored. Engine lines are added automatically for built-in copies.",
            })}
          </Text>
          {(modalError || error) && (
            <Text size="xs" c="red">
              {modalError || error}
            </Text>
          )}
          <Group justify="flex-end" gap="xs">
            <Button variant="default" size="xs" onClick={closeCreate}>
              {t("common.cancel", { defaultValue: "Cancel" })}
            </Button>
            <Button
              size="xs"
              onClick={() => void handleCreate()}
              loading={busy}
              disabled={!newName.trim() || !newCollection}
            >
              {t("preambles.create", { defaultValue: "Create" })}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={pendingSelection !== null}
        onClose={() => setPendingSelection(null)}
        title={t("preambles.unsavedChanges", {
          defaultValue: "Unsaved changes",
        })}
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            {t("preambles.unsavedWarning", {
              defaultValue:
                "The selected preamble has changes that have not been saved to the .tex file.",
            })}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button
              variant="default"
              size="xs"
              onClick={() => setPendingSelection(null)}
            >
              {t("common.cancel", { defaultValue: "Cancel" })}
            </Button>
            <Button
              variant="light"
              color="red"
              size="xs"
              onClick={discardAndSelect}
            >
              {t("preambles.discardChanges", {
                defaultValue: "Discard changes",
              })}
            </Button>
            <Button
              size="xs"
              onClick={() => void saveAndSelect()}
              loading={busy}
            >
              {t("preambles.saveAndSwitch", {
                defaultValue: "Save and switch",
              })}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={renameOpen}
        onClose={() => setRenameOpen(false)}
        title={t("preambles.renameTitle", {
          defaultValue: "Rename preamble",
        })}
        centered
      >
        <Stack gap="sm">
          <TextInput
            label={t("preambles.name", { defaultValue: "Name" })}
            value={renameValue}
            onChange={(event) => setRenameValue(event.currentTarget.value)}
            data-autofocus
          />
          <Group justify="flex-end" gap="xs">
            <Button
              variant="default"
              size="xs"
              onClick={() => setRenameOpen(false)}
            >
              {t("common.cancel", { defaultValue: "Cancel" })}
            </Button>
            <Button
              size="xs"
              onClick={() => void handleRename()}
              loading={busy}
              disabled={!renameValue.trim()}
            >
              {t("common.save", { defaultValue: "Save" })}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={t("preambles.deleteTitle", {
          defaultValue: "Remove preamble",
        })}
        centered
      >
        <Stack gap="md">
          <Alert color="red" variant="light">
            {t("preambles.deleteWarning", {
              defaultValue:
                "The preamble is removed from the library. The .tex file stays on disk, and any file still using it falls back to its stored copy.",
            })}
          </Alert>
          <Text size="sm">
            {t("preambles.deleteConfirm", {
              defaultValue: "Remove “{{name}}” from the library?",
              name: selectedEntry?.label ?? "",
            })}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button
              variant="default"
              size="xs"
              onClick={() => setDeleteOpen(false)}
            >
              {t("common.cancel", { defaultValue: "Cancel" })}
            </Button>
            <Button
              color="red"
              size="xs"
              onClick={() => void handleDelete()}
              loading={busy}
            >
              {t("preambles.remove", { defaultValue: "Remove" })}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Box>
  );
};
