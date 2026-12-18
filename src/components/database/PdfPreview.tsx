import { memo, useEffect, useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { markPerf } from "../../services/perfMarks";
import { EmptyState, LoadingState } from "../ui";
import { PdfViewerContainer, type PdfViewerAnnotation } from "./PdfViewerContainer";
import "../../styles/pdf-viewer.css";

type PdfPreviewProps = Omit<ComponentProps<typeof PdfViewerContainer>, "annotations"> & {
  loading: boolean;
  emptyMessage?: string;
};

/** A document preview has no dependency on the current inspector or tab. */
export const PdfPreview = memo(function PdfPreview({
  pdfPath, pdfUrl, isVisible = true, loading, emptyMessage, ...syncTex
}: PdfPreviewProps) {
  const { t } = useTranslation();
  const [notes, setNotes] = useState<{ path: string; items: PdfViewerAnnotation[] }>();

  useEffect(() => {
    if (!isVisible || !pdfPath || !pdfUrl) return;
    let cancelled = false;
    void invoke<PdfViewerAnnotation[]>("list_bibliography_pdf_annotations_for_path_cmd", {
      path: pdfPath,
    }).then((items) => {
      if (!cancelled) setNotes({ path: pdfPath, items: Array.isArray(items) ? items : [] });
    }).catch((error) => {
      if (cancelled) return;
      console.warn("Failed to load PDF annotations:", error);
      setNotes(undefined);
    });
    return () => { cancelled = true; };
  }, [pdfPath, pdfUrl, isVisible]);

  useEffect(() => {
    if (pdfUrl) markPerf("pdf:url-ready");
  }, [pdfUrl]);

  if (!pdfUrl) {
    return loading
      ? <LoadingState message={t("common.loading")} />
      : <EmptyState message={emptyMessage ?? t("database.inspector.noPdf")} />;
  }
  return (
    <PdfViewerContainer
      pdfPath={pdfPath}
      pdfUrl={pdfUrl}
      isVisible={isVisible}
      annotations={notes && notes.path === pdfPath ? notes.items : undefined}
      {...syncTex}
    />
  );
});
