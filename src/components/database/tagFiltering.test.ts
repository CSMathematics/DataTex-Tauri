import { describe, expect, it } from "vitest";
import { EMPTY_TAG_FILTER, type Tag } from "../../types/tags";
import { filterResourcesByTags } from "./tagFiltering";

const tag = (name: string): Tag => ({
  id: name.toLowerCase(),
  name,
  nameKey: name.trim().toLowerCase(),
  color: null,
  icon: null,
  description: null,
  parentId: null,
  sortOrder: 0,
  isFavorite: false,
  archived: false,
  total: 1,
  files: 1,
  documents: 0,
  tables: 0,
  figures: 0,
  commands: 0,
  packages: 0,
  classes: 0,
  preambles: 0,
  bibliography: 0,
  bibEntries: 0,
});

const resources = [
  { id: "r1", metadata: {} },
  { id: "r2", metadata: {} },
  { id: "r3", metadata: {} },
  { id: "r4", metadata: { customTags: ["Legacy", "Hard"] } },
];

const resourceTags: Record<string, Tag[]> = {
  r1: [tag("Algebra"), tag("hard")],
  r2: [tag("Algebra")],
  r3: [tag("Geometry")],
  // r4 has no mapped rows, so the filter falls back to metadata.customTags.
};

const ids = (filter: Parameters<typeof filterResourcesByTags>[2]) =>
  filterResourcesByTags(resources, resourceTags, filter).map((row) => row.id);

describe("tag filtering AND / OR / NOT", () => {
  it("returns every row for an empty filter", () => {
    expect(ids(EMPTY_TAG_FILTER)).toEqual(["r1", "r2", "r3", "r4"]);
  });

  it("AND requires every tag", () => {
    expect(ids({ allOf: ["Algebra", "hard"], anyOf: [], noneOf: [] })).toEqual([
      "r1",
    ]);
    expect(
      ids({ allOf: ["Algebra", "Geometry"], anyOf: [], noneOf: [] }),
    ).toEqual([]);
  });

  it("OR requires at least one tag", () => {
    expect(ids({ allOf: [], anyOf: ["hard", "Geometry"], noneOf: [] })).toEqual([
      "r1",
      "r3",
      "r4",
    ]);
  });

  it("NOT excludes any matching tag", () => {
    expect(ids({ allOf: [], anyOf: [], noneOf: ["Algebra"] })).toEqual([
      "r3",
      "r4",
    ]);
  });

  it("combines AND, OR and NOT in one filter", () => {
    expect(
      ids({
        allOf: ["Algebra"],
        anyOf: ["hard", "Geometry"],
        noneOf: ["Geometry"],
      }),
    ).toEqual(["r1"]);
  });

  it("matches case-insensitively and trims filter names", () => {
    expect(
      ids({ allOf: [" algebra ", "HARD"], anyOf: ["HARD"], noneOf: [" geometry "] }),
    ).toEqual(["r1"]);
  });

  it("uses mapped resourceTags first and falls back to metadata.customTags", () => {
    // r4 has only legacy metadata names; r3 has a mapped tag and must not
    // inherit anything else from metadata.
    expect(ids({ allOf: ["legacy"], anyOf: [], noneOf: [] })).toEqual(["r4"]);
    expect(ids({ allOf: ["hard"], anyOf: [], noneOf: [] })).toEqual([
      "r1",
      "r4",
    ]);
  });

  it("treats an empty mapped tag list as no tags, not as missing data", () => {
    const cleared = { ...resourceTags, r4: [] };
    expect(
      filterResourcesByTags(resources, cleared, {
        allOf: ["hard"],
        anyOf: [],
        noneOf: [],
      }).map((row) => row.id),
    ).toEqual(["r1"]);
  });
});
