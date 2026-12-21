import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";
import { DatabaseView } from "./DatabaseView";
import { useTagStore } from "../../stores/tagStore";
import type { Tag } from "../../types/tags";
import type { Resource } from "../../stores/databaseStore";
import type { SolutionLink } from "./solutionLinks";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(null),
}));

vi.mock("../../services/monacoLoader", () => ({
  preloadLocalMonaco: vi.fn(),
}));

vi.mock("../../services/perfMarks", () => ({
  markPerf: vi.fn(),
}));

vi.mock("./NewDocumentFromBasketModal", () => ({
  NewDocumentFromBasketModal: () => null,
}));

vi.mock("./VisualGraphView", () => ({
  VisualGraphView: () => null,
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

const resources: Resource[] = [
  {
    id: "r1",
    path: "/col/alpha.tex",
    title: "Alpha",
    kind: "file",
    collection: "col",
    metadata: {},
  },
  {
    id: "r2",
    path: "/col/beta.tex",
    title: "Beta",
    kind: "file",
    collection: "col",
    metadata: {},
  },
  {
    id: "r3",
    path: "/col/gamma.tex",
    title: "Gamma",
    kind: "file",
    collection: "col",
    metadata: { customTags: ["Hard"] },
  },
];

const resourceTags: Record<string, Tag[]> = {
  r1: [algebra, hard],
  r2: [algebra],
};

const dbState = {
  allLoadedResources: resources,
  loadedCollections: ["col"],
  resources,
  activeResourceId: null,
  collections: [{ name: "col", path: "/col" }],
  selectResource: vi.fn(),
  deleteResource: vi.fn(),
  moveResource: vi.fn(),
  setResourceMetadataLocal: vi.fn(),
  createResource: vi.fn(),
  importFile: vi.fn(),
};

vi.mock("../../stores/databaseStore", () => ({
  useDatabaseStore: Object.assign(
    (selector: (state: typeof dbState) => unknown) => selector(dbState),
    { getState: () => dbState },
  ),
}));

const settingsState = { settings: { database: { defaultView: "table" } } };
vi.mock("../../stores/settingsStore", () => ({
  useSettingsStore: Object.assign(
    (selector: (state: typeof settingsState) => unknown) => selector(settingsState),
    { getState: () => settingsState },
  ),
}));

const basketState = {
  items: [],
  addMany: vi.fn(),
  remove: vi.fn(),
  toggle: vi.fn(),
  clear: vi.fn(),
};
vi.mock("../../stores/insertBasketStore", () => ({
  useInsertBasketStore: (selector: (state: typeof basketState) => unknown) =>
    selector(basketState),
}));

const typedState = {
  fields: [],
  chapters: [],
  sections: [],
  subsections: [],
  fileTypes: [],
  exerciseTypes: [],
  documentTypes: [],
  tableTypes: [],
  figureTypes: [],
  loadAllLookupData: vi.fn().mockResolvedValue(undefined),
};
vi.mock("../../stores/typedMetadataStore", () => ({
  useTypedMetadataStore: Object.assign(
    (selector: (state: typeof typedState) => unknown) => selector(typedState),
    { getState: () => typedState },
  ),
}));

vi.mock("../../stores/tagStore", async () => {
  const { create } = await import("zustand");
  return { useTagStore: create(() => ({})) };
});

const rowFor = (title: string) =>
  screen.getByText(title).closest("tr") as HTMLTableRowElement;

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("en");
  useTagStore.setState({
    tags: [algebra, hard],
    resourceTags,
    loading: false,
    error: null,
    selectedTagId: null,
    tableTagFilter: { allOf: [], anyOf: [], noneOf: [] },
    setTableTagFilter: (filter) => useTagStore.setState({ tableTagFilter: filter }),
    loadTags: vi.fn().mockResolvedValue(undefined),
    loadResourceTags: vi.fn().mockResolvedValue(undefined),
    setResourceTagsByNames: vi.fn().mockResolvedValue(undefined),
    tagsByName: () =>
      new Map([algebra, hard].map((tag) => [tag.nameKey, tag])),
    addTagsToResources: vi.fn().mockResolvedValue(0),
    removeTagsFromResources: vi.fn().mockResolvedValue(0),
  });
  localStorage.setItem(
    "datatex-visible-columns",
    JSON.stringify(["title", "customTags"]),
  );
  localStorage.setItem("datatex-kind-filter", "all");
});

afterEach(() => {
  cleanup();
  dbState.allLoadedResources = resources;
  localStorage.clear();
});

it("opens the preferred answer from the count and an exact answer from its own row", async () => {
  const first: SolutionLink = {
    id: "one", sourcePath: resources[0].path, path: resources[1].path, kind: "solution",
    title: "Beta", number: 1, finalized: true, preferred: false, archived: false,
  };
  const second = { ...first, id: "two", path: "/col/two.tex", number: 2, preferred: true };
  dbState.allLoadedResources = [
    { ...resources[0], solutionLinks: [first, second] },
    { ...resources[1], solutionLinks: [first] },
    { ...resources[2], metadata: { fileTypeId: "exercise" } },
  ];
  localStorage.setItem("datatex-visible-columns", JSON.stringify(["title", "solutionCount"]));
  const onOpenSolution = vi.fn();
  const onOpenFile = vi.fn();
  render(<MantineProvider><DatabaseView {...{ onOpenSolution, onOpenFile }} /></MantineProvider>);
  await screen.findByText("Alpha");
  fireEvent.click(within(rowFor("Alpha")).getByText("2"));
  fireEvent.click(rowFor("Beta"));
  fireEvent.click(within(rowFor("Gamma")).getByText("0"));
  expect(onOpenSolution.mock.calls).toEqual([
    [first.sourcePath, "two"], [first.sourcePath, "one"], [resources[2].path, undefined],
  ]);
  expect(onOpenFile).not.toHaveBeenCalled();
});

describe("Database table tags", () => {
  it("renders the Tags column with chips and filters rows from a chip click", async () => {
    render(
      <MantineProvider>
        <DatabaseView />
      </MantineProvider>,
    );

    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: /Tags/ }),
    ).toBeInTheDocument();
    expect(within(rowFor("Alpha")).getByText("Algebra")).toBeInTheDocument();
    expect(within(rowFor("Alpha")).getByText("hard")).toBeInTheDocument();
    // Gamma falls back to legacy metadata.customTags.
    expect(within(rowFor("Gamma")).getByText("Hard")).toBeInTheDocument();

    fireEvent.click(within(rowFor("Alpha")).getByText("Algebra"));
    await waitFor(() => expect(screen.queryByText("Gamma")).toBeNull());
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();

    // Adding a second AND tag narrows the table to Alpha only.
    fireEvent.click(within(rowFor("Alpha")).getByText("hard"));
    await waitFor(() => expect(screen.queryByText("Beta")).toBeNull());
    expect(screen.getByText("Alpha")).toBeInTheDocument();

    // Clicking the same chip again removes it from AND, leaving hard only.
    fireEvent.click(within(rowFor("Alpha")).getByText("Algebra"));
    await waitFor(() => expect(screen.queryByText("Beta")).toBeNull());
    // Clicking hard again clears the last tag filter.
    fireEvent.click(within(rowFor("Alpha")).getByText("hard"));
    await waitFor(() => expect(screen.getByText("Beta")).toBeInTheDocument());
    expect(screen.getByText("Gamma")).toBeInTheDocument();
  });

  it("offers the row TagPicker in the Tags column", async () => {
    render(
      <MantineProvider>
        <DatabaseView />
      </MantineProvider>,
    );

    await screen.findByText("Alpha");
    const editButtons = screen.getAllByRole("button", { name: /edit tag/i });
    expect(editButtons.length).toBe(resources.length);

    fireEvent.click(editButtons[0]);
    expect(
      await screen.findByRole("combobox", { name: "Search tags" }),
    ).toBeInTheDocument();
  });
});
