import { useCallback, useEffect } from "react";
import type { SolutionSession } from "../components/workspace/SolutionEditor";
import type { LayoutController } from "../components/workspace/useWorkspaceLayout";
import type { useSolutionCompilation } from "./useSolutionCompilation";
import { localPdfUrl, usePdfSync } from "./usePdfState";

const report = (message: string | null) => console.warn("Solution SyncTeX:", message);

export function useSolutionPdf(
  draft: SolutionSession | null,
  preview: ReturnType<typeof useSolutionCompilation>["preview"],
  { reveal, visible }: LayoutController,
  scrollSync: boolean,
) {
  const texPath = preview?.synctex && draft ? preview.texPath : null;
  const pdfPath = preview?.texPath.replace(/\.tex$/i, ".pdf") ?? null;
  const offset = preview?.lineOffset ?? 0;
  const showPdf = useCallback(() => reveal("solutionPdf"), [reveal]);
  const { handleSyncTexForward, handleSyncTexInverse, syncTexCoords } =
    usePdfSync(texPath, 0, null, report, showPdf);
  const autoSync = scrollSync && visible.includes("solutionPdf") && visible.includes("solution");

  useEffect(() => {
    if (!draft || !texPath) return;
    let timer: number | undefined;
    const click = draft.editor.onMouseDown(({ event, target }) => {
      if ((!event.ctrlKey && !event.metaKey) || !target.position) return;
      window.clearTimeout(timer);
      void handleSyncTexForward(target.position.lineNumber + offset, target.position.column);
    });
    const cursor = autoSync && draft.editor.onDidChangeCursorPosition(({ position }) => {
      window.clearTimeout(timer);
      if (!draft.editor.hasTextFocus()) return;
      timer = window.setTimeout(() => {
        void handleSyncTexForward(position.lineNumber + offset, position.column);
      }, 450);
    });
    return () => {
      window.clearTimeout(timer);
      click.dispose();
      if (cursor) cursor.dispose();
    };
  }, [autoSync, draft, texPath, handleSyncTexForward, offset]);

  const jump = useCallback((line: number) => {
    if (!draft || line < 1 || line > (draft.editor.getModel()?.getLineCount() ?? 0)) return;
    reveal("solution");
    draft.editor.setPosition({ lineNumber: line, column: 1 });
    draft.editor.revealLineInCenter(line);
    queueMicrotask(() => draft.editor.focus());
  }, [draft, reveal]);

  const inverse = useCallback(async (page: number, x: number, y: number) => {
    const result = await handleSyncTexInverse(page, x, y);
    // An included file or a generated preamble is not part of the draft model.
    if (result && result.file === texPath?.replace(/\\/g, "/")) jump(result.line - offset);
  }, [handleSyncTexInverse, jump, offset, texPath]);

  return {
    jump, pdfPath, pdfUrl: pdfPath ? localPdfUrl(pdfPath) : null,
    syncTexCoords, onSyncTexInverse: texPath ? inverse : undefined,
  };
}
