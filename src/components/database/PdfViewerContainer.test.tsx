import { describe, expect, it } from "vitest";
import i18n from "../../i18n";

/**
 * PDF Viewer screens (PdfViewerContainer, the resource inspector and the PDF
 * settings panel) must show translated text in every bundled language. Keys
 * are read from the sources: the viewer pulls in Tauri commands and pdfium
 * rendering, so rendering it in jsdom would not test translations.
 */

const SOURCES = [
  "./PdfViewerContainer.tsx",
  "./PdfPreview.tsx",
  "./ResourceInspector.tsx",
  "../../components/settings/PdfViewerSettings.tsx",
];

const sourceText = (files: string[]): string => {
  const modules = import.meta.glob<string>(
    ["./*.tsx", "../../components/settings/*.tsx"],
    { query: "?raw", import: "default", eager: true },
  );
  return files.map((file) => modules[file] ?? "").join("\n");
};

const LANGS = [
  "en",
  "el",
  "de",
  "es",
  "fr",
  "it",
  "ja",
  "pt",
  "ru",
  "zh-CN",
];

/** Pooled length of every interpolation token used across languages. */
const lengthsFor = (values: unknown[]): Map<string, number> => {
  const lengths = new Map<string, number>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const buckets = new Map<string, string>();
    for (const [, name, plural] of value.matchAll(
      /\{\{\s*(\w+)\s*(?:,\s*\w+)?\s*\}\}/g,
    )) {
      buckets.set(name, plural ?? "");
    }
    for (const [name, plural] of buckets) {
      lengths.set(name, plural.length);
    }
  }
  return lengths;
};

const flatten = (
  value: unknown,
  prefix = "",
  out = new Map<string, string>(),
) => {
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
  } else if (typeof value === "string") {
    out.set(prefix, value);
  }
  return out;
};

const bundle = (lang: string) =>
  flatten(i18n.getResourceBundle(lang, "translation"));

const baseKey = (key: string) => key.replace(/_(one|other|zero|few|many)$/, "");

const viewerKeys = (): string[] => {
  const source = sourceText(SOURCES);
  return [
    ...new Set(
      [...source.matchAll(/\bt\(\s*["']([^"']+)["']/g)].map((m) => m[1]),
    ),
  ]
    .filter(
      (key) =>
        key.startsWith("pdfViewer.") ||
        (key.startsWith("database.inspector.") &&
          !key.startsWith("database.inspector.bibliography.")) ||
        key.startsWith("settings.pdfViewer."),
    )
    .sort();
};

describe("PDF viewer i18n", () => {
  it.each(LANGS)("%s has every key the PDF viewer uses", (lang) => {
    const keys = new Set([...bundle(lang).keys()].map(baseKey));
    expect(viewerKeys().filter((key) => !keys.has(key))).toEqual([]);
  });

  it.each(LANGS)("%s uses the same interpolation placeholders as en", (lang) => {
    const reference = bundle("en");
    const target = bundle(lang);
    const problems: string[] = [];

    for (const key of viewerKeys()) {
      for (const [candidate, value] of target) {
        if (candidate !== key && baseKey(candidate) !== baseKey(key)) continue;
        const expected = lengthsFor([reference.get(candidate)]);
        const actual = lengthsFor([value]);
        for (const [name, plural] of actual) {
          if (!expected.has(name) || expected.get(name) !== plural) {
            problems.push(`${candidate}: {{${name}}} mismatch`);
          }
        }
        for (const name of expected.keys()) {
          if (!actual.has(name)) problems.push(`${candidate}: missing {{${name}}}`);
        }
      }
    }

    expect(problems).toEqual([]);
  });

  it.each(LANGS)("%s interpolates the viewer labels", async (lang) => {
    await i18n.changeLanguage(lang);
    for (const [key, values] of [
      ["pdfViewer.toolbar.pageOf", { current: 3, total: 12 }],
      [
        "pdfViewer.performance.chip",
        { page: 3, milliseconds: 87 },
      ],
      [
        "pdfViewer.errors.openFailed",
        { message: "boom" },
      ],
      [
        "pdfViewer.notifications.pageTextCopied",
        { page: 7 },
      ],
    ] as const) {
      const label = i18n.t(key, values);
      // A missing translation resolves to the key itself.
      expect(label).not.toContain(key);
      expect(label).not.toContain("{{");
      for (const value of Object.values(values)) {
        expect(label).toContain(String(value));
      }
    }
    await i18n.changeLanguage("en");
  });
});
