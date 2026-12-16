export type FitMode = "fit-width" | "fit-page";
export type ZoomMode = FitMode | "actual" | "custom";
type PageSize = { width: number; height: number };

export const PAGE_PADDING = 20;
export const ZOOM_SETTLE_MS = 100;
export const clampScale = (value: number) => Math.max(0.25, Math.min(value, 3));

export const isFitMode = (mode: ZoomMode): mode is FitMode =>
  mode === "fit-width" || mode === "fit-page";

export function fitScale(
  mode: FitMode,
  viewport: HTMLElement,
  page: PageSize,
  rotation: number,
) {
  const sideways = rotation % 180 !== 0;
  const width = sideways ? page.height : page.width;
  const height = sideways ? page.width : page.height;
  // The borderless viewport's outer size is stable when WebKit adds scrollbars
  // after the virtual rows mount. Reserve their space within the page margins,
  // so scrollbar changes alone never trigger another rasterization.
  const x = ((viewport.offsetWidth || viewport.clientWidth) - PAGE_PADDING * 2) / width;
  const y = ((viewport.offsetHeight || viewport.clientHeight) - PAGE_PADDING * 2) / height;
  return clampScale(mode === "fit-width" ? x : Math.min(x, y));
}

interface ViewportOptions {
  viewport: HTMLElement;
  mode: ZoomMode;
  renderScale: number;
  rotation: number;
  activePage: () => PageSize;
  commit: (scale: number, focus: number) => void;
  updateRange: () => void;
}

// Keep the virtual rows and the raster resolution fixed while the splitter
// moves. Transform the window as one layer so highlights follow the image.
export function observePdfViewport({
  viewport, mode, renderScale, rotation, activePage, commit, updateRange,
}: ViewportOptions) {
  const pages = viewport.querySelector<HTMLElement>(".pdf-viewer-page-window");
  let timer: number | undefined;
  let lastHeight = viewport.clientHeight;
  let dragEnd: MutationObserver | undefined;

  const readingFocus = () =>
    viewport.scrollTop === 0 ? 0 : viewport.scrollTop + lastHeight / 2;

  const clearPreview = () => {
    if (!pages) return;
    pages.style.removeProperty("transform");
    pages.style.removeProperty("transform-origin");
  };

  const measure = () => {
    window.clearTimeout(timer);
    const { clientWidth, clientHeight } = viewport;
    if (clientWidth <= PAGE_PADDING * 2 || clientHeight <= PAGE_PADDING * 2) {
      clearPreview();
      return;
    }

    const next = isFitMode(mode)
      ? fitScale(mode, viewport, activePage(), rotation)
      : renderScale;
    if (next === renderScale) {
      clearPreview();
      if (clientHeight === lastHeight) return;
    } else if (pages) {
      const x = viewport.scrollLeft + (clientWidth - pages.offsetWidth) / 2;
      const focus = readingFocus();
      const y = focus === 0 ? 0 : (clientHeight - lastHeight) / 2;
      pages.style.transformOrigin = `50% ${focus || PAGE_PADDING}px`;
      pages.style.transform = `translate(${x}px, ${y}px) scale(${next / renderScale})`;
    }

    // useResizeDrag removes this flag even on pointer cancellation or blur.
    // A long pause with the pointer held down is not a finished resize.
    if (document.body.hasAttribute("data-resizing")) {
      if (!dragEnd) {
        dragEnd = new MutationObserver(() => {
          if (document.body.hasAttribute("data-resizing")) return;
          dragEnd?.disconnect();
          dragEnd = undefined;
          measure();
        });
        dragEnd.observe(document.body, { attributeFilter: ["data-resizing"] });
      }
      return;
    }
    if (next === renderScale) {
      lastHeight = clientHeight;
      updateRange();
    } else {
      timer = window.setTimeout(() => commit(next, readingFocus()), ZOOM_SETTLE_MS);
    }
  };

  const observer = new ResizeObserver(measure);
  observer.observe(viewport);
  measure();
  return () => {
    observer.disconnect();
    dragEnd?.disconnect();
    window.clearTimeout(timer);
    clearPreview();
  };
}
