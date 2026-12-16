import { invoke } from "@tauri-apps/api/core";
import { markPerf } from "../../services/perfMarks";

export interface PdfiumPageTextChar {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfiumPageTextResponse {
  docId: string;
  pageNumber: number;
  text: string;
  chars?: PdfiumPageTextChar[];
}

export interface PdfTextLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MAX_CACHED_LAYOUTS = 24;
const layoutPromises = new Map<string, Promise<PdfiumPageTextResponse>>();

export const clearPdfPageLayoutCache = (docId: string) => {
  for (const key of layoutPromises.keys()) {
    if (key.startsWith(`${docId}:`)) layoutPromises.delete(key);
  }
};

export const cachedPdfPageLayout = (docId: string, pageNumber: number) =>
  layoutPromises.get(`${docId}:${pageNumber}`);

export const fetchPdfPageLayout = (
  docId: string,
  pageNumber: number,
): Promise<PdfiumPageTextResponse> => {
  const key = `${docId}:${pageNumber}`;
  const cached = layoutPromises.get(key);
  if (cached) {
    layoutPromises.delete(key);
    layoutPromises.set(key, cached);
    return cached;
  }
  if (layoutPromises.size >= MAX_CACHED_LAYOUTS) {
    const oldest = layoutPromises.keys().next().value;
    if (oldest !== undefined) layoutPromises.delete(oldest);
  }
  const promise = invoke<PdfiumPageTextResponse>(
    "pdfium_extract_page_text_cmd",
    { docId, pageNumber },
  ).then((response) => {
    if (import.meta.env.VITE_PERF_PROBE === "1") {
      markPerf("pdf:layout", { pageNumber, chars: response.chars?.length ?? 0 });
    }
    if (!response.chars) return { ...response, chars: [] };
    return response;
  });
  layoutPromises.set(key, promise);
  // Failed requests must not poison the cache.
  promise.catch(() => {
    if (layoutPromises.get(key) === promise) layoutPromises.delete(key);
  });
  return promise;
};

/** Text built from the character list, aligned with character indexes. */
export const charsToText = (chars: PdfiumPageTextChar[]) =>
  chars.map((character) => character.text).join("");

const sameLine = (previous: PdfTextLine, character: PdfiumPageTextChar) => {
  const height = Math.max(previous.height, character.height);
  return Math.abs(character.y + character.height / 2 - previous.y - previous.height / 2) <= height * 0.6 &&
    character.x - (previous.x + previous.width) <= height * 2 &&
    previous.x - (character.x + character.width) <= height * 2;
};

/** Groups characters that share a baseline into selectable line runs. */
export const buildTextLines = (
  chars: PdfiumPageTextChar[],
): PdfTextLine[] => {
  const lines: PdfTextLine[] = [];
  for (const character of chars) {
    const previous = lines[lines.length - 1];
    if (previous && sameLine(previous, character)) {
      const right = Math.max(
        previous.x + previous.width,
        character.x + character.width,
      );
      const top = Math.min(previous.y, character.y);
      const bottom = Math.max(
        previous.y + previous.height,
        character.y + character.height,
      );
      if (character.x - previous.x - previous.width > character.height * 0.25 &&
          !previous.text.endsWith(" ") && character.text !== " ") previous.text += " ";
      previous.text += character.text;
      previous.x = Math.min(previous.x, character.x);
      previous.y = top;
      previous.height = bottom - top;
      previous.width = right - previous.x;
    } else {
      lines.push({ ...character });
    }
  }
  return lines;
};

// Fold final sigma too: JS lowercases whole words and individual glyphs
// differently. Decomposition keeps ligatures and combining marks searchable.
export const normalizeSearchText = (text: string) =>
  text.normalize("NFKD").toLowerCase().replace(/ς/g, "σ").replace(/\s+/g, " ").trim();

/** Non-overlapping matches in normalized text, shared by index and overlay. */
export function* matchOffsets(text: string, needle: string) {
  if (!needle) return;
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
    yield at;
  }
}

/** One occurrence can cover several lines. Map UTF-16 offsets to glyphs
 * once, rather than rescanning from the first character for every hit. */
export const findTextMatches = (
  chars: PdfiumPageTextChar[],
  pageWidth: number,
  pageHeight: number,
  query: string,
  text = charsToText(chars),
): NormalizedRect[][] => {
  const needle = normalizeSearchText(query);
  if (!needle || chars.length === 0 || pageWidth <= 0 || pageHeight <= 0) {
    return [];
  }
  const haystack = normalizeSearchText(text);
  if (!haystack.includes(needle)) return [];
  // PDFium's text stream contains whitespace without corresponding boxes.
  const glyphs = new Int32Array(haystack.length).fill(-1);
  let cursor = 0;
  for (let i = 0; i < chars.length && cursor < haystack.length; i++) {
    const glyph = normalizeSearchText(chars[i].text);
    if (!glyph) continue;
    if (haystack[cursor] === " ") cursor++;
    if (!haystack.startsWith(glyph, cursor)) {
      // Symbols with missing/zero bounds appear in text but not chars.
      // Limit recovery to a short lookahead so a stray box cannot skip
      // ahead to a distant occurrence of the same symbol.
      const gap = haystack.slice(cursor, cursor + 16 + glyph.length).indexOf(glyph);
      if (gap < 0) continue;
      cursor += gap;
    }
    glyphs.fill(i, cursor, cursor + glyph.length);
    cursor += glyph.length;
  }
  const matches: NormalizedRect[][] = [];
  for (const at of matchOffsets(haystack, needle)) {
    const first = glyphs[at];
    const last = glyphs[at + needle.length - 1];
    const lines = first >= 0 && last >= first ? buildTextLines(chars.slice(first, last + 1)) : [];
    matches.push(lines.map((line) => normalizeTextLine(line, pageWidth, pageHeight, 0)));
  }
  return matches;
};

// Navigation and the visible overlay use the same immutable layout. Retain
// just the last query per layout, and let its eviction release the geometry.
const lastMatches = new WeakMap<PdfiumPageTextResponse, {
  query: string;
  width: number;
  height: number;
  matches: NormalizedRect[][];
}>();

export function pageTextMatches(
  layout: PdfiumPageTextResponse, width: number, height: number, query: string,
) {
  const cached = lastMatches.get(layout);
  if (cached?.query === query && cached.width === width && cached.height === height) {
    return cached.matches;
  }
  const matches = findTextMatches(layout.chars ?? [], width, height, query, layout.text);
  lastMatches.set(layout, { query, width, height, matches });
  return matches;
}

export const findMatchRects = (...args: Parameters<typeof findTextMatches>) =>
  findTextMatches(...args).flat();

export function rotatePagePoint(
  { x, y }: { x: number; y: number },
  { width, height }: { width: number; height: number },
  rotation: number,
) {
  switch (((rotation % 360) + 360) % 360) {
    case 90: return { x: height - y, y: x };
    case 180: return { x: width - x, y: height - y };
    case 270: return { x: y, y: width - x };
    default: return { x, y };
  }
}

/** Converts a rectangle normalized to the unrotated page into the rotated view. */
export const rotateNormalizedRect = (
  rect: NormalizedRect,
  rotation: number,
): NormalizedRect => {
  const normalized = ((rotation % 360) + 360) % 360;
  if (normalized === 90) {
    return {
      x: 1 - (rect.y + rect.height),
      y: rect.x,
      width: rect.height,
      height: rect.width,
    };
  }
  if (normalized === 180) {
    return {
      x: 1 - (rect.x + rect.width),
      y: 1 - (rect.y + rect.height),
      width: rect.width,
      height: rect.height,
    };
  }
  if (normalized === 270) {
    return {
      x: rect.y,
      y: 1 - (rect.x + rect.width),
      width: rect.height,
      height: rect.width,
    };
  }
  return rect;
};

/** Maps a line box from points to percentages of the rendered page. */
export const normalizeTextLine = (
  line: PdfTextLine,
  pageWidth: number,
  pageHeight: number,
  rotation: number,
): NormalizedRect => {
  const rect = rotateNormalizedRect(
    {
      x: line.x / pageWidth,
      y: line.y / pageHeight,
      width: line.width / pageWidth,
      height: line.height / pageHeight,
    },
    rotation,
  );
  return rect;
};

/** Centers of every match in PDF points, origin top-left. */
export const findMatchCenters = (
  chars: PdfiumPageTextChar[],
  pageWidth: number,
  pageHeight: number,
  query: string,
): Array<{ x: number; y: number }> =>
  findTextMatches(chars, pageWidth, pageHeight, query).flatMap(([rect]) => rect ? [{
    x: (rect.x + rect.width / 2) * pageWidth,
    y: (rect.y + rect.height / 2) * pageHeight,
  }] : []);

/** Parses stored annotation rects (points) into rotated normalized rects. */
export const parseAnnotationRects = (
  value: unknown,
  pageWidth: number,
  pageHeight: number,
  rotation: number,
): NormalizedRect[] => {
  if (!Array.isArray(value) || pageWidth <= 0 || pageHeight <= 0) return [];
  const rects: NormalizedRect[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const x = Number(record.x);
    const y = Number(record.y);
    const width = Number(record.width);
    const height = Number(record.height);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width <= 0 ||
      height <= 0
    ) {
      continue;
    }
    rects.push(
      rotateNormalizedRect(
        {
          x: x / pageWidth,
          y: y / pageHeight,
          width: width / pageWidth,
          height: height / pageHeight,
        },
        rotation,
      ),
    );
  }
  return rects;
};
