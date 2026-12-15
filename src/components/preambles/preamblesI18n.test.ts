import { describe, expect, it } from "vitest";
import i18n from "../../i18n";
import { BUILTIN_PREAMBLES } from "../../data/preambles";

/**
 * The preamble library ships complete translations for English and Greek.
 * The other bundled languages fall back to each `t()` call's `defaultValue`,
 * so they are covered by the components themselves, not by this test.
 *
 * Like the DatabaseView check, this reads the sources rather than rendering
 * them: the workspace mounts Monaco, Tauri and the database store.
 */

const sources = import.meta.glob<string>(["./*.tsx", "./usePreamble*.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Literal t("...") keys in every component of this directory. */
const staticKeys = (): string[] => {
  const keys = new Set<string>();
  for (const source of Object.values(sources)) {
    for (const match of source.matchAll(/\bt\(\s*["']([^"']+)["']/g)) {
      if (match[1].includes(".")) keys.add(match[1]);
    }
  }
  return [...keys];
};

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

const requiredKeys = () => [
  ...new Set([
    ...staticKeys(),
    ...BUILTIN_PREAMBLES.flatMap(({ id }) => {
      const key = `preambles.templates.${id.slice("builtin:".length)}`;
      return [`${key}.label`, `${key}.description`];
    }),
    ...["document-begin", "document-end", "missing-class", "multiple-classes"].map((key) => `preambles.validation.${key}`),
    // The library is opened from Compilation settings too.
    "settings.compilation.preamble.manage",
  ]),
];

describe("preamble library i18n", () => {
  it("collects the components' keys", () => {
    const keys = staticKeys();
    expect(keys).toContain("preambles.title");
    expect(keys.every((key) => !key.endsWith("."))).toBe(true);
  });

  it.each(["en", "el"])("%s has every key the library uses", (lang) => {
    const keys = localeKeys(lang);
    expect(requiredKeys().filter((key) => !keys.has(key))).toEqual([]);
  });

  it("keeps the translations non-empty", () => {
    for (const lang of ["en", "el"]) {
      const bundle = i18n.getResourceBundle(lang, "translation") as Record<
        string,
        unknown
      >;
      const preambles = bundle.preambles as Record<string, unknown>;
      expect(preambles).toBeTruthy();
      for (const key of requiredKeys()) {
        const value = i18n.getResource(lang, "translation", key);
        expect(typeof value, `${lang}: ${key}`).toBe("string");
        expect(value.trim().length, `${lang}: ${key}`).toBeGreaterThan(0);
      }
    }
  });
});
