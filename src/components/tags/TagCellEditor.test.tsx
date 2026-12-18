import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";
import { TagCellEditor } from "./TagCellEditor";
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

const tags = [
  makeTag({ id: "t1", name: "Algebra", color: "#e8590c" }),
  makeTag({ id: "t2", name: "hard", color: "#d6336c" }),
];

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("en");
  vi.mocked(tagService.listTags).mockResolvedValue(tags);
  vi.mocked(tagService.getResourceTagsBulk).mockResolvedValue({});
  vi.mocked(tagService.setResourceTagsByNames).mockResolvedValue(undefined);
  useTagStore.setState({
    tags,
    resourceTags: {},
    loading: false,
    error: null,
    selectedTagId: null,
  });
});

afterEach(() => {
  cleanup();
});

describe("TagCellEditor", () => {
  it("shows three chips and a +N counter, and forwards chip clicks", () => {
    const onTagClick = vi.fn();
    render(
      <MantineProvider>
        <TagCellEditor
          resourceId="res-1"
          value={["Algebra", "hard", "limits", "extra"]}
          onTagClick={onTagClick}
        />
      </MantineProvider>,
    );

    expect(screen.getByText("Algebra")).toBeInTheDocument();
    expect(screen.getByText("hard")).toBeInTheDocument();
    expect(screen.getByText("limits")).toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Algebra"));
    expect(onTagClick).toHaveBeenCalledWith("Algebra");
  });

  it("opens the picker and saves added tags immediately", async () => {
    render(
      <MantineProvider>
        <TagCellEditor
          resourceId="res-1"
          value={["Algebra", "limits"]}
        />
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /edit tag/i }));
    const pickerInput = await screen.findByRole("combobox", {
      name: "Search tags",
    });

    fireEvent.change(pickerInput, { target: { value: "hard" } });
    fireEvent.click(screen.getByText("hard"));

    await waitFor(() =>
      expect(tagService.setResourceTagsByNames).toHaveBeenCalledWith("res-1", [
        "Algebra",
        "limits",
        "hard",
      ]),
    );
  });

  it("saves removal of a chip immediately from the picker", async () => {
    render(
      <MantineProvider>
        <TagCellEditor
          resourceId="res-1"
          value={["Algebra", "limits"]}
        />
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /edit tag/i }));
    await screen.findByRole("combobox", { name: "Search tags" });
    fireEvent.click(screen.getByLabelText("Remove Algebra"));

    await waitFor(() =>
      expect(tagService.setResourceTagsByNames).toHaveBeenCalledWith("res-1", [
        "limits",
      ]),
    );
  });

  it("shows a plain add button when the resource has no tags", () => {
    render(
      <MantineProvider>
        <TagCellEditor resourceId="res-1" value={[]} />
      </MantineProvider>,
    );

    expect(screen.getByRole("button", { name: /edit tag/i })).toBeInTheDocument();
    expect(screen.queryByText("+1")).toBeNull();
  });
});
