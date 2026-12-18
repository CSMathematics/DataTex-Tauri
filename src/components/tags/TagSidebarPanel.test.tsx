import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";
import { TagSidebarPanel } from "./TagSidebarPanel";
import { useTagStore } from "../../stores/tagStore";
import type { Tag } from "../../types/tags";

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

const favorite = makeTag({ id: "t1", name: "Favorite", total: 1, isFavorite: true });
const high = makeTag({ id: "t2", name: "High", total: 5, bibEntries: 10 });
const low = makeTag({ id: "t3", name: "Low", total: 5 });
const archived = makeTag({ id: "t4", name: "Archived", total: 99, archived: true });

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("en");
  useTagStore.setState({
    tags: [low, high, favorite, archived],
    resourceTags: {},
    loading: false,
    error: null,
    selectedTagId: null,
    tableTagFilter: { allOf: [], anyOf: [], noneOf: [] },
    loadTags: vi.fn().mockResolvedValue(undefined),
  });
});

afterEach(() => {
  cleanup();
});

describe("TagSidebarPanel", () => {
  it("sorts favorites first, then by total plus bibliography count, and hides archived tags", () => {
    render(
      <MantineProvider>
        <TagSidebarPanel />
      </MantineProvider>,
    );

    const rows = screen
      .getAllByRole("button")
      .filter((element) =>
        ["Favorite", "High", "Low", "Archived"].some((name) =>
          element.textContent?.startsWith(name),
        ),
      );
    expect(rows.map((row) => row.textContent)).toEqual([
      "Favorite1",
      "High15",
      "Low5",
    ]);
    expect(screen.queryByText("Archived")).toBeNull();
  });

  it("sets the table tag filter and opens the table when a tag is clicked", () => {
    const onFilterTag = vi.fn();
    render(
      <MantineProvider>
        <TagSidebarPanel onFilterTag={onFilterTag} />
      </MantineProvider>,
    );

    fireEvent.click(screen.getByText("High"));

    expect(useTagStore.getState().tableTagFilter).toEqual({
      allOf: ["High"],
      anyOf: [],
      noneOf: [],
    });
    expect(useTagStore.getState().selectedTagId).toBe("t2");
    expect(onFilterTag).toHaveBeenCalledWith(high);
  });

  it("opens Tag Studio from its button", () => {
    const onOpenStudio = vi.fn();
    render(
      <MantineProvider>
        <TagSidebarPanel onOpenStudio={onOpenStudio} />
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /open tag studio/i }));
    expect(onOpenStudio).toHaveBeenCalledTimes(1);
  });
});
