/**
 * A basket file can be a fragment or a full document. When the target already
 * has a preamble, pasting `\documentclass` or `\end{document}` breaks it, so
 * only the body between the document environment is inserted. A fragment
 * without the environment is returned unchanged.
 */
export const documentBody = (source: string): string => {
  const beginToken = "\\begin{document}";
  const endToken = "\\end{document}";
  const begin = source.indexOf(beginToken);
  if (begin === -1) return source.trim();
  const end = source.lastIndexOf(endToken);
  return source
    .slice(begin + beginToken.length, end > begin ? end : undefined)
    .trim();
};
