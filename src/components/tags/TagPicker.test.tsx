import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";
import { TagPicker } from "./TagPicker";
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

const algebra = makeTag({ id: "t1", name: "Algebra", color: "#e8590c", total: 2 });
const algorithms = makeTag({ id: "t2", name: "Algorithms", color: "#0ca678", total: 1 });
const archived = makeTag({ id: "t3", name: "Old", archived: true });

const renderPicker = (value: string[], onChange = vi.fn()) =>
  render(
    <MantineProvider>
      <TagPicker value={value} onChange={onChange} />
    </MantineProvider>,
  );

const input = () => document.querySelector("input") as HTMLInputElement;

describe("TagPicker", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("en");
    vi.mocked(tagService.listTags).mockResolvedValue([algebra, algorithms, archived]);
    vi.mocked(tagService.getResourceTagsBulk).mockResolvedValue({});
    useTagStore.setState({
      tags: [algebra, algorithms, archived],
      resourceTags: {},
      loading: false,
      error: null,
      selectedTagId: null,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows selected chips and adds an existing option with its canonical name", () => {
    const onChange = vi.fn();
    renderPicker(["Algebra"], onChange);

    expect(screen.getByText("Algebra")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Search or create tags...")).toBeNull();

    fireEvent.change(input(), { target: { value: "alg" } });

    expect(screen.getByText("Algorithms")).toBeInTheDocument();
    expect(screen.queryByText("Old")).toBeNull();
    expect(screen.queryByText("Algebra")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Algorithms"));
    expect(onChange).toHaveBeenCalledWith(["Algebra", "Algorithms"]);
  });

  it("removes a chip and removes the last tag with Backspace", () => {
    const onChange = vi.fn();
    renderPicker(["Algebra", "Algorithms"], onChange);

    fireEvent.click(screen.getByRole("button", { name: "Remove Algebra" }));
    expect(onChange).toHaveBeenCalledWith(["Algorithms"]);

    fireEvent.keyDown(input(), { key: "Backspace" });
    expect(onChange).toHaveBeenLastCalledWith(["Algebra"]);
  });

  it("creates a new tag inline and adds the returned name", async () => {
    const newTag = makeTag({ id: "t4", name: "New Tag", color: "#7950f2" });
    vi.mocked(tagService.createTag).mockResolvedValue(newTag);
    vi.mocked(tagService.listTags).mockResolvedValue([
      algebra,
      algorithms,
      archived,
      newTag,
    ]);
    const onChange = vi.fn();
    renderPicker([], onChange);

    fireEvent.change(input(), { target: { value: "New Tag" } });
    expect(screen.getByText('+ Create "New Tag"')).toBeInTheDocument();

    fireEvent.click(screen.getByText('+ Create "New Tag"'));

    await waitFor(() =>
      expect(tagService.createTag).toHaveBeenCalledWith({ name: "New Tag" }),
    );
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(["New Tag"]));
    expect(input().value).toBe("");
  });

  it("hides archived tags even when the query matches their name", () => {
    renderPicker([], vi.fn());

    fireEvent.change(input(), { target: { value: "Ol" } });

    expect(screen.getByText('+ Create "Ol"')).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Old/ })).toBeNull();
  });

  it("does not create or add an archived tag on an exact query", () => {
    const onChange = vi.fn();
    renderPicker([], onChange);

    fireEvent.change(input(), { target: { value: "Old" } });

    expect(screen.getByText("Old (archived)")).toBeInTheDocument();
    expect(screen.queryByText('+ Create "Old"')).toBeNull();

    fireEvent.keyDown(input(), { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    expect(tagService.createTag).not.toHaveBeenCalled();
  });

  it("adds an exact active tag with Enter using its canonical name", () => {
    const onChange = vi.fn();
    renderPicker([], onChange);

    fireEvent.change(input(), { target: { value: "algorithms" } });
    fireEvent.keyDown(input(), { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith(["Algorithms"]);
    expect(tagService.createTag).not.toHaveBeenCalled();
  });
});
