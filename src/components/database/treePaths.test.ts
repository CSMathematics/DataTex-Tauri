import { describe, expect, it } from "vitest";

import {
  buildNewItemPath,
  creationTargetPath,
  findCollectionNameForPath,
  isPathInside,
  normalizeTreePath,
  validateItemName,
} from "./treePaths";

const collections = [
  { name: "Book", path: "/home/user/Book" },
  { name: "Sub", path: "/home/user/Book/sub" },
  { name: "NoPath", path: "" },
];

describe("normalizeTreePath", () => {
  it("turns Windows separators into tree separators", () => {
    expect(normalizeTreePath("C:\\Users\\me\\Book\\main.tex")).toBe(
      "C:/Users/me/Book/main.tex",
    );
  });

  it("drops trailing separators so a folder and its children compare sanely", () => {
    expect(normalizeTreePath("/home/user/Book/")).toBe("/home/user/Book");
  });

  it("treats null and undefined as an empty path", () => {
    expect(normalizeTreePath(null)).toBe("");
    expect(normalizeTreePath(undefined)).toBe("");
  });
});

describe("isPathInside", () => {
  it("accepts the folder itself", () => {
    expect(isPathInside("/a/b", "/a/b")).toBe(true);
  });

  it("accepts descendants across separator styles", () => {
    expect(isPathInside("/a/b", "/a/b/c/d.tex")).toBe(true);
    expect(isPathInside("C:\\a\\b", "C:/a/b/c.tex")).toBe(true);
  });

  it("does not treat a sibling with a shared prefix as a child", () => {
    expect(isPathInside("/a/b", "/a/bc/d.tex")).toBe(false);
  });

  it("never reports anything as inside an empty path", () => {
    expect(isPathInside("", "/a/b")).toBe(false);
  });
});

describe("findCollectionNameForPath", () => {
  it("resolves a nested resource to its owning collection", () => {
    // Regression: the tree used to pass the folder *label* ("figures") as the
    // collection name, so creating inside a subfolder either did nothing or
    // wrote into a collection that happened to share that name.
    expect(
      findCollectionNameForPath(collections, "/home/user/Book/figures/a.svg"),
    ).toBe("Book");
  });

  it("prefers the deepest matching root", () => {
    expect(
      findCollectionNameForPath(collections, "/home/user/Book/sub/x.tex"),
    ).toBe("Sub");
  });

  it("matches the collection root itself", () => {
    expect(findCollectionNameForPath(collections, "/home/user/Book")).toBe(
      "Book",
    );
  });

  it("ignores collections without a physical path", () => {
    expect(
      findCollectionNameForPath(collections, "/home/user/Other/x.tex"),
    ).toBe("");
  });
});

describe("creationTargetPath", () => {
  it("creates inside a folder node", () => {
    expect(creationTargetPath("/book/figures", true)).toBe("/book/figures");
  });

  it("creates next to a file node", () => {
    expect(creationTargetPath("/book/figures/a.tex", false)).toBe(
      "/book/figures",
    );
  });

  it("handles Windows paths", () => {
    expect(creationTargetPath("C:\\book\\a.tex", false)).toBe("C:\\book");
  });
});

describe("validateItemName", () => {
  it("rejects empty and whitespace-only names", () => {
    // Regression: "" used to pass, and the file branch turned it into ".tex".
    expect(validateItemName("")).toBe("required");
    expect(validateItemName("   ")).toBe("required");
  });

  it("rejects separators that would create nested paths", () => {
    expect(validateItemName("a/b")).toBe("separator");
    expect(validateItemName("a\\b")).toBe("separator");
  });

  it("accepts ordinary names", () => {
    expect(validateItemName(" chapter-1 ")).toBeNull();
    expect(validateItemName("figures")).toBeNull();
  });
});

describe("buildNewItemPath", () => {
  it("appends the LaTeX extension to a file without one", () => {
    expect(buildNewItemPath("/book/chapters", "intro", "file")).toBe(
      "/book/chapters/intro.tex",
    );
  });

  it("keeps an explicit extension", () => {
    expect(buildNewItemPath("/book", "refs.bib", "file")).toBe(
      "/book/refs.bib",
    );
  });

  it("never adds an extension to a folder", () => {
    expect(buildNewItemPath("/book", "figures", "folder")).toBe(
      "/book/figures",
    );
  });

  it("keeps the separator style of the parent", () => {
    expect(buildNewItemPath("C:\\book\\chapters", "intro", "file")).toBe(
      "C:\\book\\chapters\\intro.tex",
    );
  });

  it("does not double a trailing separator", () => {
    expect(buildNewItemPath("/book/", "intro", "file")).toBe("/book/intro.tex");
  });
});
