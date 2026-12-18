import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";
import { ResourceInspector } from "./ResourceInspector";
import { useTagStore } from "../../stores/tagStore";
import { tagService } from "../../services/tagService";
import type { Tag } from "../../types/tags";

vi.mock("../../services/tagService", () => ({
  tagService: {
    listTags: vi.fn(),
    createTag: vi.fn(),
    updateTag: vi.fn(),
    deleteTag: vi.fn(),
    mergeTags: vi.fn(),
    setFavorite: vi.fn(),
    getResourceTagsBulk: vi.fn(),
    setResourceTagsByNames: vi.fn(),
    addTagsToResources: vi.fn(),
    removeTagsFromResources: vi.fn(),
    createAndAssignTag: vi.fn(),
  },
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(null),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

vi.mock("@tauri-apps/plugin-fs", () => ({
  stat: vi.fn().mockRejectedValue(new Error("not found")),
}));

vi.mock("./PdfPreview", () => ({ PdfPreview: () => null }));
vi.mock("./InsertBasketPanel", () => ({ InsertBasketPanel: () => null }));
vi.mock("../metadata/DynamicMetadataEditor", () => ({
  DynamicMetadataEditor: () => <div data-testid="metadata-editor" />,
}));

const resource = {
  id: "res-1",
  path: "/library/sample.tex",
  title: "Sample",
  kind: "file",
  collection: "Collection",
  metadata: { difficulty: 2 },
  created_at: "2026-01-01",
};

const setResourceMetadataLocal = vi.fn();
const dbState = {
  allLoadedResources: [resource],
  resources: [resource],
  activeResourceId: "res-1",
  updateResourceKind: vi.fn(),
  setResourceMetadataLocal,
};

vi.mock("../../stores/databaseStore", () => ({
  useDatabaseStore: Object.assign(
    (selector: (state: typeof dbState) => unknown) => selector(dbState),
    { getState: () => dbState },
  ),
}));

const typedState = {
  loadAllLookupData: vi.fn().mockResolvedValue(undefined),
};

vi.mock("../../stores/typedMetadataStore", () => ({
  useTypedMetadataStore: Object.assign(
    (selector: (state: typeof typedState) => unknown) => selector(typedState),
    { getState: () => typedState },
  ),
}));

vi.mock("../../stores/useTabsStore", () => ({
  useTabsStore: Object.assign(
    (selector: (state: Record<string, unknown>) => unknown) =>
      selector({
        updateTabMetadata: vi.fn(),
        markMetadataDirty: vi.fn(),
      }),
    { getState: () => ({}) },
  ),
}));

vi.mock("../../stores/insertBasketStore", () => ({
  useInsertBasketStore: (selector: (state: { items: unknown[] }) => unknown) =>
    selector({ items: [] }),
}));

vi.mock("../../services/perfMarks", () => ({
  markPerf: vi.fn(),
}));

const makeTag = (overrides: Partial<Tag> & Pick<Tag, "id" | "name">): Tag => ({
  nameKey: overrides.name.trim().toLowerCase(),
  color: "#4263eb",
  icon: null,
  description: null,
  parentId: null,
  sortOrder: 0,
  isFavorite: false,
  archived: false,
  total: 0,
  files: 0,
  documents: 0,
  tables: 0,
  figures: 0,
  commands: 0,
  packages: 0,
  classes: 0,
  preambles: 0,
  bibliography: 0,
  bibEntries: 0,
  ...overrides,
});

const algebra = makeTag({ id: "t1", name: "Algebra", color: "#e8590c" });
const hard = makeTag({ id: "t2", name: "hard", color: "#d6336c" });
const tagList = [algebra, hard];

let currentTags: Record<string, Tag[]>;

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("en");
  currentTags = { "res-1": [algebra] };
  vi.mocked(tagService.listTags).mockResolvedValue(tagList);
  vi.mocked(tagService.getResourceTagsBulk).mockImplementation(
    async () => currentTags,
  );
  vi.mocked(tagService.setResourceTagsByNames).mockImplementation(
    async (resourceId, names) => {
      currentTags = {
        ...currentTags,
        [resourceId]: names
          .map((name) =>
            tagList.find((tag) => tag.nameKey === name.trim().toLowerCase()),
          )
          .filter((tag): tag is Tag => Boolean(tag)),
      };
    },
  );
  useTagStore.setState({
    tags: tagList,
    resourceTags: currentTags,
    loading: false,
    error: null,
    selectedTagId: null,
  });
});

afterEach(() => {
  cleanup();
});

describe("ResourceInspector tags", () => {
  it("shows the inspector TagPicker with the resource tags", async () => {
    render(
      <MantineProvider>
        <ResourceInspector separatePreview />
      </MantineProvider>,
    );

    expect(
      await screen.findByRole("button", { name: "Remove Algebra" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Tags" }),
    ).toBeInTheDocument();
    expect(await screen.findByTestId("metadata-editor")).toBeInTheDocument();
  });

  it("saves tag additions and removals immediately and updates local metadata", async () => {
    const { container } = render(
      <MantineProvider>
        <ResourceInspector separatePreview />
      </MantineProvider>,
    );

    const pickerInput = await screen.findByRole("combobox", { name: "Tags" });
    fireEvent.change(pickerInput, { target: { value: "hard" } });
    fireEvent.click(await screen.findByText("hard"));

    await waitFor(() =>
      expect(tagService.setResourceTagsByNames).toHaveBeenCalledWith("res-1", [
        "Algebra",
        "hard",
      ]),
    );
    await waitFor(() =>
      expect(setResourceMetadataLocal).toHaveBeenCalledWith("res-1", {
        difficulty: 2,
        customTags: ["Algebra", "hard"],
      }),
    );
    expect(
      await screen.findByRole("button", { name: "Remove hard" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove Algebra" }));
    await waitFor(() =>
      expect(tagService.setResourceTagsByNames).toHaveBeenLastCalledWith(
        "res-1",
        ["hard"],
      ),
    );
    await waitFor(() =>
      expect(setResourceMetadataLocal).toHaveBeenLastCalledWith("res-1", {
        difficulty: 2,
        customTags: ["hard"],
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Remove Algebra" }),
      ).toBeNull(),
    );
    expect(container.querySelector('[data-testid="metadata-editor"]')).not.toBeNull();
  });
});
