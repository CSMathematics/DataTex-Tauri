import { describe, expect, it } from "vitest";
import { stripCustomTags } from "./DynamicMetadataEditor";

describe("stripCustomTags", () => {
  it("removes customTags from a metadata snapshot without mutating it", () => {
    const source = { title: "Notes", customTags: ["Algebra"], difficulty: 3 };

    const result = stripCustomTags(source);

    expect(result).toEqual({ title: "Notes", difficulty: 3 });
    expect(result).not.toBe(source);
    expect(source.customTags).toEqual(["Algebra"]);
  });

  it("returns the same value when customTags is absent or input is not an object", () => {
    const source = { title: "Notes" };
    expect(stripCustomTags(source)).toBe(source);
    expect(stripCustomTags(null)).toBeNull();
    expect(stripCustomTags(["a"])).toEqual(["a"]);
  });
});
