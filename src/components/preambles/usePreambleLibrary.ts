import { invoke } from "@tauri-apps/api/core";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BUILTIN_PREAMBLES,
  composePreamble,
  currentDefaultEngine,
  preambleResourceLabel,
} from "../../data/preambles";
import type { Resource } from "../../stores/databaseStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useTypedMetadataStore } from "../../stores/typedMetadataStore";
import type { ResourceType } from "../../types/typedMetadata";
import { firstPreambleError, type PreambleIssue } from "./preambleValidation";

export const AUTO_PREAMBLE_ID = "auto";

export type PreambleEntryKind = "auto" | "builtin" | "user";

export interface PreambleEntry {
  id: string;
  kind: PreambleEntryKind;
  label: string;
  description?: string;
  path?: string;
  collection?: string;
  usageCount: number;
  usedBy: Resource[];
  isDefault: boolean;
}

/**
 * Merge every source the app already holds. Later arrays win for the same id,
 * so pass the freshest snapshot last.
 */
export const mergeResources = (...sources: Resource[][]): Resource[] => {
  const byId = new Map<string, Resource>();
  for (const source of sources) {
    for (const resource of source) byId.set(resource.id, resource);
  }
  return [...byId.values()];
};

export const buildPreambleUsage = (resources: Resource[]) => {
  const counts = new Map<string, number>();
  const users = new Map<string, Resource[]>();
  for (const resource of resources) {
    if (resource.kind === "preamble") continue;
    const reference = resource.metadata?.preambleId ?? resource.metadata?.preamble;
    if (typeof reference !== "string" || !reference) continue;
    counts.set(reference, (counts.get(reference) ?? 0) + 1);
    const list = users.get(reference);
    if (list) list.push(resource);
    else users.set(reference, [resource]);
  }
  return { counts, users };
};

const readFragment = async (engine: string): Promise<string> => {
  const generated = await invoke<string>("fragment_preamble_cmd", { engine });
  return `${generated.trimEnd()}\n`;
};

const syncPreambleContent = async (resourceId: string): Promise<boolean> => {
  try {
    await invoke("sync_preamble_content_cmd", { resourceId });
    return true;
  } catch {
    return false;
  }
};

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export interface UsePreambleLibraryOptions {
  /** Path of the file open in the editor, used by "Assign to current file". */
  activeFilePath?: string | null;
}

export interface PreambleReference {
  id: string;
  count: number;
  users: Resource[];
}

export interface PreambleLibrary {
  entries: PreambleEntry[];
  autoEntry: PreambleEntry;
  builtinEntries: PreambleEntry[];
  userEntries: PreambleEntry[];
  /** Ids referenced by files that no longer resolve to a known preamble. */
  missingReferences: PreambleReference[];
  selectedId: string | null;
  selectedEntry: PreambleEntry | null;
  content: string;
  savedContent: string;
  dirty: boolean;
  readOnly: boolean;
  loadingContent: boolean;
  issue: PreambleIssue | null;
  autoContent: string;
  autoLoading: boolean;
  autoError: string | null;
  defaultPreambleId: string;
  defaultEngine: string;
  busy: boolean;
  error: string | null;
  notice: string | null;
  syncWarning: string | null;
  testPdf: string | null;
  activeFilePath?: string | null;
  activeFileResource: Resource | null;
  selectEntry: (id: string | null) => void;
  setContent: (value: string) => void;
  clearFeedback: () => void;
  clearTestPdf: () => void;
  refresh: () => Promise<void>;
  save: () => Promise<boolean>;
  setAsDefault: (id?: string) => void;
  testCompile: () => Promise<void>;
  readEntryContent: (id: string) => Promise<string>;
  createPreamble: (
    targetPath: string,
    collection: string,
    initialContent: string,
  ) => Promise<string | null>;
  duplicateEntry: (
    sourceId: string,
    targetPath: string,
    collection: string,
  ) => Promise<string | null>;
  renameSelected: (title: string) => Promise<boolean>;
  removeSelected: () => Promise<boolean>;
  assignToFile: (preambleId: string, filePath?: string | null) => Promise<boolean>;
}

export const usePreambleLibrary = (
  options: UsePreambleLibraryOptions = {},
): PreambleLibrary => {
  const { activeFilePath } = options;
  const collections = useDatabaseStore((state) => state.collections);
  const storedResources = useDatabaseStore((state) => state.allLoadedResources);
  const currentResources = useDatabaseStore((state) => state.resources);
  const defaultPreambleId = useSettingsStore(
    (state) => state.settings.compilation.defaultFilePreamble || AUTO_PREAMBLE_ID,
  );
  const updateCompilationSetting = useSettingsStore(
    (state) => state.updateCompilationSetting,
  );
  const saveTypedMetadata = useTypedMetadataStore(
    (state) => state.saveTypedMetadata,
  );
  const loadTypedMetadata = useTypedMetadataStore(
    (state) => state.loadTypedMetadata,
  );

  const defaultEngine = useMemo(() => currentDefaultEngine(), []);
  const collectionNames = useMemo(
    () => collections.map((collection) => collection.name),
    [collections],
  );
  const collectionKey = collectionNames.slice().sort().join("\u0000");

  const [fetchedResources, setFetchedResources] = useState<Resource[] | null>(
    null,
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [content, setContentState] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [loadingContent, setLoadingContent] = useState(false);
  const [autoContent, setAutoContent] = useState("");
  const [autoLoading, setAutoLoading] = useState(false);
  const [autoError, setAutoError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [testPdf, setTestPdf] = useState<string | null>(null);

  const fetchAllResources = useCallback(async (): Promise<Resource[] | null> => {
    const names = useDatabaseStore.getState().collections.map((c) => c.name);
    if (names.length === 0) return [];
    try {
      return await invoke<Resource[]>("get_resources_by_collections_cmd", {
        collections: names,
      });
    } catch {
      return null;
    }
  }, []);

  const refresh = useCallback(async () => {
    const rows = await fetchAllResources();
    if (rows) setFetchedResources(rows);
  }, [fetchAllResources]);

  useEffect(() => {
    void refresh();
  }, [refresh, collectionKey]);

  // The Auto entry is generated on demand by the backend for the active engine.
  useEffect(() => {
    let cancelled = false;
    setAutoLoading(true);
    setAutoError(null);
    readFragment(defaultEngine)
      .then((text) => {
        if (!cancelled) setAutoContent(text);
      })
      .catch((err) => {
        if (!cancelled) setAutoError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setAutoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [defaultEngine]);

  const resources = useMemo(
    () =>
      mergeResources(
        storedResources,
        currentResources,
        fetchedResources ?? [],
      ),
    [storedResources, currentResources, fetchedResources],
  );

  const resourcesRef = useRef(resources);
  resourcesRef.current = resources;

  const { counts, users } = useMemo(
    () => buildPreambleUsage(resources),
    [resources],
  );

  const entries = useMemo(() => {
    const autoEntry: PreambleEntry = {
      id: AUTO_PREAMBLE_ID,
      kind: "auto",
      label: "Auto (fragment)",
      usageCount: counts.get(AUTO_PREAMBLE_ID) ?? 0,
      usedBy: users.get(AUTO_PREAMBLE_ID) ?? [],
      isDefault: defaultPreambleId === AUTO_PREAMBLE_ID,
    };
    const builtinEntries: PreambleEntry[] = BUILTIN_PREAMBLES.map(
      (template) => ({
        id: template.id,
        kind: "builtin" as const,
        label: template.label,
        description: template.description,
        usageCount: counts.get(template.id) ?? 0,
        usedBy: users.get(template.id) ?? [],
        isDefault: defaultPreambleId === template.id,
      }),
    );
    const userEntries: PreambleEntry[] = resources
      .filter((resource) => resource.kind === "preamble")
      .map((resource) => ({
        id: resource.id,
        kind: "user" as const,
        label: preambleResourceLabel(resource),
        path: resource.path,
        collection: resource.collection,
        usageCount: counts.get(resource.id) ?? 0,
        usedBy: users.get(resource.id) ?? [],
        isDefault: defaultPreambleId === resource.id,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return [autoEntry, ...builtinEntries, ...userEntries];
  }, [resources, counts, users, defaultPreambleId]);

  const selectedEntry = useMemo(
    () => entries.find((entry) => entry.id === selectedId) ?? null,
    [entries, selectedId],
  );

  const missingReferences = useMemo(() => {
    const known = new Set(entries.map((entry) => entry.id));
    const missing: PreambleReference[] = [];
    for (const [id, count] of counts) {
      if (known.has(id)) continue;
      missing.push({ id, count, users: users.get(id) ?? [] });
    }
    return missing.sort((a, b) => a.id.localeCompare(b.id));
  }, [counts, users, entries]);
  const selectedKind = selectedEntry?.kind;
  const selectedPath = selectedEntry?.path;
  const selectedEntryId = selectedEntry?.id;

  useEffect(() => {
    let cancelled = false;
    setTestPdf(null);
    if (!selectedEntryId) {
      setContentState("");
      setSavedContent("");
      return;
    }
    if (selectedKind === "user" && selectedPath) {
      setLoadingContent(true);
      readTextFile(selectedPath)
        .then((text) => {
          if (cancelled) return;
          setContentState(text);
          setSavedContent(text);
        })
        .catch((err) => {
          if (cancelled) return;
          setContentState("");
          setSavedContent("");
          setError(`Could not read ${selectedPath}: ${errorMessage(err)}`);
        })
        .finally(() => {
          if (!cancelled) setLoadingContent(false);
        });
    } else if (selectedKind === "builtin") {
      const template = BUILTIN_PREAMBLES.find(
        (candidate) => candidate.id === selectedEntryId,
      );
      setContentState(template?.content ?? "");
      setSavedContent(template?.content ?? "");
    } else {
      setContentState("");
      setSavedContent("");
    }
    return () => {
      cancelled = true;
    };
  }, [selectedEntryId, selectedKind, selectedPath]);

  const activeFileResource = useMemo(() => {
    if (!activeFilePath) return null;
    return (
      resources.find(
        (resource) =>
          resource.path === activeFilePath &&
          (resource.kind === "file" || resource.kind === "document"),
      ) ?? null
    );
  }, [resources, activeFilePath]);

  const selectEntry = useCallback((id: string | null) => {
    setSelectedId(id);
    setError(null);
    setNotice(null);
    setSyncWarning(null);
    setTestPdf(null);
  }, []);

  const setContent = useCallback((value: string) => {
    setContentState(value);
  }, []);

  const clearFeedback = useCallback(() => {
    setError(null);
    setNotice(null);
    setSyncWarning(null);
  }, []);

  const clearTestPdf = useCallback(() => setTestPdf(null), []);

  const readEntryContent = useCallback(
    async (id: string): Promise<string> => {
      if (id === AUTO_PREAMBLE_ID) return readFragment(defaultEngine);
      const template = BUILTIN_PREAMBLES.find(
        (candidate) => candidate.id === id,
      );
      if (template) return composePreamble(template.content, defaultEngine);
      const entry = entries.find((candidate) => candidate.id === id);
      if (entry?.kind === "user" && entry.path) return readTextFile(entry.path);
      return "";
    },
    [defaultEngine, entries],
  );

  const save = useCallback(async (): Promise<boolean> => {
    const entry = entries.find((candidate) => candidate.id === selectedId);
    if (!entry || entry.kind !== "user" || !entry.path) return false;
    const blockingIssue = firstPreambleError(content);
    if (blockingIssue) {
      setError(blockingIssue.message);
      return false;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    setSyncWarning(null);
    try {
      await writeTextFile(entry.path, content);
      setSavedContent(content);
      const synced = await syncPreambleContent(entry.id);
      if (!synced) {
        setSyncWarning(
          "Saved to the file, but the library copy could not be refreshed.",
        );
      } else {
        setNotice("Preamble saved.");
      }
      await refresh();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, [entries, selectedId, content, refresh]);

  const setAsDefault = useCallback(
    (id?: string) => {
      const target = id ?? selectedId;
      if (!target) return;
      updateCompilationSetting("defaultFilePreamble", target);
      setNotice("Default preamble updated.");
    },
    [selectedId, updateCompilationSetting],
  );

  const testCompile = useCallback(async () => {
    if (!content.trim()) return;
    setBusy(true);
    setError(null);
    setSyncWarning(null);
    try {
      const pdf = await invoke<string>("test_compile_preamble_cmd", {
        content,
        engine: defaultEngine,
      });
      setTestPdf(pdf);
      setNotice(`Preamble compiled with ${defaultEngine}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [content, defaultEngine]);

  const findCreatedResource = useCallback(
    async (targetPath: string): Promise<Resource | null> => {
      const rows = await fetchAllResources();
      if (rows) setFetchedResources(rows);
      const pool = mergeResources(
        useDatabaseStore.getState().allLoadedResources,
        rows ?? [],
      );
      return pool.find((resource) => resource.path === targetPath) ?? null;
    },
    [fetchAllResources],
  );

  const createPreamble = useCallback(
    async (
      targetPath: string,
      collection: string,
      initialContent: string,
    ): Promise<string | null> => {
      setBusy(true);
      setError(null);
      setNotice(null);
      setSyncWarning(null);
      try {
        await useDatabaseStore
          .getState()
          .createResource(targetPath, collection, initialContent);
        const created = await findCreatedResource(targetPath);
        if (!created) {
          throw new Error(
            useDatabaseStore.getState().error ||
              "The preamble file was not added to the library.",
          );
        }
        await useDatabaseStore
          .getState()
          .updateResourceKind(created.id, "preamble");
        const synced = await syncPreambleContent(created.id);
        if (!synced) {
          setSyncWarning(
            "Created the file, but the library copy could not be refreshed.",
          );
        }
        await refresh();
        setSelectedId(created.id);
        setNotice("Preamble created.");
        return created.id;
      } catch (err) {
        setError(errorMessage(err));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [findCreatedResource, refresh],
  );

  const duplicateEntry = useCallback(
    async (
      sourceId: string,
      targetPath: string,
      collection: string,
    ): Promise<string | null> => {
      const initial = await readEntryContent(sourceId);
      return createPreamble(targetPath, collection, initial);
    },
    [readEntryContent, createPreamble],
  );

  const renameSelected = useCallback(
    async (title: string): Promise<boolean> => {
      const entry = entries.find((candidate) => candidate.id === selectedId);
      if (!entry || entry.kind !== "user") return false;
      const clean = title.trim();
      if (!clean || clean === entry.label) return false;
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        await useDatabaseStore.getState().renameResource(entry.id, clean);
        await refresh();
        setNotice("Preamble renamed.");
        return true;
      } catch (err) {
        setError(errorMessage(err));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [entries, selectedId, refresh],
  );

  const removeSelected = useCallback(async (): Promise<boolean> => {
    const entry = entries.find((candidate) => candidate.id === selectedId);
    if (!entry || entry.kind !== "user") return false;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await useDatabaseStore.getState().deleteResource(entry.id);
      const state = useDatabaseStore.getState();
      const stillThere =
        state.allLoadedResources.some((resource) => resource.id === entry.id) ||
        state.resources.some((resource) => resource.id === entry.id);
      if (stillThere) {
        setError(
          state.error ||
            "The preamble could not be removed from the library.",
        );
        return false;
      }
      if (defaultPreambleId === entry.id) {
        updateCompilationSetting("defaultFilePreamble", AUTO_PREAMBLE_ID);
      }
      setSelectedId(null);
      setContentState("");
      setSavedContent("");
      await refresh();
      setNotice(
        "Preamble removed from the library. The .tex file was left on disk.",
      );
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, [entries, selectedId, defaultPreambleId, updateCompilationSetting, refresh]);

  const assignToFile = useCallback(
    async (
      preambleId: string,
      filePath?: string | null,
    ): Promise<boolean> => {
      const targetPath = filePath ?? activeFilePath ?? null;
      if (!targetPath) {
        setError("Open a document before assigning a preamble.");
        return false;
      }
      const file = resourcesRef.current.find(
        (resource) =>
          resource.path === targetPath &&
          (resource.kind === "file" || resource.kind === "document"),
      );
      if (!file) {
        setError(
          "The open file is not a document in the library. Save it first.",
        );
        return false;
      }
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        const stored = await loadTypedMetadata(
          file.id,
          file.kind as ResourceType,
        );
        const snapshot =
          stored ??
          (file.metadata && typeof file.metadata === "object"
            ? file.metadata
            : {});
        await saveTypedMetadata(file.id, file.kind as ResourceType, {
          ...snapshot,
          preambleId,
        });
        await refresh();
        const label =
          entries.find((candidate) => candidate.id === preambleId)?.label ??
          preambleId;
        setNotice(`Assigned “${label}” to the open file.`);
        return true;
      } catch (err) {
        setError(errorMessage(err));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [
      activeFilePath,
      loadTypedMetadata,
      saveTypedMetadata,
      refresh,
      entries,
    ],
  );

  return {
    entries,
    autoEntry: entries[0],
    builtinEntries: entries.filter((entry) => entry.kind === "builtin"),
    userEntries: entries.filter((entry) => entry.kind === "user"),
    missingReferences,
    selectedId,
    selectedEntry,
    content,
    savedContent,
    dirty: selectedKind === "user" && content !== savedContent,
    readOnly: selectedKind !== "user",
    loadingContent,
    issue: selectedKind === "user" ? firstPreambleError(content) : null,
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
    activeFilePath,
    activeFileResource,
    selectEntry,
    setContent,
    clearFeedback,
    clearTestPdf,
    refresh,
    save,
    setAsDefault,
    testCompile,
    readEntryContent,
    createPreamble,
    duplicateEntry,
    renameSelected,
    removeSelected,
    assignToFile,
  };
};
