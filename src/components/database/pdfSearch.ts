import { invoke } from "@tauri-apps/api/core";
import { markPerf } from "../../services/perfMarks";
import { cachedPdfPageLayout, matchOffsets, normalizeSearchText } from "./pdfTextLayout";

export interface SearchMatch {
  page: number;
  firstHit: number;
  matchCount: number;
}

const BATCH_SIZE = 8;
const MAX_INDEX_CHARS = 4_000_000;

/** Owned by one open document. Keep searchable strings, not page geometry. */
export function createPdfSearchIndex(docId: string, numPages: number) {
  const index = new Map<number, string>();
  let retained = 0;

  return async (
    needle: string,
    cancelled: () => boolean,
    publish: (results: SearchMatch[], progress: number | null) => void,
  ) => {
    markPerf("pdf:search-start");
    const matches: SearchMatch[] = [];
    let hits = 0;
    let lastUpdate = performance.now();
    let lastYield = lastUpdate;
    for (let start = 1; start <= numPages; start += BATCH_SIZE) {
      if (cancelled()) return;
      const end = Math.min(numPages, start + BATCH_SIZE - 1);
      const missing: number[] = [];
      const batch = new Map<number, string>();
      for (let page = start; page <= end; page++) {
        if (index.has(page)) continue;
        const layout = cachedPdfPageLayout(docId, page);
        const ready = layout && await layout.catch(() => null);
        if (cancelled()) return;
        if (ready) batch.set(page, normalizeSearchText(ready.text));
        else missing.push(page);
      }

      if (missing.length) {
        markPerf("pdf:text-batch", { count: missing.length });
        const texts = await invoke<(string | null)[]>("pdfium_extract_text_batch_cmd", {
          docId, pageNumbers: missing,
        }).catch(() => []);
        if (cancelled()) return;
        texts.forEach((text, i) => {
          if (text !== null) batch.set(missing[i], normalizeSearchText(text));
        });
      }

      for (let page = start; page <= end; page++) {
        const text = index.get(page) ?? batch.get(page);
        if (text === undefined) continue;
        if (!index.has(page) && retained + text.length <= MAX_INDEX_CHARS) {
          index.set(page, text);
          retained += text.length;
        }
        let matchCount = 0;
        for (const _ of matchOffsets(text, needle)) matchCount++;
        if (matchCount) {
          matches.push({ page, firstHit: hits, matchCount });
          hits += matchCount;
        }
      }
      const now = performance.now();
      if (end < numPages && now - lastUpdate >= 50) {
        publish(matches.slice(), end);
        lastUpdate = now;
      }
      // Even a fully cached scan must yield to the next input/scroll event.
      if (end < numPages && now - lastYield >= 8) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        lastYield = performance.now();
      }
    }
    if (cancelled()) return;
    publish(matches, null);
    markPerf("pdf:search-end", { pages: matches.length, hits });
  };
}
