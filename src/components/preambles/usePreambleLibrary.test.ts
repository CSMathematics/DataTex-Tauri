import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { MantineProvider } from "@mantine/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Resource } from "../../stores/databaseStore";
import { BUILTIN_PREAMBLES, composePreamble } from "../../data/preambles";
import "../../i18n";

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
    fetchResourcesForLoadedCollections: vi.fn(),
    setResourceMetadataLocal: vi.fn(),
    removeResourceLocal: vi.fn(),
    renameResource: vi.fn(),
  };

  type Selector = (value: typeof state) => unknown;
  const useDatabaseStore = (selector: Selector) => selector(state);
  useDatabaseStore.getState = () => state;

  const updateCompilationSetting = vi.fn();
  const settingsState = {
    settings: { compilation: { defaultFilePreamble: "builtin:article" }, texEngine: { defaultEngine: "pdflatex" } },
    updateCompilationSetting,
  };
  type SettingsSelector = (value: typeof settingsState) => unknown;
  const useSettingsStore = (selector: SettingsSelector) => selector(settingsState);

  return {
    state,
    useDatabaseStore,
    settingsState,
    useSettingsStore,
  };
});

vi.mock("../../stores/databaseStore", () => ({
  useDatabaseStore: mocks.useDatabaseStore,
}));
vi.mock("../../stores/settingsStore", () => ({
  useSettingsStore: mocks.useSettingsStore,
}));
const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const readPreambleMock = vi.fn();
const writePreambleMock = vi.fn();
vi.mock("./PreambleEditor", () => ({
  PreambleEditor: ({ content, readOnly, loading, onChange }: {
    content: string; readOnly: boolean; loading: boolean; onChange: (value: string) => void;
  }) => loading ? null : createElement("textarea", {
    "aria-label": "LaTeX source",
    value: content,
    readOnly,
    onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => onChange(event.currentTarget.value),
  }),
}));

import {
  AUTO_PREAMBLE_ID,
  buildPreambleUsage,
  mergeResources,
  usePreambleLibrary,
} from "./usePreambleLibrary";
import { PreambleLibraryWorkspace } from "./PreambleLibraryWorkspace";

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

let fetchedRows: Resource[] | null = null;

const resetState = () => {
  localStorage.clear();
  mocks.state.collections = [{ name: "Preambles" }];
  mocks.state.allLoadedResources = [];
  mocks.state.resources = [];
  mocks.state.error = null;
  mocks.state.fetchResourcesForLoadedCollections.mockReset();
  mocks.state.setResourceMetadataLocal.mockReset();
  mocks.state.renameResource.mockReset();
  mocks.state.removeResourceLocal.mockReset();
  mocks.state.removeResourceLocal.mockImplementation((id: string) => {
    const drop = (list: unknown[]) =>
      list.filter((row) => (row as Resource).id !== id);
    mocks.state.allLoadedResources = drop(mocks.state.allLoadedResources);
    mocks.state.resources = drop(mocks.state.resources);
  });
  mocks.settingsState.settings.compilation.defaultFilePreamble =
    "builtin:article";
  mocks.settingsState.updateCompilationSetting.mockReset();
  fetchedRows = null;
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (command: string, args: {
    id?: string; path?: string; collectionName?: string; preambleId?: string | null;
    resourceId?: string; content?: string; expectedContent?: string;
  }) => {
    switch (command) {
      case "get_resources_by_collections_cmd":
        return fetchedRows ?? [...mocks.state.allLoadedResources, ...mocks.state.resources];
      case "fragment_preamble_cmd":
        return "% auto fragment";
      case "sync_preamble_content_cmd":
        return undefined;
      case "remove_preamble_resource_cmd":
        return true;
      case "create_preamble_resource_cmd": {
        const created = { id: "pre-2", kind: "preamble", path: args.path!, collection: args.collectionName! };
        fetchedRows = [...(fetchedRows ?? []), created];
        return created;
      }
      case "test_compile_preamble_cmd":
        return "/test.pdf";
      case "get_tex_file_preamble_state_cmd":
        return false;
      case "read_preamble_resource_cmd":
        return readPreambleMock(args.resourceId);
      case "write_preamble_resource_cmd":
        return writePreambleMock(args.resourceId, args.content, args.expectedContent);
      case "assign_file_preamble_cmd":
        return { difficulty: 4, preambleId: args.preambleId };
      default:
        throw new Error(`unexpected command ${command}`);
    }
  });
  readPreambleMock.mockReset();
  readPreambleMock.mockResolvedValue(SAVED_TEXT);
  writePreambleMock.mockReset();
  writePreambleMock.mockResolvedValue(undefined);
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
      includePreambleAssignments: true,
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
    expect(readPreambleMock).toHaveBeenCalledWith(USER_PREAMBLE.id);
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
    await waitFor(() => expect(result.current.content).toBe(SAVED_TEXT));
    act(() => result.current.setContent("\\usepackage{amsmath}"));

    let saved = false;
    await act(async () => {
      saved = await result.current.save();
    });

    expect(saved).toBe(false);
    expect(result.current.error).toBe("Add one \\documentclass line.");
    expect(writePreambleMock).not.toHaveBeenCalled();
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

    expect(writePreambleMock).toHaveBeenCalledWith(USER_PREAMBLE.id, next, SAVED_TEXT);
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
      if (command === "get_resources_by_collections_cmd") return [USER_PREAMBLE];
      if (command === "fragment_preamble_cmd") return "% auto fragment";
      if (command === "read_preamble_resource_cmd") return SAVED_TEXT;
      if (command === "write_preamble_resource_cmd") return undefined;
      if (command === "sync_preamble_content_cmd") throw new Error("busy");
      throw new Error(`unexpected command ${command}`);
    });
    const { result } = renderLibrary();

    await waitFor(() => expect(result.current.userEntries).toHaveLength(1));
    act(() => result.current.selectEntry("pre-1"));
    await waitFor(() => expect(result.current.content).toBe(SAVED_TEXT));
    act(() => result.current.setContent(`${SAVED_TEXT}% edited\n`));
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });

    expect(result.current.syncWarning).toBe("Saved to disk. The library copy could not be refreshed.");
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

  it("assigns a preamble and publishes the canonical snapshot for the target file", async () => {
    mocks.state.resources = [FILE_RESOURCE];
    const { result } = renderLibrary();

    let assigned = false;
    await act(async () => {
      assigned = await result.current.assignToFile(
        "builtin:book",
        FILE_RESOURCE.path,
      );
    });

    expect(assigned).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("assign_file_preamble_cmd", {
      resourceId: FILE_RESOURCE.id,
      preambleId: "builtin:book",
    });
    expect(mocks.state.setResourceMetadataLocal).toHaveBeenCalledWith(
      FILE_RESOURCE.id, { difficulty: 4, preambleId: "builtin:book" },
    );
    expect(result.current.notice).toBe("Preamble selection updated for Chapter.");
  });

  it("keeps the explicit metadata target separate from the open tab, including on clear", async () => {
    const target = { ...FILE_RESOURCE, id: "document-id", kind: "document", path: "/documents/selected.tex" };
    mocks.state.resources = [FILE_RESOURCE, target];
    const { result } = renderHook(() => usePreambleLibrary({
      activeFilePath: FILE_RESOURCE.path,
      targetResourceId: target.id,
    }));

    await act(async () => {
      expect(await result.current.assignToFile(null)).toBe(true);
    });
    expect(invokeMock).toHaveBeenCalledWith("assign_file_preamble_cmd", {
      resourceId: target.id,
      preambleId: null,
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
      "Choose a LaTeX file in the library first.",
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

    expect(invokeMock).toHaveBeenCalledWith("remove_preamble_resource_cmd", { id: "pre-1" });
    expect(mocks.state.removeResourceLocal).toHaveBeenCalledWith("pre-1");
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
    const { result } = renderLibrary();

    const path = "/library/preambles/article-copy.tex";
    let id: string | null = null;
    await act(async () => {
      id = await result.current.createPreamble(
        "builtin:article",
        path,
        "Preambles",
      );
    });

    const template = BUILTIN_PREAMBLES.find(
      (candidate) => candidate.id === "builtin:article",
    );
    expect(id).toBe("pre-2");
    expect(invokeMock).toHaveBeenCalledWith("create_preamble_resource_cmd", {
      path, collectionName: "Preambles",
      content: composePreamble(template?.content ?? "", "pdflatex"),
    });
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

  it("does not display stale content when a different entry is selected during a read", async () => {
    let finishRead!: (value: string) => void;
    readPreambleMock.mockReturnValue(new Promise<string>((resolve) => { finishRead = resolve; }));
    fetchedRows = [USER_PREAMBLE];
    const { result } = renderLibrary();
    await waitFor(() => expect(result.current.userEntries).toHaveLength(1));
    act(() => result.current.selectEntry(USER_PREAMBLE.id));
    expect(result.current.loadingContent).toBe(true);
    act(() => result.current.selectEntry("builtin:article"));
    await act(async () => finishRead(SAVED_TEXT));
    expect(result.current.loadingContent).toBe(false);
    expect(result.current.content).toBe(BUILTIN_PREAMBLES[0].content);
  });

  it("keeps the draft after write failure and prevents simultaneous saves", async () => {
    let failWrite!: (reason: Error) => void;
    writePreambleMock.mockReturnValue(new Promise<void>((_resolve, reject) => { failWrite = reject; }));
    fetchedRows = [USER_PREAMBLE];
    const { result } = renderLibrary();
    await waitFor(() => expect(result.current.userEntries).toHaveLength(1));
    act(() => result.current.selectEntry(USER_PREAMBLE.id));
    await waitFor(() => expect(result.current.content).toBe(SAVED_TEXT));
    const draft = `${SAVED_TEXT}% unsaved`;
    act(() => result.current.setContent(draft));
    await act(async () => {
      const save = result.current.save();
      expect(await result.current.save()).toBe(false);
      failWrite(new Error("Disk full"));
      expect(await save).toBe(false);
    });
    expect(writePreambleMock).toHaveBeenCalledTimes(1);
    expect(result.current.content).toBe(draft);
    expect(result.current.dirty).toBe(true);
    expect(result.current.error).toBe("Disk full");
  });

  it("tests the composed built-in for the selected file engine and clears the PDF on switch", async () => {
    mocks.state.resources = [FILE_RESOURCE];
    const { result } = renderHook(() => usePreambleLibrary({
      activeFilePath: FILE_RESOURCE.path,
      activeFileEngine: "xelatex",
      activeFileSource: "% fragment",
    }));
    act(() => result.current.selectEntry("builtin:article"));
    await act(async () => result.current.testCompile());
    expect(invokeMock).toHaveBeenCalledWith("test_compile_preamble_cmd", {
      content: composePreamble(BUILTIN_PREAMBLES[0].content, "xelatex"),
      engine: "xelatex",
    });
    expect(result.current.testPdf).toBe("/test.pdf");
    act(() => result.current.selectEntry("builtin:book"));
    expect(result.current.testPdf).toBeNull();
  });
});

describe("Preamble Library navigation", () => {
  const withMantine = (child: ReactNode) => createElement(MantineProvider, { env: "test", children: child });

  it("protects the draft through Back and keeps the dialog open on failed save", async () => {
    fetchedRows = [USER_PREAMBLE];
    const onBack = vi.fn();
    const navigationGuard = { current: null };
    render(withMantine(createElement(PreambleLibraryWorkspace, {
      initialPreambleId: USER_PREAMBLE.id, onBack, onOpenResource: vi.fn(), navigationGuard,
    })));
    const editor = await screen.findByRole("textbox", { name: "LaTeX source" });
    const draft = `${SAVED_TEXT}% from UI`;
    fireEvent.change(editor, { target: { value: draft } });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    const dialog = await screen.findByRole("dialog", { name: "Unsaved changes" });
    expect(onBack).not.toHaveBeenCalled();
    writePreambleMock.mockRejectedValueOnce(new Error("Disk full"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save and continue" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Disk full");
    expect(editor).toHaveValue(draft);
    expect(onBack).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save and continue" }));
    await waitFor(() => expect(onBack).toHaveBeenCalledOnce());
    expect(writePreambleMock).toHaveBeenLastCalledWith(USER_PREAMBLE.id, draft, SAVED_TEXT);
  });
});
