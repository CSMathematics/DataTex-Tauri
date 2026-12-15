import { uncommentLatex } from "../../data/preambles";

/**
 * Lightweight, synchronous checks for preamble text.
 *
 * A preamble is everything before `\begin{document}`. The checks below catch
 * the mistakes that make a preamble impossible to compile on its own without
 * pretending to be a full LaTeX parser. UI code translates `code`; the
 * `message` is an English fallback for logs and tests.
 */

export type PreambleIssueCode =
  | "empty"
  | "document-begin"
  | "document-end"
  | "missing-class"
  | "multiple-classes";

export interface PreambleIssue {
  code: PreambleIssueCode;
  severity: "error" | "warning";
  message: string;
}

export const documentClassCount = (content: string): number =>
  uncommentLatex(content).match(/\\documentclass(?![A-Za-z])/g)?.length ?? 0;

export const validatePreamble = (content: string): PreambleIssue[] => {
  const issues: PreambleIssue[] = [];

  if (content.trim().length === 0) {
    issues.push({
      code: "empty",
      severity: "warning",
      message: "This preamble is empty.",
    });
  }
  const source = uncommentLatex(content);
  if (/\\begin[ \t]*\{document\}/.test(source)) {
    issues.push({
      code: "document-begin",
      severity: "error",
      message:
        "Remove \\begin{document} and the document body. A preamble stops before it.",
    });
  }
  if (/\\end[ \t]*\{document\}/.test(source)) {
    issues.push({
      code: "document-end",
      severity: "error",
      message: "Remove \\end{document}. A preamble has no document body.",
    });
  }

  const classes = documentClassCount(content);
  if (classes === 0) {
    issues.push({
      code: "missing-class",
      severity: "error",
      message: "Add one \\documentclass line.",
    });
  } else if (classes > 1) {
    issues.push({
      code: "multiple-classes",
      severity: "error",
      message: "Keep exactly one \\documentclass line.",
    });
  }

  return issues;
};

export const firstPreambleError = (content: string): PreambleIssue | null =>
  validatePreamble(content).find((issue) => issue.severity === "error") ?? null;
