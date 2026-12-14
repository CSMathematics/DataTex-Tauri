import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { readTextFile, stat } from "@tauri-apps/plugin-fs";
import { save } from "@tauri-apps/plugin-dialog";
import { useInsertBasketStore } from "../../stores/insertBasketStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { templates } from "../../services/templateService";
import { documentBody } from "../../services/latexBodies";
import { currentDefaultEngine } from "../../data/preambles";

interface NewDocumentFromBasketModalProps {
  opened: boolean;
  onClose: () => void;
  onCreated: (path: string) => void;
}

const directoryOf = (path: string) => path.replace(/[/\\][^/\\]*$/, "");

const separatorOf = (path: string) => (path.includes("\\") ? "\\" : "/");

const pathParts = (path: string) =>
  path.replace(/\\/g, "/").split("/").filter(Boolean);

/** Path of `target` seen from the folder `fromDir`, with `/` separators. */
const relativePath = (fromDir: string, target: string): string => {
  const from = pathParts(fromDir);
  const to = pathParts(target);
  let shared = 0;
  while (
    shared < from.length &&
    shared < to.length &&
    from[shared] === to[shared]
  ) {
    shared += 1;
  }
  const up = from.slice(shared).map(() => "..");
  return [...up, ...to.slice(shared)].join("/");
};

/** Everything before \begin{document} is the preamble of the template. */
const templatePreamble = (templateId: string): string => {
  const template = templates.find((entry) => entry.id === templateId);
  if (!template) return "";
  return template.content.split("\\begin{document}")[0].trim();
};

export const NewDocumentFromBasketModal = ({
  opened,
  onClose,
  onCreated,
}: NewDocumentFromBasketModalProps) => {
  const { t } = useTranslation();
  const items = useInsertBasketStore((state) => state.items);
  const clear = useInsertBasketStore((state) => state.clear);
  const createResource = useDatabaseStore((state) => state.createResource);
  const loadedCollections = useDatabaseStore(
    (state) => state.loadedCollections,
  );

  const [fileName, setFileName] = useState("new-document.tex");
  const [mode, setMode] = useState<"inline" | "input">("inline");
  const [preambleId, setPreambleId] = useState("auto");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) return;
    setError(null);
    setBusy(false);
  }, [opened]);

  const preambleOptions = useMemo(
    () => [
      { value: "auto", label: t("database.basket.newDoc.preambleAuto") },
      ...templates.map((template) => ({
        value: template.id,
        label: template.name,
      })),
    ],
    [t],
  );

  const targetDirectory = items[0] ? directoryOf(items[0].path) : "";
  const collection = items[0]?.collection || loadedCollections[0] || "";

  const buildContent = async (targetPath: string): Promise<string> => {
    const preamble =
      preambleId === "auto"
        ? await invoke<string>("fragment_preamble_cmd", {
            engine: currentDefaultEngine(),
          })
        : templatePreamble(preambleId);
    const targetDir = directoryOf(targetPath);

    const parts: string[] = [];
    for (const item of items) {
      if (mode === "input") {
        // Quotes keep paths with spaces valid; a relative path works when the
        // new document lives in another folder.
        const relative = relativePath(targetDir, item.path).replace(
          /\.tex$/i,
          "",
        );
        parts.push(`\\input{"${relative}"}`);
        continue;
      }
      const source = await readTextFile(item.path);
      parts.push(
        `% Inserted from: ${item.title || item.path}\n${documentBody(source)}`,
      );
    }

    return `${preamble.trim()}\n\n\\begin{document}\n\n${parts.join(
      "\n\n",
    )}\n\n\\end{document}\n`;
  };

  const handleCreate = async () => {
    if (items.length === 0) return;
    setError(null);

    const name = fileName.trim().endsWith(".tex")
      ? fileName.trim()
      : `${fileName.trim() || "new-document"}.tex`;
    const defaultPath = targetDirectory
      ? `${targetDirectory}${separatorOf(targetDirectory)}${name}`
      : name;

    const selectedPath = await save({
      defaultPath,
      filters: [{ name: "TeX Document", extensions: ["tex"] }],
    });
    if (!selectedPath) return;

    setBusy(true);
    try {
      const content = await buildContent(selectedPath);
      await createResource(selectedPath, collection, content);
      // The store reports database errors in its own state, so confirm that
      // the file exists before we open it.
      await stat(selectedPath);
      clear();
      onCreated(selectedPath);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t("database.basket.newDoc.title")}
      centered
      size="md"
    >
      <Stack gap="sm">
        <Text size="xs" c="dimmed">
          {t("database.basket.newDoc.note", { count: items.length })}
        </Text>

        <TextInput
          label={t("database.basket.newDoc.name")}
          value={fileName}
          onChange={(event) => setFileName(event.currentTarget.value)}
          placeholder="new-document.tex"
        />

        <Select
          label={t("database.basket.newDoc.mode")}
          data={[
            {
              value: "inline",
              label: t("database.basket.newDoc.modeInline"),
            },
            { value: "input", label: t("database.basket.newDoc.modeInput") },
          ]}
          value={mode}
          onChange={(value) =>
            setMode(value === "input" ? "input" : "inline")
          }
          allowDeselect={false}
        />

        <Select
          label={t("database.basket.newDoc.preamble")}
          data={preambleOptions}
          value={preambleId}
          onChange={(value) => setPreambleId(value || "auto")}
          allowDeselect={false}
        />

        {error && (
          <Alert color="red" title={t("database.basket.newDoc.failed")}>
            <Text size="xs" style={{ userSelect: "text" }}>
              {error}
            </Text>
          </Alert>
        )}

        <Group justify="flex-end" gap="xs">
          <Button variant="subtle" color="gray" onClick={onClose}>
            {t("database.basket.newDoc.cancel")}
          </Button>
          <Button
            onClick={handleCreate}
            loading={busy}
            disabled={items.length === 0 || !collection}
          >
            {t("database.basket.newDoc.create")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};
