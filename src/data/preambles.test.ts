import { describe, expect, it } from "vitest";
import {
  composePreamble,
  getPreambleContent,
  isNativeEngine,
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
    expect(result.indexOf("inputenc")).toBeLessThan(
      result.indexOf("amsmath"),
    );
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
