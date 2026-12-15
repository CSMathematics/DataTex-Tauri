import articlePreamble from "../../templates/preambles/article.tex?raw";
import bookPreamble from "../../templates/preambles/book.tex?raw";
import standalonePreamble from "../../templates/preambles/standalone.tex?raw";
import beamerPreamble from "../../templates/preambles/beamer.tex?raw";
import localFfExercisesPreamble from "../../templates/preambles/local-ffexercises.tex?raw";

export interface PreambleTemplate {
  id: string;
  label: string;
  description: string;
  content: string;
}

/**
 * Kept in sync with `src-tauri/src/preambles.rs`. The templates contain no
 * encoding lines; the engine block below is inserted after `\documentclass`.
 */
export const BUILTIN_PREAMBLES: PreambleTemplate[] = [
  {
    id: "builtin:article",
    label: "Article (Standard)",
    description:
      "Portable article class with common math and graphics packages",
    content: articlePreamble,
  },
  {
    id: "builtin:book",
    label: "Book",
    description: "Standard book class for longer documents",
    content: bookPreamble,
  },
  {
    id: "builtin:standalone",
    label: "Standalone (TikZ/Figures)",
    description: "Minimal class for compiling figures and diagrams",
    content: standalonePreamble,
  },
  {
    id: "builtin:beamer",
    label: "Beamer (Presentation)",
    description: "For creating presentation slides",
    content: beamerPreamble,
  },
  {
    id: "builtin:local-ffexercises",
    label: "Local: FFExercises",
    description:
      "Machine-specific FFExercises setup with nimbusserif and mtpro2",
    content: localFfExercisesPreamble,
  },
];

export const isNativeEngine = (engine?: string): boolean => {
  const value = (engine ?? "").toLowerCase();
  return value.includes("xelatex") || value.includes("lualatex");
};

/** Engine-specific encoding lines for a portable preamble. */
export const enginePreambleBlock = (engine?: string): string =>
  isNativeEngine(engine)
    ? "\\usepackage{fontspec}"
    : "\\usepackage[utf8]{inputenc}\n\\usepackage[T1]{fontenc}";

/** Inserts the engine block right after the first `\documentclass` line. */
export const composePreamble = (content: string, engine?: string): string => {
  const block = enginePreambleBlock(engine);
  const trimmed = content.trimEnd();
  const newline = trimmed.indexOf("\n");
  const firstLine = newline === -1 ? trimmed : trimmed.slice(0, newline);

  if (/^\s*\\documentclass/.test(firstLine)) {
    return newline === -1
      ? `${firstLine}\n${block}`
      : `${firstLine}\n${block}${trimmed.slice(newline)}`;
  }
  return `${block}\n${trimmed}`;
};

/** Selector options for the built-in templates. */
export const builtinPreambleOptions = () =>
  BUILTIN_PREAMBLES.map((preamble) => ({
    value: preamble.id,
    label: `${preamble.label} (built-in)`,
  }));

/** The parts of a database resource that preamble selectors need. */
export interface PreambleResourceLike {
  id: string;
  path: string;
  kind: string;
  title?: string | null;
}

/** Title, then file name, then id: the label shown in preamble selectors. */
export const preambleResourceLabel = (resource: PreambleResourceLike): string =>
  resource.title || resource.path.split(/[\\/]/).pop() || resource.id;

/**
 * Options for the saved preamble resources. Duplicate ids (the same resource
 * loaded from more than one collection) are collapsed, last one winning.
 */
export const savedPreambleOptions = (
  resources: PreambleResourceLike[],
): { value: string; label: string }[] => {
  const byId = new Map<string, PreambleResourceLike>();
  for (const resource of resources) {
    if (resource.kind === "preamble") byId.set(resource.id, resource);
  }
  return Array.from(byId.values()).map((resource) => ({
    value: resource.id,
    label: preambleResourceLabel(resource),
  }));
};

/**
 * True when a selected preamble points at a saved resource that is gone, so
 * the form can warn before the compile fails. Built-in ids never go missing.
 */
export const isMissingPreamble = (
  selectedId: string | undefined,
  resources: PreambleResourceLike[],
): boolean => {
  if (!selectedId || selectedId.startsWith("builtin:")) return false;
  return !resources.some(
    (resource) => resource.kind === "preamble" && resource.id === selectedId,
  );
};

export const getPreambleContent = (
  id: string,
  engine?: string,
): string | undefined => {
  const template = BUILTIN_PREAMBLES.find((preamble) => preamble.id === id);
  return template ? composePreamble(template.content, engine) : undefined;
};

/** Engine configured in Settings > TeX Engine, for previews without a build command. */
export const currentDefaultEngine = (): string => {
  try {
    const config = JSON.parse(
      localStorage.getItem("tex-engine-config") || "{}",
    );
    return typeof config.defaultEngine === "string"
      ? config.defaultEngine
      : "pdflatex";
  } catch {
    return "pdflatex";
  }
};
