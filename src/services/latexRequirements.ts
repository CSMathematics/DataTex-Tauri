/**
 * Files that LaTeX needs for a source: the document class, the packages and
 * the language files of babel. Paths are local includes and are skipped.
 */
export const requiredLatexFiles = (sources: string[]): string[] => {
  const files = new Set<string>();

  for (const source of sources) {
    for (const match of source.matchAll(
      /\\documentclass(?:\[[^\]]*\])?\{([^}]*)\}/g,
    )) {
      for (const name of match[1].split(",")) {
        const value = name.trim();
        if (value && !/[/\\]/.test(value)) files.add(`${value}.cls`);
      }
    }

    for (const match of source.matchAll(
      /\\usepackage(?:\[([^\]]*)\])?\{([^}]*)\}/g,
    )) {
      const options = match[1] ?? "";
      for (const name of match[2].split(",")) {
        const value = name.trim();
        if (!value || /[/\\]/.test(value)) continue;
        files.add(`${value}.sty`);
        if (value === "babel" && options) {
          for (const option of options.split(",")) {
            const language = option.trim();
            if (!language || language.includes("=")) continue;
            files.add(`babel-${language}.ldf`);
          }
        }
      }
    }
  }

  return [...files];
};

/** `enumitem.sty` -> `enumitem` for a readable warning. */
export const packageLabel = (file: string): string =>
  file.replace(/\.(?:sty|cls|ldf)$/i, "");
