import { afterEach, describe, expect, it } from "vitest";
import {
  builtinPreambleOptions,
  composePreamble,
  currentDefaultEngine,
  getPreambleContent,
  isMissingPreamble,
  isNativeEngine,
  savedPreambleOptions,
} from "./preambles";

describe("composePreamble", () => {
  it("adds inputenc and fontenc for pdflatex after the class line", () => {
    const result = composePreamble(
      "\\documentclass{article}\n\\usepackage{amsmath}\n",
      "pdflatex",
    );

    expect(result.startsWith("\\documentclass{article}\n")).toBe(true);
    expect(result).toContain("\\usepackage[utf8]{inputenc}");
    expect(result).toContain("\\usepackage[T1]{fontenc}");
    expect(result.indexOf("inputenc")).toBeLessThan(result.indexOf("amsmath"));
  });

  it("uses fontspec and no inputenc for xelatex and lualatex", () => {
    for (const engine of ["xelatex", "lualatex", "/usr/bin/xelatex"]) {
      const result = composePreamble("\\documentclass{article}\n", engine);
      expect(result).toContain("\\usepackage{fontspec}");
      expect(result).not.toContain("inputenc");
      expect(result).not.toContain("fontenc");
    }
  });

  it("puts the engine block before content without a documentclass", () => {
    const result = composePreamble("\\usepackage{amsmath}", "pdflatex");
    expect(result.startsWith("\\usepackage[utf8]{inputenc}")).toBe(true);
  });
});

describe("getPreambleContent", () => {
  it("composes a built-in template", () => {
    const result = getPreambleContent("builtin:article", "xelatex");
    expect(result).toContain("\\documentclass");
    expect(result).toContain("fontspec");
  });

  it("returns undefined for an unknown template", () => {
    expect(getPreambleContent("builtin:missing", "pdflatex")).toBeUndefined();
  });
});

describe("isNativeEngine", () => {
  it("matches visible names and full paths", () => {
    expect(isNativeEngine("xelatex")).toBe(true);
    expect(isNativeEngine("/opt/tex/lualatex")).toBe(true);
    expect(isNativeEngine("pdflatex")).toBe(false);
    expect(isNativeEngine(undefined)).toBe(false);
  });
});

describe("savedPreambleOptions", () => {
  it("keeps only preamble resources and labels them title, file name, then id", () => {
    const options = savedPreambleOptions([
      { id: "a", path: "/tex/title.tex", kind: "preamble", title: "Thesis" },
      { id: "b", path: "C:\\tex\\book.tex", kind: "preamble", title: "" },
      { id: "c", path: "/tex/plain.tex", kind: "preamble", title: null },
      { id: "d", path: "/tex/figure.tex", kind: "figure" },
    ]);

    expect(options).toEqual([
      { value: "a", label: "Thesis" },
      { value: "b", label: "book.tex" },
      { value: "c", label: "plain.tex" },
    ]);
  });

  it("collapses a resource loaded twice, keeping the last copy", () => {
    const options = savedPreambleOptions([
      { id: "a", path: "/old.tex", kind: "preamble", title: "Old" },
      { id: "a", path: "/new.tex", kind: "preamble", title: "New" },
    ]);

    expect(options).toEqual([{ value: "a", label: "New" }]);
  });

  it("returns no options when nothing is saved", () => {
    expect(savedPreambleOptions([])).toEqual([]);
  });
});

describe("isMissingPreamble", () => {
  const saved = [{ id: "saved", path: "/preamble.tex", kind: "preamble" }];

  it("matches a saved preamble", () => {
    expect(isMissingPreamble("saved", saved)).toBe(false);
  });

  it("flags a selection whose resource was deleted", () => {
    expect(isMissingPreamble("deleted", saved)).toBe(true);
    expect(isMissingPreamble("deleted", [])).toBe(true);
  });

  it("never flags built-in or unset selections", () => {
    expect(isMissingPreamble(undefined, [])).toBe(false);
    expect(isMissingPreamble("builtin:article", [])).toBe(false);
  });

  it("does not count a resource of another kind as a preamble", () => {
    expect(
      isMissingPreamble("figure-id", [
        { id: "figure-id", path: "/figure.tex", kind: "figure" },
      ]),
    ).toBe(true);
  });
});

describe("builtinPreambleOptions", () => {
  it("offers every built-in template with a built-in mark", () => {
    const options = builtinPreambleOptions();

    expect(options).toContainEqual({
      value: "builtin:article",
      label: "Article (Standard) (built-in)",
    });
    expect(options.every((option) => option.value.startsWith("builtin:"))).toBe(
      true,
    );
  });
});

describe("currentDefaultEngine", () => {
  afterEach(() => localStorage.clear());

  it("defaults to pdflatex without a stored configuration", () => {
    localStorage.clear();
    expect(currentDefaultEngine()).toBe("pdflatex");
  });

  it("reads the engine saved in Settings", () => {
    localStorage.setItem(
      "tex-engine-config",
      JSON.stringify({ defaultEngine: "xelatex" }),
    );
    expect(currentDefaultEngine()).toBe("xelatex");
  });

  it("falls back to pdflatex when the stored configuration is invalid", () => {
    localStorage.setItem("tex-engine-config", "{not json");
    expect(currentDefaultEngine()).toBe("pdflatex");
  });
});
