import { describe, expect, it } from "vitest";
import i18n from "../../i18n";

/**
 * Every string DatabaseView shows is translated, so every key it asks for has
 * to exist in every bundled language. The test reads the component source
 * instead of rendering it: the table pulls in Monaco, Tauri and the database
 * store, none of which are meaningful here.
 */

const componentSource = (file: string): string =>
  import.meta.glob<string>("./*.tsx", {
    query: "?raw",
    import: "default",
    eager: true,
  })[`./${file}`];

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

const localeKeys = (locale: string): Set<string> => {
  const resources = i18n.getResourceBundle(locale, "translation") as Record<
    string,
    unknown
  >;
  const keys = new Set<string>();
  const walk = (value: unknown, prefix: string) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [key, child] of Object.entries(value)) {
        walk(child, prefix ? `${prefix}.${key}` : key);
      }
      return;
    }
    keys.add(prefix);
  };
  walk(resources, "");
  return keys;
};

/** Literal t("...") keys in the component source. */
const staticKeys = (file: string, keys: Set<string>): string[] => {
  const source = componentSource(file);
  return [
    ...new Set(
      [...source.matchAll(/\bt\(\s*["']([^"']+)["'](,\s*\{\s*count\s*:)?/g)].flatMap(
        // i18next resolves counted messages to localized plural forms.
        ([, key, counted]) => counted && !keys.has(key) ? [`${key}_one`, `${key}_other`] : [key],
      ),
    ),
  ].filter((key) => key.includes("."));
};

/** Column keys come from the schema, not from a literal in the component. */
const columnKeys = (): string[] => {
  const source =
    import.meta.glob<string>("../../config/columnConfig.ts", {
      query: "?raw",
      import: "default",
      eager: true,
    })["../../config/columnConfig.ts"];
  return [
    ...new Set(
      [...source.matchAll(/\{\s*key:\s*"([A-Za-z0-9_]+)"/g)].map(
        (m) => `database.columns.${m[1]}`,
      ),
    ),
  ];
};

const requiredKeys = (keys: Set<string>) => [
  ...new Set([
    ...staticKeys("DatabaseView.tsx", keys),
    ...columnKeys(),
    // Labels for the rows in the kind select.
    "database.table.kinds.all",
    "database.table.kinds.file",
    "database.table.kinds.bibliography",
    "database.table.kinds.package",
    "database.table.kinds.class",
    "database.table.kinds.dtx",
    "database.table.kinds.ins",
  ]),
];

describe("DatabaseView i18n", () => {
  it.each(LANGS)("%s has every key DatabaseView uses", (lang) => {
    const keys = localeKeys(lang);
    expect(requiredKeys(keys).filter((key) => !keys.has(key))).toEqual([]);
  });
});
