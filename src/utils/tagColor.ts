/**
 * Color utility functions for tag contrast safety.
 * Ensures text colors meet WCAG 4.5:1 contrast ratio on light/dark backgrounds.
 */

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length !== 6) return null;

  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);

  return { r, g, b };
}

export function relativeLuminance(r: number, g: number, b: number): number {
  const srgb = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

export function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function mixColors(
  color1: { r: number; g: number; b: number },
  color2: { r: number; g: number; b: number },
  ratio: number
): { r: number; g: number; b: number } {
  return {
    r: Math.round(color1.r * ratio + color2.r * (1 - ratio)),
    g: Math.round(color1.g * ratio + color2.g * (1 - ratio)),
    b: Math.round(color1.b * ratio + color2.b * (1 - ratio)),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Returns a text color (hex) that meets 4.5:1 contrast against the given background color.
 * Adjusts the tag's original color toward black (dark mode) or white (light mode) until contrast is met.
 */
export function tagTextColor(
  tagHex: string,
  isDarkMode: boolean,
  backgroundLuminance?: number
): string {
  const tagRgb = hexToRgb(tagHex);
  if (!tagRgb) return isDarkMode ? '#ffffff' : '#1a1a2e';

  // Default background luminance if not provided
  const bgLum = backgroundLuminance ?? (isDarkMode ? 0.05 : 0.98);

  const tagLum = relativeLuminance(tagRgb.r, tagRgb.g, tagRgb.b);
  const currentRatio = contrastRatio(tagLum, bgLum);

  // If already meets 4.5:1, return original
  if (currentRatio >= 4.5) return tagHex;

  // Target color: black for light mode, white for dark mode
  const targetColor = isDarkMode ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };

  // Binary search for the minimum adjustment needed
  let low = 0;
  let high = 1;
  let bestColor = targetColor;

  for (let i = 0; i < 20; i++) {
    const mid = (low + high) / 2;
    const mixed = mixColors(tagRgb, targetColor, mid);
    const mixedLum = relativeLuminance(mixed.r, mixed.g, mixed.b);
    const ratio = contrastRatio(mixedLum, bgLum);

    if (ratio >= 4.5) {
      bestColor = mixed;
      high = mid;
    } else {
      low = mid;
    }
  }

  return rgbToHex(bestColor.r, bestColor.g, bestColor.b);
}

/**
 * Returns a background color with 13% opacity (88% transparency) for the tag chip.
 * This matches the existing `${hex}22` pattern.
 */
export function tagBackgroundColor(tagHex: string): string {
  return `${tagHex}22`;
}

/**
 * Returns a border color with 33% opacity for the tag chip.
 * This matches the existing `${hex}55` pattern.
 */
export function tagBorderColor(tagHex: string): string {
  return `${tagHex}55`;
}