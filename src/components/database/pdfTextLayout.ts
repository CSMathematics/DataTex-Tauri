import { invoke } from "@tauri-apps/api/core";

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

const MAX_CACHED_LAYOUTS = 300;
const layoutPromises = new Map<string, Promise<PdfiumPageTextResponse>>();

export const clearPdfPageLayoutCache = () => {
  layoutPromises.clear();
};

export const fetchPdfPageLayout = (
  docId: string,
  pageNumber: number,
): Promise<PdfiumPageTextResponse> => {
  const key = `${docId}:${pageNumber}`;
  const cached = layoutPromises.get(key);
  if (cached) return cached;
  if (layoutPromises.size >= MAX_CACHED_LAYOUTS) {
    const oldest = layoutPromises.keys().next().value;
    if (oldest !== undefined) layoutPromises.delete(oldest);
  }
  const promise = invoke<PdfiumPageTextResponse>(
    "pdfium_extract_page_text_cmd",
    { docId, pageNumber },
  ).then((response) => {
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

/** Groups characters that share a baseline into selectable line runs. */
export const buildTextLines = (
  chars: PdfiumPageTextChar[],
): PdfTextLine[] => {
  const lines: Array<PdfTextLine & { _lastCharBottom: number }> = [];
  for (const character of chars) {
    const centerY = character.y + character.height / 2;
    const previous = lines[lines.length - 1];
    const sameLine =
      previous &&
      Math.abs(centerY - (previous.y + previous.height / 2)) <=
        Math.max(previous.height, character.height) * 0.6;
    if (sameLine) {
      const right = Math.max(
        previous.x + previous.width,
        character.x + character.width,
      );
      const top = Math.min(previous.y, character.y);
      const bottom = Math.max(
        previous.y + previous.height,
        character.y + character.height,
      );
      previous.text += character.text;
      previous.x = Math.min(previous.x, character.x);
      previous.y = top;
      previous.height = bottom - top;
      previous.width = right - previous.x;
    } else {
      lines.push({
        text: character.text,
        x: character.x,
        y: character.y,
        width: character.width,
        height: character.height,
        _lastCharBottom: character.y + character.height,
      });
    }
  }
  return lines.map(({ _lastCharBottom: _unused, ...line }) => line);
};

/** Finds all occurrences of `query` and returns one rect per occurrence. */
export const findMatchRects = (
  chars: PdfiumPageTextChar[],
  pageWidth: number,
  pageHeight: number,
  query: string,
): NormalizedRect[] => {
  const needle = query.trim().toLowerCase();
  if (!needle || chars.length === 0 || pageWidth <= 0 || pageHeight <= 0) {
    return [];
  }
  const offsets: number[] = [];
  let haystack = "";
  for (const character of chars) {
    offsets.push(haystack.length);
    haystack += character.text.toLowerCase();
  }

  const rects: NormalizedRect[] = [];
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    const end = index + needle.length;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (let charIndex = 0; charIndex < chars.length; charIndex += 1) {
      const start = offsets[charIndex];
      const charLength = chars[charIndex].text.length;
      if (start + charLength <= index) continue;
      if (start >= end) break;
      const character = chars[charIndex];
      left = Math.min(left, character.x);
      top = Math.min(top, character.y);
      right = Math.max(right, character.x + character.width);
      bottom = Math.max(bottom, character.y + character.height);
    }
    if (Number.isFinite(left)) {
      rects.push({
        x: left / pageWidth,
        y: top / pageHeight,
        width: (right - left) / pageWidth,
        height: (bottom - top) / pageHeight,
      });
    }
    index = haystack.indexOf(needle, Math.max(index + 1, end));
  }
  return rects;
};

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
  findMatchRects(chars, pageWidth, pageHeight, query).map((rect) => ({
    x: (rect.x + rect.width / 2) * pageWidth,
    y: (rect.y + rect.height / 2) * pageHeight,
  }));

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
