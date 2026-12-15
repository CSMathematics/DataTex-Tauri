import { describe, expect, it } from "vitest";

import {
  documentClassCount,
  firstPreambleError,
  validatePreamble,
  type PreambleIssueCode,
} from "./preambleValidation";

const codes = (content: string): PreambleIssueCode[] =>
  validatePreamble(content).map((issue) => issue.code);

const VALID = String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
Hello.
\end{document}
`;

// A real preamble stops before \begin{document}; the checks only care about
// the lines that make such a file compilable.
const VALID_PREAMBLE = String.raw`\documentclass{article}
\usepackage{amsmath}
\newcommand{\R}{\mathbb{R}}
`;

describe("documentClassCount", () => {
  it("counts \\documentclass occurrences", () => {
    expect(documentClassCount(VALID_PREAMBLE)).toBe(1);
    expect(documentClassCount(String.raw`\documentclass{book}`)).toBe(1);
    expect(documentClassCount("")).toBe(0);
  });

  it("counts commented-out classes too", () => {
    const content = String.raw`% \documentclass{article}
\documentclass{book}
`;
    expect(documentClassCount(content)).toBe(2);
  });

  it("does not count similar commands", () => {
    expect(documentClassCount(String.raw`\documentclassX{article}`)).toBe(0);
    expect(documentClassCount(String.raw`\documentstyles`)).toBe(0);
  });
});

describe("validatePreamble", () => {
  it("accepts a complete preamble without issues", () => {
    expect(validatePreamble(String.raw`\documentclass{article}
\usepackage{amsmath}
`)).toEqual([]);
  });

  it("flags whitespace-only content as empty and missing a class", () => {
    expect(codes("   \n\t\n")).toEqual(["empty", "missing-class"]);
  });

  it("flags a missing \\documentclass as an error", () => {
    const issues = validatePreamble(String.raw`\usepackage{amsmath}`);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      code: "missing-class",
      severity: "error",
    });
  });

  it("flags multiple document classes", () => {
    const issues = validatePreamble(String.raw`\documentclass{article}
\documentclass{book}
`);
    expect(issues.map((issue) => issue.code)).toEqual(["multiple-classes"]);
    expect(issues[0].severity).toBe("error");
  });

  it("flags a document body", () => {
    expect(codes(VALID)).toEqual(["document-begin", "document-end"]);
  });

  it("tolerates whitespace between the command and the brace", () => {
    expect(
      codes(String.raw`\documentclass{article}
\begin {document}
x
`),
    ).toEqual(["document-begin"]);
  });

  it("reports the empty warning before the class error", () => {
    expect(validatePreamble("")[0]).toMatchObject({
      code: "empty",
      severity: "warning",
    });
  });
});

describe("firstPreambleError", () => {
  it("returns null for a valid preamble", () => {
    expect(firstPreambleError(String.raw`\documentclass{article}`)).toBeNull();
  });

  it("skips warnings and returns the class error for blank content", () => {
    const issues = validatePreamble(" ");
    expect(issues[0]).toMatchObject({ code: "empty", severity: "warning" });
    expect(firstPreambleError(" ")?.code).toBe("missing-class");
  });

  it("returns the first error, skipping warnings", () => {
    const error = firstPreambleError("");
    expect(error?.code).toBe("missing-class");
    expect(error?.severity).toBe("error");
  });
});
