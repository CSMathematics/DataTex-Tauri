import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Divider,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { save } from "@tauri-apps/plugin-dialog";
import { useDatabaseStore } from "../../../stores/databaseStore";
import { useSettingsStore } from "../../../stores/settingsStore";
import {
  BUILTIN_PREAMBLES,
  currentDefaultEngine,
  getPreambleContent,
} from "../../../data/preambles";

interface PreambleManagerProps {
  opened: boolean;
  onClose: () => void;
}

/** A preamble must stop before the document body. */
const preambleProblem = (content: string): string | null => {
  if (/\\begin\s*\{document\}/.test(content)) {
    return "Remove \\begin{document} and the document body. A preamble stops before it.";
  }
  if (/\\end\s*\{document\}/.test(content)) {
    return "Remove \\end{document}. A preamble has no document body.";
  }
  const classes = content.match(/\\documentclass/g)?.length ?? 0;
  if (classes === 0) return "Add one \\documentclass line.";
  if (classes > 1) return "Keep exactly one \\documentclass line.";
  return null;
};

export const PreambleManager: React.FC<PreambleManagerProps> = ({
  opened,
  onClose,
}) => {
  const allLoadedResources = useDatabaseStore(
    (state) => state.allLoadedResources,
  );
  const currentResources = useDatabaseStore((state) => state.resources);
  const loadedCollections = useDatabaseStore(
    (state) => state.loadedCollections,
  );
  const createResource = useDatabaseStore((state) => state.createResource);
  const updateResourceKind = useDatabaseStore(
    (state) => state.updateResourceKind,
  );
  const defaultPreamble = useSettingsStore(
    (state) => state.settings.compilation.defaultFilePreamble || "auto",
  );
  const updateCompilationSetting = useSettingsStore(
    (state) => state.updateCompilationSetting,
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createName, setCreateName] = useState("");
  const [templateId, setTemplateId] = useState(BUILTIN_PREAMBLES[0].id);
  const [collection, setCollection] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const preambles = useMemo(
    () =>
      Array.from(
        new Map(
          [...allLoadedResources, ...currentResources].map((resource) => [
            resource.id,
            resource,
          ]),
        ).values(),
      ).filter((resource) => resource.kind === "preamble"),
    [allLoadedResources, currentResources],
  );

  const selected = preambles.find((resource) => resource.id === selectedId);
  const problem = content.trim() ? preambleProblem(content) : null;
  const dirty = content !== savedContent;

  useEffect(() => {
    if (!opened) return;
    setError(null);
    setNotice(null);
    setCollection((current) => current ?? loadedCollections[0] ?? null);
  }, [opened, loadedCollections]);

  useEffect(() => {
    if (!opened || !selectedId) return;
    const resource = preambles.find((entry) => entry.id === selectedId);
    if (!resource) return;

    let cancelled = false;
    setBusy(true);
    setError(null);
    void readTextFile(resource.path)
      .then((text) => {
        if (cancelled) return;
        setContent(text);
        setSavedContent(text);
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, selectedId]);

  const handleSave = async () => {
    if (!selected) return;
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await writeTextFile(selected.path, content);
      setSavedContent(content);
      setNotice("Preamble saved.");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    const name = createName.trim().replace(/\.tex$/i, "");
    if (!name) {
      setError("Enter a name for the new preamble.");
      return;
    }
    if (!collection) {
      setError("Load a collection first, then create the preamble.");
      return;
    }

    const target = await save({
      defaultPath: `${name}.tex`,
      filters: [{ name: "TeX preamble", extensions: ["tex"] }],
    });
    if (!target) return;

    const template = getPreambleContent(templateId, currentDefaultEngine()) ?? "";
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await createResource(target, collection, template);
      const created = useDatabaseStore
        .getState()
        .allLoadedResources.find((resource) => resource.path === target);
      if (created) {
        await updateResourceKind(created.id, "preamble");
        setSelectedId(created.id);
        setContent(template);
        setSavedContent(template);
      }
      setCreating(false);
      setCreateName("");
      setNotice("Preamble created.");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetDefault = () => {
    if (!selected) return;
    updateCompilationSetting("defaultFilePreamble", selected.id);
    setNotice("Default preamble for files updated.");
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Preambles"
      size="xl"
      centered
    >
      <Stack gap="sm">
        <Text size="xs" c="dimmed">
          A preamble is reusable LaTeX code that stops before
          <Text span ff="monospace">
            {" \\begin{document}"}
          </Text>
          . Files without their own preamble can use the default one.
        </Text>

        {error && (
          <Alert color="red" title="Cannot use this preamble">
            <Text size="xs" style={{ userSelect: "text" }}>
              {error}
            </Text>
          </Alert>
        )}
        {notice && !error && (
          <Alert color="green" title="Done">
            <Text size="xs">{notice}</Text>
          </Alert>
        )}

        <Group align="end" gap="xs">
          <Select
            style={{ flex: 1 }}
            label="Saved preambles"
            placeholder={
              preambles.length === 0
                ? "No saved preambles loaded"
                : "Select a preamble to edit"
            }
            data={preambles.map((resource) => ({
              value: resource.id,
              label: `${resource.title || resource.path.split(/[\\/]/).pop()}${resource.id === defaultPreamble ? " (default)" : ""}`,
            }))}
            value={selectedId}
            onChange={setSelectedId}
            searchable
            clearable
            disabled={preambles.length === 0}
          />
          <Button
            variant="light"
            onClick={() => setCreating((value) => !value)}
          >
            {creating ? "Close new" : "New"}
          </Button>
        </Group>

        {selected && (
          <Stack gap="xs">
            <Group justify="space-between">
              <Group gap="xs">
                <Text size="sm" fw={500}>
                  {selected.title || selected.path}
                </Text>
                {selected.id === defaultPreamble && (
                  <Badge size="xs" color="green">
                    Default
                  </Badge>
                )}
              </Group>
              <Text size="xs" c="dimmed">
                {selected.path}
              </Text>
            </Group>

            <Textarea
              value={content}
              onChange={(event) => setContent(event.currentTarget.value)}
              rows={12}
              disabled={busy}
              styles={{
                input: { fontFamily: "monospace", fontSize: 12 },
              }}
            />

            {problem && (
              <Alert color="orange" title="Fix the preamble before saving">
                <Text size="xs">{problem}</Text>
              </Alert>
            )}

            <Group justify="flex-end">
              <Button
                variant="default"
                onClick={handleSetDefault}
                disabled={selected.id === defaultPreamble}
              >
                Set as default
              </Button>
              <Button
                onClick={handleSave}
                loading={busy}
                disabled={!dirty || Boolean(problem)}
              >
                Save
              </Button>
            </Group>
          </Stack>
        )}

        {creating && (
          <>
            <Divider label="New preamble" labelPosition="left" />
            <Group align="end" grow>
              <TextInput
                label="Name"
                placeholder="my-preamble"
                value={createName}
                onChange={(event) => setCreateName(event.currentTarget.value)}
              />
              <Select
                label="Start from"
                data={BUILTIN_PREAMBLES.map((preamble) => ({
                  value: preamble.id,
                  label: preamble.label,
                }))}
                value={templateId}
                onChange={(value) => value && setTemplateId(value)}
                allowDeselect={false}
              />
              <Select
                label="Collection"
                placeholder={
                  loadedCollections.length === 0
                    ? "Load a collection first"
                    : "Select collection"
                }
                data={loadedCollections.map((name) => ({
                  value: name,
                  label: name,
                }))}
                value={collection}
                onChange={setCollection}
                allowDeselect={false}
              />
            </Group>
            <Group justify="flex-end">
              <Button onClick={handleCreate} loading={busy}>
                Create
              </Button>
            </Group>
          </>
        )}

        <Divider label="Built-in templates" labelPosition="left" />
        <Group align="end" grow>
          <Select
            label="Template"
            data={BUILTIN_PREAMBLES.map((preamble) => ({
              value: preamble.id,
              label: preamble.label,
            }))}
            value={templateId}
            onChange={(value) => value && setTemplateId(value)}
            allowDeselect={false}
          />
          <Button
            variant="default"
            onClick={() =>
              updateCompilationSetting("defaultFilePreamble", templateId)
            }
          >
            Set as default
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};
