import { describe, expect, it } from "vitest";
import {
  buildTextLines,
  charsToText,
  findMatchCenters,
  findMatchRects,
  findTextMatches,
  normalizeSearchText,
  rotatePagePoint,
  parseAnnotationRects,
  rotateNormalizedRect,
  type PdfiumPageTextChar,
} from "./pdfTextLayout";

const textChars = (text: string): PdfiumPageTextChar[] =>
  [...text].map((character, index) => ({
    text: character,
    x: index * 6,
    y: 10,
    width: 5,
    height: 10,
  }));

describe("pdfTextLayout", () => {
  it("builds text aligned with the character list", () => {
    const chars = textChars("hello");
    expect(charsToText(chars)).toBe("hello");
  });

  it("groups a line and splits lines with a new baseline", () => {
    const chars = [
      ...textChars("ab"),
      { text: "c", x: 12, y: 30, width: 5, height: 10 },
    ];
    const lines = buildTextLines(chars);
    expect(lines).toHaveLength(2);
    expect(lines[0].text).toBe("ab");
    expect(lines[1].text).toBe("c");
  });

  it("returns normalized rects for every match occurrence", () => {
    const chars = textChars("foo bar foo");
    const rects = findMatchRects(chars, 100, 100, "FOO");
    expect(rects).toHaveLength(2);
    // First "foo": x from 0 to 17, y from 10 to 20.
    expect(rects[0].x).toBeCloseTo(0);
    expect(rects[0].y).toBeCloseTo(0.1);
    expect(rects[0].width).toBeCloseTo(0.17);
    expect(rects[0].height).toBeCloseTo(0.1);
    expect(rects[1].x).toBeCloseTo(0.48);
  });

  it("returns the centre of each match in page points", () => {
    const centers = findMatchCenters(textChars("foo"), 100, 100, "foo");
    expect(centers).toHaveLength(1);
    expect(centers[0].x).toBeCloseTo(8.5);
    expect(centers[0].y).toBeCloseTo(15);
  });

  it("uses the same Unicode folding for Greek, ligatures and spaced line breaks", () => {
    expect(normalizeSearchText("ΌΣΟΣ  \r\n ﬁle")).toBe(normalizeSearchText("Όσος file"));
    const chars = textChars("aﬁb ﬁ");
    const hits = findTextMatches(chars, 100, 100, "fi");
    expect(hits.map(([rect]) => rect.x)).toEqual([0.06, 0.24]);
  });

  it("keeps a wrapped phrase as one occurrence with a highlight on each line", () => {
    const chars = [...textChars("red"), ...textChars("blue").map((c) => ({ ...c, y: 30 }))];
    const hits = findTextMatches(chars, 100, 100, "red blue", "red\r\nblue");
    expect(hits).toHaveLength(1);
    expect(hits[0].map((rect) => rect.y)).toEqual([0.1, 0.3]);
    expect(findTextMatches(chars, 100, 100, "redblue", "red\r\nblue")).toEqual([]);
  });

  it("keeps later Greek hits aligned when PDFium omits a glyph without bounds", () => {
    const chars = textChars("x+y ΌΣΟΣ").filter((c) => c.text !== "+");
    const hits = findTextMatches(chars, 100, 100, "Όσος", "x+y ΌΣΟΣ");
    expect(hits[0][0].x).toBeCloseTo(0.24);
  });

  it("does not stretch selection across the gutter between columns", () => {
    const chars = [...textChars("left"), ...textChars("right").map((c) => ({ ...c, x: c.x + 300 }))];
    expect(buildTextLines(chars).map((line) => line.text)).toEqual(["left", "right"]);
  });

  it.each([0, 90, 180, 270])("round trips SyncTeX points on a non-square page at %i°", (angle) => {
    const page = { width: 612, height: 792 };
    const point = { x: 85, y: 170 };
    const rotated = rotatePagePoint(point, page, angle);
    const display = angle % 180 ? { width: 792, height: 612 } : page;
    expect(rotatePagePoint(rotated, display, -angle)).toEqual(point);
    if (angle === 90) expect(rotated).toEqual({ x: 622, y: 85 });
  });

  it("parses annotation rects and skips invalid entries", () => {
    const rects = parseAnnotationRects(
      [
        { x: 10, y: 20, width: 30, height: 10 },
        { x: "bad" },
        null,
      ],
      100,
      200,
      0,
    );
    expect(rects).toEqual([{ x: 0.1, y: 0.1, width: 0.3, height: 0.05 }]);
  });

  it("rotates normalized rectangles clockwise", () => {
    const rect = { x: 0, y: 0, width: 0.25, height: 0.1 };
    expect(rotateNormalizedRect(rect, 90)).toEqual({
      x: 0.9,
      y: 0,
      width: 0.1,
      height: 0.25,
    });
    expect(rotateNormalizedRect(rect, 180)).toEqual({
      x: 0.75,
      y: 0.9,
      width: 0.25,
      height: 0.1,
    });
    expect(rotateNormalizedRect(rect, 270)).toEqual({
      x: 0,
      y: 0.75,
      width: 0.1,
      height: 0.25,
    });
  });
});
