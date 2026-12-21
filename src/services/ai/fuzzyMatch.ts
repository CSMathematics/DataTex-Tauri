/**
 * Small, deterministic text matcher used by the composer suggestion menus.
 * Returns a lower score for better matches, or null when the query is absent.
 */
export function scoreTextMatch(text: string, query: string): number | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return 0;
  const haystack = (text ?? "").toLowerCase();
  if (!haystack) return null;
  if (haystack === needle) return 0;
  if (haystack.startsWith(needle)) return 1;
  const words = haystack.split(/[\s/._-]+/).filter(Boolean);
  const wordIndex = words.findIndex((word) => word.startsWith(needle));
  if (wordIndex >= 0) return 2 + wordIndex * 0.01;
  const index = haystack.indexOf(needle);
  if (index >= 0) return 4 + index * 0.001;

  // Subsequence match (e.g. "algdoc" -> "algebra-document.tex").
  // Keep it compact so short queries do not match characters spread across
  // unrelated words in long paths.
  let queryIndex = 0;
  let gaps = 0;
  let lastMatch = -1;
  let firstMatch = -1;
  const maxWindow = needle.length * 2 + 1;
  for (let i = 0; i < haystack.length && queryIndex < needle.length; i += 1) {
    if (haystack[i] !== needle[queryIndex]) continue;
    if (firstMatch < 0) firstMatch = i;
    if (lastMatch >= 0 && i - lastMatch > 1) gaps += i - lastMatch - 1;
    lastMatch = i;
    queryIndex += 1;
  }
  if (
    queryIndex === needle.length &&
    lastMatch - firstMatch + 1 <= maxWindow
  ) {
    return 10 + gaps * 0.01;
  }
  return null;
}

export function bestTextMatch(
  query: string,
  values: Array<string | undefined | null>,
): number | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return 0;
  let best: number | null = null;
  for (const value of values) {
    if (!value) continue;
    const score = scoreTextMatch(value, needle);
    if (score !== null && (best === null || score < best)) best = score;
  }
  return best;
}
