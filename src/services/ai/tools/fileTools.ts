import { exists, mkdir } from "@tauri-apps/plugin-fs";
import { useDatabaseStore, type Resource } from "../../../stores/databaseStore";
import { useSettingsStore } from "../../../stores/settingsStore";
import { useTabsStore } from "../../../stores/useTabsStore";
import {
  executeAppCommand,
  hasAppCommand,
} from "../../appCommandRegistry";
import { useWizardPrefillStore, type WizardPrefillId } from "../../../stores/wizardPrefillStore";
import type { AITool } from "../toolTypes";
import { resolveResourceByIdOrPath } from "./contextTools";
import {
  canonicalizePath,
  failResult,
  isPathAllowedByCanonicalRoots,
  isPathInsideRoot,
  normalizeFsPath,
  okResult,
  readTextIfExists,
  refreshDatabaseState,
  requestApproval,
  safeInvoke,
  truncateText,
  writeTextEnsuringParent,
} from "../toolUtils";

const TYPED_METADATA_KINDS = new Set([
  "file",
  "document",
  "table",
  "figure",
  "command",
  "package",
  "preamble",
  "class",
]);

async function getCollection(name: string): Promise<{ name: string; path?: string } | null> {
  const collections = await safeInvoke<Array<{ name: string; path?: string }>>(
    "get_collections_cmd",
  );
  return collections.find((collection) => collection.name === name) ?? null;
}

async function syncOpenTabAfterWrite(
  path: string,
  content: string,
  clean = true,
): Promise<void> {
  if (hasAppCommand("ai:sync-written-file")) {
    await executeAppCommand("ai:sync-written-file", { path, content, clean }).catch(
      () => undefined,
    );
    return;
  }
  const tabs = useTabsStore.getState();
  if (tabs.hasTab(path)) {
    tabs.updateTabContent(path, content);
    tabs.markDirty(path, !clean);
  }
}

async function openResourceViaApp(args: Record<string, unknown>): Promise<void> {
  if (hasAppCommand("ai:open-resource")) {
    await executeAppCommand("ai:open-resource", args);
    return;
  }
  const path =
    typeof args.path === "string"
      ? args.path
      : (await resolveResourceByIdOrPath({ resourceId: String(args.resourceId ?? "") }))
          ?.path;
  if (!path) throw new Error("Resource not found.");
  const content = await readTextIfExists(path);
  useTabsStore.getState().openTab({
    id: path,
    title: path.split(/[/\\]/).pop() || path,
    type: "editor",
    content: content.content,
    language: "latex",
  });
}

export const fileTools: AITool[] = [
  {
    name: "open_resource",
    description:
      "Open a database resource in the editor (loads the file, opens or focuses its tab, and selects it).",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        path: { type: "string" },
        name: { type: "string" },
        collection: { type: "string" },
      },
    },
    risk: "navigate",
    execute: async (args) => {
      const resource = await resolveResourceByIdOrPath(args ?? {});
      if (!resource && !args?.path) {
        return failResult("Resource not found. Use find_resource or list_resources first.");
      }
      const payload = resource
        ? { resourceId: resource.id, path: resource.path }
        : { path: args.path };
      await openResourceViaApp(payload);
      return okResult(`Opened ${resource?.path ?? args.path} in the editor.`, payload);
    },
  },
  {
    name: "open_view",
    description:
      "Navigate the application to a view: editor, database, bibliography-workspace, package-studio, tag-studio, settings, preambles, ai-assistant.",
    parameters: {
      type: "object",
      properties: {
        view: { type: "string" },
        builderId: { type: "string", description: "Optional Package Studio builder id" },
      },
      required: ["view"],
    },
    risk: "navigate",
    execute: async (args) => {
      const view = String(args?.view ?? "").trim();
      if (!view) return failResult("Missing view.");
      if (!hasAppCommand("ai:open-view")) {
        return failResult("View navigation is not available in this context.");
      }
      const result = await executeAppCommand("ai:open-view", {
        view,
        builderId: args?.builderId,
      });
      return okResult(`Navigated to ${view}.`, result);
    },
  },
  {
    name: "open_wizard",
    description:
      "Open a LaTeX wizard pre-filled with optional values. The wizard stays user-driven: the user reviews it and presses Insert to insert the generated code into the active editor.",
    parameters: {
      type: "object",
      properties: {
        wizard: {
          type: "string",
          enum: ["table", "tabularray", "math", "graphicx", "fancyhdr", "pstricks", "tikz"],
        },
        prefill: { type: "object", description: "Wizard-specific initial values" },
      },
      required: ["wizard"],
    },
    risk: "navigate",
    execute: async (args) => {
      const wizard = String(args?.wizard ?? "") as WizardPrefillId;
      const allowed: WizardPrefillId[] = [
        "table",
        "tabularray",
        "math",
        "graphicx",
        "fancyhdr",
        "pstricks",
        "tikz",
      ];
      if (!allowed.includes(wizard)) {
        return failResult(`Unknown wizard '${wizard}'.`);
      }
      const prefill =
        args?.prefill && typeof args.prefill === "object"
          ? (args.prefill as Record<string, unknown>)
          : {};
      if (hasAppCommand("ai:open-wizard")) {
        await executeAppCommand("ai:open-wizard", { wizard, prefill });
      } else {
        useWizardPrefillStore.getState().setPrefill(wizard, prefill);
        return failResult("Wizard navigation is not available in this context.");
      }
      return okResult(
        `Opened the ${wizard} wizard pre-filled. The user must review it and press Insert to add the code to the editor.`,
        { wizard, prefillApplied: Object.keys(prefill) },
      );
    },
  },
  {
    name: "open_package_studio",
    description:
      "Open the Package Studio workspace, optionally focused on a specific builder id.",
    parameters: {
      type: "object",
      properties: {
        builderId: { type: "string" },
      },
    },
    risk: "navigate",
    execute: async (args) => {
      if (!hasAppCommand("ai:open-view")) {
        return failResult("Package Studio navigation is not available in this context.");
      }
      await executeAppCommand("ai:open-view", {
        view: "package-studio",
        builderId: args?.builderId,
      });
      return okResult("Opened Package Studio.", { builderId: args?.builderId });
    },
  },
  {
    name: "select_resource",
    description: "Select a database resource in the database panel/inspector.",
    parameters: {
      type: "object",
      properties: { resourceId: { type: "string" } },
      required: ["resourceId"],
    },
    risk: "navigate",
    execute: async (args) => {
      const id = String(args?.resourceId ?? "");
      if (!id) return failResult("Missing resourceId.");
      if (hasAppCommand("ai:select-resource")) {
        await executeAppCommand("ai:select-resource", { resourceId: id });
      } else {
        useDatabaseStore.getState().selectResource(id);
      }
      return okResult("Resource selected.", { resourceId: id });
    },
  },
  {
    name: "show_inspector_tab",
    description: "Open the right-side resource inspector and switch to a tab: preview, metadata, bibliography, basket.",
    parameters: {
      type: "object",
      properties: {
        tab: { type: "string", enum: ["preview", "metadata", "bibliography", "basket"] },
      },
      required: ["tab"],
    },
    risk: "navigate",
    execute: async (args) => {
      const tab = String(args?.tab ?? "");
      if (!["preview", "metadata", "bibliography", "basket"].includes(tab)) {
        return failResult("Invalid inspector tab.");
      }
      if (!hasAppCommand("ai:show-inspector-tab")) {
        return failResult("Inspector navigation is not available in this context.");
      }
      await executeAppCommand("ai:show-inspector-tab", { tab });
      return okResult(`Opened inspector tab '${tab}'.`);
    },
  },
  {
    name: "propose_file_change",
    description:
      "Propose creating or editing a file on disk (full new content). The user reviews a diff and must approve before anything is written. Files must be inside a registered collection/project workspace or be existing database resources.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Absolute file path" },
        content: { type: "string", description: "Complete new file content" },
        summary: { type: "string", description: "Optional explanation for the user" },
      },
      required: ["path", "content"],
    },
    risk: "mutate",
    execute: async (args) => {
      const rawPath = String(args?.path ?? "").trim();
      const newContent = String(args?.content ?? "");
      if (!rawPath) return failResult("Missing path.");
      const lexicalPath = normalizeFsPath(rawPath);
      const resource = await resolveResourceByIdOrPath({ path: lexicalPath });
      const canonicalTarget = await canonicalizePath(lexicalPath);
      if (!resource && !(await isPathAllowedByCanonicalRoots(canonicalTarget))) {
        return failResult(
          `Path is outside the registered collections/project workspace: ${lexicalPath}`,
        );
      }
      const normalized = resource ? lexicalPath : canonicalTarget;

      let before = (await readTextIfExists(normalized)).content;
      const fileExists = await exists(normalized).catch(() => false);
      if (hasAppCommand("ai:get-active-document")) {
        const active = await executeAppCommand<{ path?: string; content?: string }>(
          "ai:get-active-document",
        ).catch(() => null);
        if (active?.path && normalizeFsPath(active.path) === normalized) {
          before = active.content ?? before;
        }
      }
      if (fileExists && before === newContent) {
        return okResult("No changes: the content already matches.", {
          path: normalized,
          unchanged: true,
        });
      }

      const approved = await requestApproval({
        tool: "propose_file_change",
        title: fileExists ? "Approve file edit" : "Approve new file",
        summary:
          String(args?.summary ?? "") ||
          `${fileExists ? "Edit" : "Create"} ${normalized}`,
        details: [
          { label: "Path", value: normalized },
          { label: "New file", value: fileExists ? "no" : "yes" },
          { label: "Lines", value: `${newContent.split(/\r?\n/).length}` },
        ],
        diff: {
          path: normalized,
          before,
          after: newContent,
          isNew: !fileExists,
        },
      });
      if (!approved) return failResult("User rejected the file change.", undefined, true);

      await writeTextEnsuringParent(normalized, newContent);
      await syncOpenTabAfterWrite(normalized, newContent, true);
      await safeInvoke("save_history_snapshot_cmd", {
        filePath: normalized,
        content: newContent,
        summary: String(args?.summary ?? "AI file change"),
        isManual: false,
      }).catch(() => undefined);
      return okResult(
        `${fileExists ? "Updated" : "Created"} ${normalized} after user approval.`,
        { path: normalized, created: !fileExists, chars: newContent.length },
      );
    },
  },
  {
    name: "insert_editor_snippet",
    description:
      "Insert a LaTeX snippet at the active editor cursor after user approval and mark the document dirty.",
    parameters: {
      type: "object",
      properties: {
        code: { type: "string" },
        summary: { type: "string" },
      },
      required: ["code"],
    },
    risk: "mutate",
    execute: async (args) => {
      const code = String(args?.code ?? "");
      if (!code) return failResult("Missing code.");
      if (!hasAppCommand("ai:insert-snippet")) {
        return failResult("Editor insertion is not available in this context.");
      }
      const approved = await requestApproval({
        tool: "insert_editor_snippet",
        title: "Approve snippet insertion",
        summary: String(args?.summary ?? "Insert generated LaTeX into the active editor."),
        details: [
          { label: "Characters", value: String(code.length) },
          { label: "Preview", value: truncateText(code, 4000) },
        ],
      });
      if (!approved) return failResult("User rejected the insertion.", undefined, true);
      await executeAppCommand("ai:insert-snippet", { code });
      return okResult("Inserted the snippet into the active editor.", {
        chars: code.length,
      });
    },
  },
  {
    name: "save_document",
    description: "Save an open editor document to disk after user approval.",
    parameters: {
      type: "object",
      properties: { tabId: { type: "string", description: "Optional. Defaults to active tab." } },
    },
    risk: "mutate",
    execute: async (args) => {
      if (!hasAppCommand("ai:save-document")) {
        return failResult("Saving is not available in this context.");
      }
      const tabId = typeof args?.tabId === "string" ? args.tabId : undefined;
      const tab = useTabsStore.getState().tabs.find((candidate) =>
        tabId ? candidate.id === tabId : candidate.id === useTabsStore.getState().activeTabId,
      );
      if (!tab || tab.type !== "editor") return failResult("No editor document to save.");
      const approved = await requestApproval({
        tool: "save_document",
        title: "Approve saving document",
        summary: `Save '${tab.title}' to disk.`,
        details: [
          { label: "Path", value: tab.id },
          { label: "Dirty", value: tab.isDirty ? "yes" : "no" },
        ],
      });
      if (!approved) return failResult("User rejected saving.", undefined, true);
      const saved = await executeAppCommand<boolean>("ai:save-document", {
        tabId: tab.id,
      });
      return saved
        ? okResult(`Saved ${tab.id}.`, { path: tab.id, saved: true })
        : failResult(`Could not save ${tab.id}.`);
    },
  },
  {
    name: "compile_resource",
    description:
      "Compile a database resource (by id) or the active editor document. Requires user approval because it writes PDF/build output.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        preambleOverride: { type: "string" },
      },
    },
    risk: "mutate",
    execute: async (args) => {
      const resourceId = typeof args?.resourceId === "string" ? args.resourceId : undefined;
      const resource = resourceId
        ? await resolveResourceByIdOrPath({ resourceId })
        : null;
      if (resourceId && !resource) return failResult("Resource not found.");
      const label = resource?.path ?? "the active document";
      const approved = await requestApproval({
        tool: "compile_resource",
        title: "Approve compilation",
        summary: `Compile ${label}.`,
        details: [{ label: "Target", value: label }],
      });
      if (!approved) return failResult("User rejected compilation.", undefined, true);
      if (resource) {
        const settings = useSettingsStore.getState().settings;
        const pdfPath = await safeInvoke<string>("compile_resource_cmd", {
          id: resource.id,
          preambleOverride:
            typeof args?.preambleOverride === "string"
              ? args.preambleOverride
              : null,
          defaultPreamble: settings.compilation.defaultFilePreamble || "auto",
          shellEscape: settings.texEngine.shellEscape,
        });
        return okResult(`Compiled ${resource.path}.`, { pdfPath });
      }
      if (!hasAppCommand("ai:compile-active-document")) {
        return failResult("Compilation of the active document is not available in this context.");
      }
      const result = await executeAppCommand<{
        ok?: boolean;
        error?: string;
        filePath?: string;
      }>("ai:compile-active-document", {});
      if (result && result.ok === false) {
        return failResult(
          `Compilation failed${result.error ? `: ${result.error}` : "."}`,
          result.error ?? "compilation-failed",
        );
      }
      return okResult("Compilation finished for the active document.", result ?? { started: true });
    },
  },
  {
    name: "open_solution",
    description:
      "Open a solution file for the active exercise/document in the split solution editor, optionally selecting a specific solution id.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path of the solution file" },
        id: { type: "string", description: "Optional solution id to select" },
      },
      required: ["path"],
    },
    risk: "navigate",
    execute: async (args) => {
      if (!hasAppCommand("ai:open-solution")) {
        return failResult("Solution navigation is not available in this context.");
      }
      const result = await executeAppCommand("ai:open-solution", {
        path: String(args?.path ?? ""),
        id: typeof args?.id === "string" ? args.id : undefined,
      });
      return okResult(`Opened solution ${args?.path}.`, result);
    },
  },
  {
    name: "open_preamble_library",
    description:
      "Open the Preamble Library workspace, optionally focusing a preamble id or resource id.",
    parameters: {
      type: "object",
      properties: {
        preambleId: { type: "string" },
        resourceId: { type: "string" },
      },
    },
    risk: "navigate",
    execute: async (args) => {
      if (!hasAppCommand("ai:open-preamble-library")) {
        return failResult("Preamble library navigation is not available in this context.");
      }
      const result = await executeAppCommand("ai:open-preamble-library", {
        preambleId: typeof args?.preambleId === "string" ? args.preambleId : undefined,
        resourceId: typeof args?.resourceId === "string" ? args.resourceId : undefined,
      });
      return okResult("Opened the preamble library.", result);
    },
  },
  {
    name: "create_collection",
    description: "Create a new collection (database) backed by a folder path. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string" },
        path: { type: "string", description: "Absolute folder path for the collection" },
        description: { type: "string" },
      },
      required: ["name", "path"],
    },
    risk: "mutate",
    execute: async (args) => {
      const name = String(args?.name ?? "").trim();
      const path = normalizeFsPath(String(args?.path ?? ""));
      if (!name || !path) return failResult("Name and path are required.");
      const approved = await requestApproval({
        tool: "create_collection",
        title: "Approve new collection",
        summary: `Create collection '${name}' at ${path}.`,
        details: [
          { label: "Name", value: name },
          { label: "Path", value: path },
        ],
      });
      if (!approved) return failResult("User rejected creating the collection.", undefined, true);
      await safeInvoke("create_collection_cmd", { name, path });
      await refreshDatabaseState();
      return okResult(`Created collection '${name}'.`, { name, path });
    },
  },
  {
    name: "create_resource",
    description:
      "Create a new resource file inside a collection (writes the file and adds a database row). Requires approval.",
    parameters: {
      type: "object",
      properties: {
        collection: { type: "string" },
        path: {
          type: "string",
          description: "Absolute path or filename relative to the collection folder",
        },
        content: { type: "string" },
        metadata: { type: "object", description: "Optional initial metadata" },
        open: { type: "boolean", description: "Open in editor after creation (default true)" },
      },
      required: ["collection", "path"],
    },
    risk: "mutate",
    execute: async (args) => {
      const collectionName = String(args?.collection ?? "").trim();
      const collection = await getCollection(collectionName);
      if (!collection) return failResult(`Collection '${collectionName}' not found.`);
      if (!collection.path) {
        return failResult(`Collection '${collectionName}' has no physical folder path.`);
      }
      const rawPath = String(args?.path ?? "").trim();
      if (!rawPath) return failResult("Missing path.");
      const isAbsolute = /^(?:[A-Za-z]:[\\/]|[\\/])/.test(rawPath);
      const target = isAbsolute
        ? normalizeFsPath(rawPath)
        : normalizeFsPath(`${normalizeFsPath(collection.path)}/${rawPath}`);
      if (
        !isPathInsideRoot(
          await canonicalizePath(target),
          await canonicalizePath(collection.path),
        )
      ) {
        return failResult(
          `New resources must be inside collection root ${collection.path}.`,
        );
      }
      const addressed = target;
      if (await exists(addressed).catch(() => false)) {
        return failResult(`File already exists: ${addressed}. Use propose_file_change instead.`);
      }
      const content = String(args?.content ?? "");
      const approved = await requestApproval({
        tool: "create_resource",
        title: "Approve new resource",
        summary: `Create '${addressed}' in collection '${collectionName}'.`,
        details: [
          { label: "Collection", value: collectionName },
          { label: "Path", value: addressed },
          { label: "Characters", value: String(content.length) },
        ],
        diff: { path: addressed, before: "", after: content, isNew: true },
      });
      if (!approved) return failResult("User rejected creating the resource.", undefined, true);
      const lastSlash = addressed.lastIndexOf("/");
      if (lastSlash > 0) {
        await mkdir(addressed.slice(0, lastSlash), { recursive: true });
      }
      await safeInvoke("create_resource_cmd", {
        path: addressed,
        collectionName,
        content,
        metadata:
          args?.metadata && typeof args.metadata === "object" ? args.metadata : undefined,
      });
      if (args?.metadata && typeof args.metadata === "object") {
        try {
          const resources = await safeInvoke<Resource[]>(
            "get_resources_by_collection_cmd",
            { collection: collectionName },
          );
          const created = resources.find(
            (resource) => normalizeFsPath(resource.path) === addressed,
          );
          if (created && TYPED_METADATA_KINDS.has(created.kind)) {
            await safeInvoke("save_typed_metadata_cmd", {
              resourceId: created.id,
              resourceType: created.kind,
              metadata: args.metadata,
            });
          }
        } catch {
          // The resource exists; typed metadata can still be updated separately.
        }
      }
      await refreshDatabaseState();
      if (args?.open !== false) {
        await openResourceViaApp({ path: addressed }).catch(() => undefined);
      }
      return okResult(`Created resource ${addressed}.`, {
        path: addressed,
        collection: collectionName,
      });
    },
  },
  {
    name: "create_folder",
    description: "Create a folder inside a collection. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        collection: { type: "string" },
        path: { type: "string", description: "Absolute path or folder name relative to collection" },
      },
      required: ["collection", "path"],
    },
    risk: "mutate",
    execute: async (args) => {
      const collectionName = String(args?.collection ?? "").trim();
      const collection = await getCollection(collectionName);
      if (!collection?.path) return failResult("Collection not found or has no path.");
      const rawPath = String(args?.path ?? "").trim();
      if (!rawPath) return failResult("Missing path.");
      const isAbsolute = /^(?:[A-Za-z]:[\\/]|[\\/])/.test(rawPath);
      const target = isAbsolute
        ? normalizeFsPath(rawPath)
        : normalizeFsPath(`${normalizeFsPath(collection.path)}/${rawPath}`);
      if (
        !isPathInsideRoot(
          await canonicalizePath(target),
          await canonicalizePath(collection.path),
        )
      ) {
        return failResult(`Folder must be inside collection root ${collection.path}.`);
      }
      const approved = await requestApproval({
        tool: "create_folder",
        title: "Approve new folder",
        summary: `Create folder '${target}' in '${collectionName}'.`,
        details: [
          { label: "Path", value: target },
          { label: "Collection", value: collectionName },
        ],
      });
      if (!approved) return failResult("User rejected creating the folder.", undefined, true);
      await safeInvoke("create_folder_cmd", {
        path: target,
        collectionName,
      });
      await refreshDatabaseState();
      return okResult(`Created folder ${target}.`, { path: target });
    },
  },
  {
    name: "import_file",
    description: "Import an existing file into a collection (copies it and registers it in the database). Requires approval.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Absolute source file path" },
        collection: { type: "string" },
      },
      required: ["path", "collection"],
    },
    risk: "mutate",
    execute: async (args) => {
      const source = normalizeFsPath(String(args?.path ?? ""));
      const collectionName = String(args?.collection ?? "").trim();
      if (!source || !collectionName) return failResult("Path and collection are required.");
      const collection = await getCollection(collectionName);
      if (!collection?.path) return failResult(`Collection '${collectionName}' not found.`);
      const approved = await requestApproval({
        tool: "import_file",
        title: "Approve file import",
        summary: `Import '${source}' into collection '${collectionName}'.`,
        details: [
          { label: "Source", value: source },
          { label: "Destination", value: collection.path },
        ],
      });
      if (!approved) return failResult("User rejected importing the file.", undefined, true);
      await safeInvoke("import_file_cmd", {
        path: source,
        collectionName,
      });
      await refreshDatabaseState();
      return okResult(`Imported ${source} into ${collectionName}.`);
    },
  },
  {
    name: "import_folder",
    description: "Import a folder as a collection (or into a collection). Requires approval.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string" },
        collection: { type: "string", description: "Collection name" },
      },
      required: ["path", "collection"],
    },
    risk: "mutate",
    execute: async (args) => {
      const source = normalizeFsPath(String(args?.path ?? ""));
      const collectionName = String(args?.collection ?? "").trim();
      if (!source || !collectionName) return failResult("Path and collection are required.");
      const approved = await requestApproval({
        tool: "import_folder",
        title: "Approve folder import",
        summary: `Import folder '${source}' into '${collectionName}'.`,
        details: [
          { label: "Folder", value: source },
          { label: "Collection", value: collectionName },
        ],
      });
      if (!approved) return failResult("User rejected importing the folder.", undefined, true);
      await safeInvoke("import_folder_cmd", {
        path: source,
        collectionName,
      });
      await refreshDatabaseState();
      return okResult(`Imported folder ${source}.`);
    },
  },
  {
    name: "delete_resource",
    description: "Delete a resource from the database (backend command semantics). Requires approval.",
    parameters: {
      type: "object",
      properties: { resourceId: { type: "string" } },
      required: ["resourceId"],
    },
    risk: "mutate",
    execute: async (args) => {
      const resource = await resolveResourceByIdOrPath({
        resourceId: String(args?.resourceId ?? ""),
      });
      if (!resource) return failResult("Resource not found.");
      const approved = await requestApproval({
        tool: "delete_resource",
        title: "Approve resource deletion",
        summary: `Delete resource '${resource.title || resource.path}' from the database.`,
        details: [
          { label: "Id", value: resource.id },
          { label: "Path", value: resource.path },
          { label: "Collection", value: resource.collection },
        ],
      });
      if (!approved) return failResult("User rejected deleting the resource.", undefined, true);
      await safeInvoke("delete_resource_cmd", { id: resource.id });
      await refreshDatabaseState();
      return okResult(`Deleted resource ${resource.id} from the database.`, {
        id: resource.id,
        path: resource.path,
      });
    },
  },
  {
    name: "delete_collection",
    description: "Delete a collection from the database. Requires approval.",
    parameters: {
      type: "object",
      properties: { collection: { type: "string" } },
      required: ["collection"],
    },
    risk: "mutate",
    execute: async (args) => {
      const collectionName = String(args?.collection ?? "").trim();
      const collection = await getCollection(collectionName);
      if (!collection) return failResult(`Collection '${collectionName}' not found.`);
      const approved = await requestApproval({
        tool: "delete_collection",
        title: "Approve collection deletion",
        summary: `Delete collection '${collectionName}'.`,
        details: [
          { label: "Collection", value: collectionName },
          { label: "Path", value: collection.path ?? "" },
        ],
      });
      if (!approved) return failResult("User rejected deleting the collection.", undefined, true);
      await safeInvoke("delete_collection_cmd", { collectionName });
      await refreshDatabaseState();
      return okResult(`Deleted collection '${collectionName}'.`);
    },
  },
  {
    name: "rename_resource",
    description: "Rename a resource title. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        title: { type: "string" },
      },
      required: ["resourceId", "title"],
    },
    risk: "mutate",
    execute: async (args) => {
      const resource = await resolveResourceByIdOrPath({
        resourceId: String(args?.resourceId ?? ""),
      });
      const title = String(args?.title ?? "").trim();
      if (!resource || !title) return failResult("Resource and title are required.");
      const approved = await requestApproval({
        tool: "rename_resource",
        title: "Approve rename",
        summary: `Rename '${resource.title ?? resource.path}' to '${title}'.`,
        details: [
          { label: "Resource", value: resource.id },
          { label: "Old title", value: resource.title ?? "" },
          { label: "New title", value: title },
        ],
      });
      if (!approved) return failResult("User rejected rename.", undefined, true);
      await safeInvoke("update_cell_cmd", {
        tableName: "resources",
        id: resource.id,
        column: "title",
        value: title,
      });
      await refreshDatabaseState();
      return okResult(`Renamed resource to '${title}'.`, { id: resource.id, title });
    },
  },
  {
    name: "move_resource",
    description: "Move a resource to another collection. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        collection: { type: "string" },
      },
      required: ["resourceId", "collection"],
    },
    risk: "mutate",
    execute: async (args) => {
      const resource = await resolveResourceByIdOrPath({
        resourceId: String(args?.resourceId ?? ""),
      });
      const collectionName = String(args?.collection ?? "").trim();
      if (!resource || !collectionName) return failResult("Resource and collection are required.");
      if (resource.collection === collectionName) {
        return okResult("Resource is already in that collection.", {
          id: resource.id,
          collection: collectionName,
        });
      }
      const approved = await requestApproval({
        tool: "move_resource",
        title: "Approve move",
        summary: `Move '${resource.title ?? resource.path}' to collection '${collectionName}'.`,
        details: [
          { label: "Resource", value: resource.path },
          { label: "From", value: resource.collection },
          { label: "To", value: collectionName },
        ],
      });
      if (!approved) return failResult("User rejected moving the resource.", undefined, true);
      await safeInvoke("update_cell_cmd", {
        tableName: "resources",
        id: resource.id,
        column: "collection",
        value: collectionName,
      });
      await refreshDatabaseState();
      return okResult(`Moved resource to '${collectionName}'.`, {
        id: resource.id,
        collection: collectionName,
      });
    },
  },
  {
    name: "update_resource_kind",
    description: "Change the semantic kind/type of a resource (e.g. file, document, table, figure, bibliography). Requires approval.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        kind: { type: "string" },
      },
      required: ["resourceId", "kind"],
    },
    risk: "mutate",
    execute: async (args) => {
      const resource = await resolveResourceByIdOrPath({
        resourceId: String(args?.resourceId ?? ""),
      });
      const kind = String(args?.kind ?? "").trim();
      if (!resource || !kind) return failResult("Resource and kind are required.");
      const approved = await requestApproval({
        tool: "update_resource_kind",
        title: "Approve resource type change",
        summary: `Change resource kind from '${resource.kind}' to '${kind}'.`,
        details: [
          { label: "Resource", value: resource.path },
          { label: "Old kind", value: resource.kind },
          { label: "New kind", value: kind },
        ],
      });
      if (!approved) return failResult("User rejected changing the kind.", undefined, true);
      await safeInvoke("update_cell_cmd", {
        tableName: "resources",
        id: resource.id,
        column: "type",
        value: kind,
      });
      await refreshDatabaseState();
      return okResult(`Updated resource kind to '${kind}'.`, { id: resource.id, kind });
    },
  },
  {
    name: "link_resources",
    description: "Create a dependency link between two resources. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        sourceId: { type: "string" },
        targetId: { type: "string" },
        relationType: { type: "string" },
      },
      required: ["sourceId", "targetId", "relationType"],
    },
    risk: "mutate",
    execute: async (args) => {
      const sourceId = String(args?.sourceId ?? "");
      const targetId = String(args?.targetId ?? "");
      const relationType = String(args?.relationType ?? "").trim();
      if (!sourceId || !targetId || !relationType) {
        return failResult("sourceId, targetId and relationType are required.");
      }
      const approved = await requestApproval({
        tool: "link_resources",
        title: "Approve resource link",
        summary: `Link ${sourceId} -> ${targetId} (${relationType}).`,
        details: [
          { label: "Source", value: sourceId },
          { label: "Target", value: targetId },
          { label: "Relation", value: relationType },
        ],
      });
      if (!approved) return failResult("User rejected creating the link.", undefined, true);
      await safeInvoke("link_resources_cmd", { sourceId, targetId, relationType });
      await refreshDatabaseState();
      return okResult("Created resource link.", { sourceId, targetId, relationType });
    },
  },
];
