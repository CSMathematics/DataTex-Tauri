import { describe, expect, it } from "vitest";
import {
  buildTextLines,
  charsToText,
  findMatchCenters,
  findMatchRects,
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
