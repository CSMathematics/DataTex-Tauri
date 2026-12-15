import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Resource } from "../../stores/databaseStore";
import { BUILTIN_PREAMBLES, composePreamble } from "../../data/preambles";

/**
 * The hook talks to Tauri and to three stores. Everything below the UI is
 * replaced with small in-memory fakes so the tests describe the library's
 * rules — loading, dirty tracking, the save gate, default handling — rather
 * than the wiring.
 */

const mocks = vi.hoisted(() => {
  const state = {
    collections: [{ name: "Preambles" }],
    allLoadedResources: [] as unknown[],
    resources: [] as unknown[],
    error: null as string | null,
    createResource: vi.fn(),
    updateResourceKind: vi.fn(),
    renameResource: vi.fn(),
    deleteResource: vi.fn(),
  };

  type Selector = (value: typeof state) => unknown;
  const useDatabaseStore = (selector: Selector) => selector(state);
  useDatabaseStore.getState = () => state;

  const updateCompilationSetting = vi.fn();
  const settingsState = {
    settings: { compilation: { defaultFilePreamble: "builtin:article" } },
    updateCompilationSetting,
  };
  type SettingsSelector = (value: typeof settingsState) => unknown;
  const useSettingsStore = (selector: SettingsSelector) => selector(settingsState);

  const saveTypedMetadata = vi.fn();
  const loadTypedMetadata = vi.fn();
  const typedState = { saveTypedMetadata, loadTypedMetadata };
  type TypedSelector = (value: typeof typedState) => unknown;
  const useTypedMetadataStore = (selector: TypedSelector) => selector(typedState);

  return {
    state,
    useDatabaseStore,
    settingsState,
    useSettingsStore,
    typedState,
    useTypedMetadataStore,
  };
});

vi.mock("../../stores/databaseStore", () => ({
  useDatabaseStore: mocks.useDatabaseStore,
}));
vi.mock("../../stores/settingsStore", () => ({
  useSettingsStore: mocks.useSettingsStore,
}));
vi.mock("../../stores/typedMetadataStore", () => ({
  useTypedMetadataStore: mocks.useTypedMetadataStore,
}));

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const readTextFileMock = vi.hoisted(() => vi.fn());
const writeTextFileMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-fs", () => ({
  readTextFile: readTextFileMock,
  writeTextFile: writeTextFileMock,
}));

import {
  AUTO_PREAMBLE_ID,
  buildPreambleUsage,
  mergeResources,
  usePreambleLibrary,
} from "./usePreambleLibrary";

const USER_PREAMBLE: Resource = {
  id: "pre-1",
  path: "/library/preambles/thesis.tex",
  kind: "preamble",
  title: "Thesis",
  collection: "Preambles",
};

const FILE_RESOURCE: Resource = {
  id: "file-1",
  path: "/documents/chapter.tex",
  kind: "file",
  title: "Chapter",
  collection: "Documents",
  metadata: { preambleId: "builtin:article" },
};

const SAVED_TEXT = "\\documentclass{article}\n% saved\n";

let fetchedRows: Resource[] = [];

const resetState = () => {
  localStorage.clear();
  mocks.state.collections = [{ name: "Preambles" }];
  mocks.state.allLoadedResources = [];
  mocks.state.resources = [];
  mocks.state.error = null;
  mocks.state.createResource.mockReset();
  mocks.state.updateResourceKind.mockReset();
  mocks.state.renameResource.mockReset();
  mocks.state.deleteResource.mockReset();
  mocks.state.deleteResource.mockImplementation(async (id: string) => {
    const drop = (list: unknown[]) =>
      list.filter((row) => (row as Resource).id !== id);
    mocks.state.allLoadedResources = drop(mocks.state.allLoadedResources);
    mocks.state.resources = drop(mocks.state.resources);
  });
  mocks.settingsState.settings.compilation.defaultFilePreamble =
    "builtin:article";
  mocks.settingsState.updateCompilationSetting.mockReset();
  mocks.typedState.saveTypedMetadata.mockReset();
  mocks.typedState.loadTypedMetadata.mockReset();
  fetchedRows = [];
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (command: string) => {
    switch (command) {
      case "get_resources_by_collections_cmd":
        return fetchedRows;
      case "fragment_preamble_cmd":
        return "% auto fragment";
      case "sync_preamble_content_cmd":
        return undefined;
      default:
        throw new Error(`unexpected command ${command}`);
    }
  });
  readTextFileMock.mockReset();
  readTextFileMock.mockResolvedValue(SAVED_TEXT);
  writeTextFileMock.mockReset();
  writeTextFileMock.mockResolvedValue(undefined);
};

beforeEach(resetState);

describe("mergeResources", () => {
  it("dedupes by id, later sources winning", () => {
    const stale: Resource = { ...USER_PREAMBLE, title: "Old" };
    const fresh: Resource = { ...USER_PREAMBLE, title: "New" };
    const merged = mergeResources([stale], [fresh]);
    expect(merged).toHaveLength(1);
    expect(merged[0].title).toBe("New");
  });

  it("keeps resources from every source", () => {
    const merged = mergeResources([USER_PREAMBLE], [FILE_RESOURCE]);
    expect(merged.map((row) => row.id).sort()).toEqual(["file-1", "pre-1"]);
  });
});

describe("buildPreambleUsage", () => {
  it("counts references from files and ignores preamble resources", () => {
    const { counts, users } = buildPreambleUsage([
      FILE_RESOURCE,
      { ...USER_PREAMBLE, metadata: { preambleId: USER_PREAMBLE.id } },
    ]);
    expect(counts.get("builtin:article")).toBe(1);
    expect(counts.get(USER_PREAMBLE.id)).toBeUndefined();
    expect(users.get("builtin:article")).toEqual([FILE_RESOURCE]);
  });

  it("falls back to the legacy metadata.preamble field", () => {
    const legacy: Resource = {
      ...FILE_RESOURCE,
      id: "file-2",
      metadata: { preamble: "builtin:book" },
    };
    expect(buildPreambleUsage([legacy]).counts.get("builtin:book")).toBe(1);
  });

  it("ignores empty and non-string references", () => {
    const rows: Resource[] = [
      { ...FILE_RESOURCE, id: "a", metadata: {} },
      { ...FILE_RESOURCE, id: "b", metadata: { preambleId: "" } },
      { ...FILE_RESOURCE, id: "c", metadata: { preambleId: 42 as never } },
    ];
    expect(buildPreambleUsage(rows).counts.size).toBe(0);
  });
});

const renderLibrary = (activeFilePath?: string) =>
  renderHook(() => usePreambleLibrary({ activeFilePath }));

describe("usePreambleLibrary", () => {
  it("builds the Auto entry, every built-in and the saved preambles", async () => {
    mocks.state.allLoadedResources = [USER_PREAMBLE];
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.entries).toHaveLength(7));

    expect(result.current.autoEntry).toMatchObject({
      id: AUTO_PREAMBLE_ID,
      kind: "auto",
    });
    expect(result.current.builtinEntries.map((entry) => entry.id)).toEqual(
      BUILTIN_PREAMBLES.map((template) => template.id),
    );
    expect(result.current.userEntries).toEqual([
      expect.objectContaining({ id: "pre-1", label: "Thesis" }),
    ]);
    expect(result.current.defaultPreambleId).toBe("builtin:article");
    expect(
      result.current.builtinEntries.find((entry) => entry.id === "builtin:article")
        ?.isDefault,
    ).toBe(true);
  });

  it("fetches every collection's resources and shows them", async () => {
    fetchedRows = [USER_PREAMBLE];
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.userEntries).toHaveLength(1));
    expect(invokeMock).toHaveBeenCalledWith("get_resources_by_collections_cmd", {
      collections: ["Preambles"],
    });
  });

  it("loads the Auto fragment once for the default engine", async () => {
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.autoContent).toBe("% auto fragment\n"));
    expect(result.current.autoLoading).toBe(false);
    expect(invokeMock).toHaveBeenCalledWith("fragment_preamble_cmd", {
      engine: "pdflatex",
    });
  });

  it("shows a built-in read-only", async () => {
    const { result } = renderLibrary();

    act(() => result.current.selectEntry("builtin:article"));
    const template = BUILTIN_PREAMBLES.find(
      (candidate) => candidate.id === "builtin:article",
    );

    await waitFor(() =>
      expect(result.current.content).toBe(template?.content),
    );
    expect(result.current.readOnly).toBe(true);
    expect(result.current.dirty).toBe(false);
    expect(result.current.issue).toBeNull();
  });

  it("reads a saved preamble from its .tex file and tracks edits", async () => {
    mocks.state.allLoadedResources = [USER_PREAMBLE];
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.userEntries).toHaveLength(1));
    act(() => result.current.selectEntry("pre-1"));

    await waitFor(() => expect(result.current.content).toBe(SAVED_TEXT));
    expect(readTextFileMock).toHaveBeenCalledWith(USER_PREAMBLE.path);
    expect(result.current.readOnly).toBe(false);
    expect(result.current.dirty).toBe(false);

    act(() => result.current.setContent(`${SAVED_TEXT}% edit\n`));
    expect(result.current.dirty).toBe(true);
    expect(result.current.issue).toBeNull();
  });

  it("refuses to save text without a document class", async () => {
    mocks.state.allLoadedResources = [USER_PREAMBLE];
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.userEntries).toHaveLength(1));
    act(() => result.current.selectEntry("pre-1"));
    await waitFor(() => expect(result.current.readOnly).toBe(false));
    act(() => result.current.setContent("\\usepackage{amsmath}"));

    let saved = false;
    await act(async () => {
      saved = await result.current.save();
    });

    expect(saved).toBe(false);
    expect(result.current.error).toBe("Add one \\documentclass line.");
    expect(writeTextFileMock).not.toHaveBeenCalled();
  });

  it("writes the .tex file, refreshes the library copy and clears dirty", async () => {
    mocks.state.allLoadedResources = [USER_PREAMBLE];
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.userEntries).toHaveLength(1));
    act(() => result.current.selectEntry("pre-1"));
    await waitFor(() => expect(result.current.content).toBe(SAVED_TEXT));

    const next = "\\documentclass{book}\n% updated\n";
    act(() => result.current.setContent(next));
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });

    expect(writeTextFileMock).toHaveBeenCalledWith(USER_PREAMBLE.path, next);
    expect(invokeMock).toHaveBeenCalledWith("sync_preamble_content_cmd", {
      resourceId: "pre-1",
    });
    expect(result.current.notice).toBe("Preamble saved.");
    expect(result.current.syncWarning).toBeNull();
    expect(result.current.dirty).toBe(false);
  });

  it("warns when the library copy cannot be refreshed", async () => {
    mocks.state.allLoadedResources = [USER_PREAMBLE];
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "get_resources_by_collections_cmd") return [];
      if (command === "fragment_preamble_cmd") return "% auto fragment";
      if (command === "sync_preamble_content_cmd") throw new Error("busy");
      throw new Error(`unexpected command ${command}`);
    });
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.userEntries).toHaveLength(1));
    act(() => result.current.selectEntry("pre-1"));
    await waitFor(() => expect(result.current.content).toBe(SAVED_TEXT));
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });

    expect(result.current.syncWarning).toBe(
      "Saved to the file, but the library copy could not be refreshed.",
    );
  });

  it("sets the default preamble through the settings store", async () => {
    const { result } = renderLibrary();

    act(() => result.current.setAsDefault("builtin:book"));

    expect(mocks.settingsState.updateCompilationSetting).toHaveBeenCalledWith(
      "defaultFilePreamble",
      "builtin:book",
    );
    expect(result.current.notice).toBe("Default preamble updated.");
  });

  it("reports references to preambles that no longer exist", async () => {
    mocks.state.resources = [
      {
        ...FILE_RESOURCE,
        id: "file-3",
        metadata: { preambleId: "deleted:preamble" },
      },
    ];
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.missingReferences).toHaveLength(1));
    expect(result.current.missingReferences[0]).toMatchObject({
      id: "deleted:preamble",
      count: 1,
    });
  });

  it("finds the open document so it can receive a preamble", async () => {
    mocks.state.resources = [FILE_RESOURCE];
    const { result } = renderLibrary(FILE_RESOURCE.path);

    await waitFor(() =>
      expect(result.current.activeFileResource?.id).toBe("file-1"),
    );
  });

  it("assigns a preamble without dropping the file's other metadata", async () => {
    mocks.state.resources = [FILE_RESOURCE];
    mocks.typedState.loadTypedMetadata.mockResolvedValue({
      chapters: ["ch-1"],
      difficulty: "Easy",
    });
    mocks.typedState.saveTypedMetadata.mockResolvedValue(undefined);
    const { result } = renderLibrary();

    let assigned = false;
    await act(async () => {
      assigned = await result.current.assignToFile(
        "builtin:book",
        FILE_RESOURCE.path,
      );
    });

    expect(assigned).toBe(true);
    expect(mocks.typedState.loadTypedMetadata).toHaveBeenCalledWith(
      "file-1",
      "file",
    );
    expect(mocks.typedState.saveTypedMetadata).toHaveBeenCalledWith("file-1", "file", {
      chapters: ["ch-1"],
      difficulty: "Easy",
      preambleId: "builtin:book",
    });
    expect(result.current.notice).toBe(
      "Assigned “Book” to the open file.",
    );
  });

  it("assigns to a file that has no typed row yet", async () => {
    mocks.state.resources = [FILE_RESOURCE];
    mocks.typedState.loadTypedMetadata.mockResolvedValue(null);
    const { result } = renderLibrary();

    await act(async () => {
      await result.current.assignToFile("builtin:article", FILE_RESOURCE.path);
    });

    expect(mocks.typedState.saveTypedMetadata).toHaveBeenCalledWith("file-1", "file", {
      preambleId: "builtin:article",
    });
  });

  it("explains when the open file is not in the library", async () => {
    const { result } = renderLibrary("/documents/unsaved.tex");

    let assigned = true;
    await act(async () => {
      assigned = await result.current.assignToFile("builtin:article");
    });

    expect(assigned).toBe(false);
    expect(result.current.error).toBe(
      "The open file is not a document in the library. Save it first.",
    );
  });

  it("removes a saved preamble and resets a default that pointed at it", async () => {
    mocks.state.allLoadedResources = [USER_PREAMBLE];
    mocks.settingsState.settings.compilation.defaultFilePreamble = "pre-1";
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.userEntries).toHaveLength(1));
    act(() => result.current.selectEntry("pre-1"));
    await waitFor(() => expect(result.current.readOnly).toBe(false));

    await act(async () => {
      expect(await result.current.removeSelected()).toBe(true);
    });

    expect(mocks.state.deleteResource).toHaveBeenCalledWith("pre-1");
    expect(mocks.settingsState.updateCompilationSetting).toHaveBeenCalledWith(
      "defaultFilePreamble",
      AUTO_PREAMBLE_ID,
    );
    expect(result.current.selectedId).toBeNull();
    expect(result.current.notice).toBe(
      "Preamble removed from the library. The .tex file was left on disk.",
    );
  });

  it("duplicates a built-in with the engine lines the compiler adds", async () => {
    mocks.state.createResource.mockImplementation(async () => undefined);
    mocks.state.updateResourceKind.mockResolvedValue(undefined);
    const { result } = renderLibrary();

    // The created row is what the refresh returns.
    const created: Resource = {
      id: "pre-2",
      path: "/library/preambles/article-copy.tex",
      kind: "file",
      collection: "Preambles",
    };
    mocks.state.createResource.mockImplementation(async () => {
      fetchedRows = [created];
    });

    let id: string | null = null;
    await act(async () => {
      id = await result.current.duplicateEntry(
        "builtin:article",
        created.path,
        "Preambles",
      );
    });

    const template = BUILTIN_PREAMBLES.find(
      (candidate) => candidate.id === "builtin:article",
    );
    expect(id).toBe("pre-2");
    expect(mocks.state.createResource).toHaveBeenCalledWith(
      created.path,
      "Preambles",
      composePreamble(template?.content ?? "", "pdflatex"),
    );
    expect(mocks.state.updateResourceKind).toHaveBeenCalledWith("pre-2", "preamble");
    expect(invokeMock).toHaveBeenCalledWith("sync_preamble_content_cmd", {
      resourceId: "pre-2",
    });
  });

  it("renames through the database store", async () => {
    mocks.state.allLoadedResources = [USER_PREAMBLE];
    mocks.state.renameResource.mockResolvedValue(undefined);
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.userEntries).toHaveLength(1));
    act(() => result.current.selectEntry("pre-1"));

    await act(async () => {
      expect(await result.current.renameSelected("  Dissertation  ")).toBe(true);
    });
    expect(mocks.state.renameResource).toHaveBeenCalledWith(
      "pre-1",
      "Dissertation",
    );
  });

  it("refuses to rename to an empty name", async () => {
    mocks.state.allLoadedResources = [USER_PREAMBLE];
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.userEntries).toHaveLength(1));
    act(() => result.current.selectEntry("pre-1"));

    await act(async () => {
      expect(await result.current.renameSelected("   ")).toBe(false);
    });
    expect(mocks.state.renameResource).not.toHaveBeenCalled();
  });
});
