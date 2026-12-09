/**
 * First-use pdfium initialisation, shared by the PDF viewer and the idle prewarm.
 *
 * `pdfium_renderer_status_cmd` is the first native call that binds `libpdfium`,
 * so it pays the library load (7.6 MB dlopen + `Pdfium::new`). Doing it while
 * the app is idle keeps that cost out of the first PDF open; the viewer gets the
 * same in-flight promise, so it never initialises twice.
 */
import { invoke } from "@tauri-apps/api/core";
import { markPerf } from "./perfMarks";

export interface PdfiumRendererStatus {
  available: boolean;
  message: string;
  libraryName: string;
  cacheDir?: string | null;
}

let statusRequest: Promise<PdfiumRendererStatus> | null = null;

export const getPdfiumRendererStatus = () => {
  if (!statusRequest) {
    statusRequest = invoke<PdfiumRendererStatus>(
      "pdfium_renderer_status_cmd",
    ).catch((error) => {
      statusRequest = null;
      throw error;
    });
  }
  return statusRequest;
};

/** Loads and binds pdfium during idle time; failures stay silent until use. */
export const prewarmPdfium = () => {
  markPerf("pdf:prewarm:start");
  void getPdfiumRendererStatus().then(
    () => markPerf("pdf:prewarm:ready"),
    () => markPerf("pdf:prewarm:failed"),
  );
};
