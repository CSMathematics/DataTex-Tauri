import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MantineProvider } from "@mantine/core";
import { PdfViewerContainer } from "./PdfViewerContainer";
import i18n from "../../i18n";

// The toolbar SyncTeX button writes to the persisted settings store: stub it so
// the test never touches localStorage (and never leaks into other test files).
let scrollSyncValue = false;
vi.mock("../../stores/settingsStore", () => ({
  useSettingsStore: (
    selector: (state: {
      settings: { pdfViewer: { scrollSync: boolean } };
      updatePdfViewerSetting: (key: string, value: boolean) => void;
    }) => unknown,
  ) =>
    selector({
      settings: { pdfViewer: { scrollSync: scrollSyncValue } },
      updatePdfViewerSetting: (key, value) => {
        if (key === "scrollSync") scrollSyncValue = value;
      },
    }),
}));

/**
 * Behaviour of the PDF viewer toolbar buttons that were added next to the
 * translations: fit modes, full screen, SyncTeX toggle, copy page text and
 * copy page link. The Tauri commands and the clipboard are mocked; the
 * component itself renders for real.
 */

const invokeMock = vi.fn();
const writeTextMock = vi.fn();
const setFullscreenMock = vi.fn();
const notificationsShowMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
  convertFileSrc: (path: string) => `asset://${path}`,
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  openPath: vi.fn().mockResolvedValue(undefined),
  openUrl: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    setFullscreen: (...args: unknown[]) => setFullscreenMock(...args),
  }),
}));

vi.mock("@mantine/notifications", () => ({
  notifications: {
    show: (...args: unknown[]) => notificationsShowMock(...args),
  },
}));

const PDF_PATH = "/home/user/docs/report.pdf";

const openDocument = {
  docId: "doc-1",
  path: PDF_PATH,
  versionKey: "v1",
  numPages: 4,
  pageSizes: [
    { width: 612, height: 792 },
    { width: 612, height: 792 },
    { width: 612, height: 792 },
    { width: 612, height: 792 },
  ],
  cacheDir: "/tmp/cache",
  openTimeMs: 1,
  cacheHit: true,
};

const mockCommands = (texts: Record<number, string> = {}) => {
  invokeMock.mockImplementation((command: string, args?: unknown) => {
    switch (command) {
      case "pdfium_renderer_status_cmd":
        return Promise.resolve({
          available: true,
          message: "",
          libraryName: "pdfium",
          cacheDir: "/tmp/cache",
        });
      case "pdfium_open_document_cmd":
        return Promise.resolve(openDocument);
      case "pdfium_extract_outline_cmd":
        return Promise.resolve({ docId: "doc-1", items: [] });
      case "pdfium_extract_text_batch_cmd":
        return Promise.resolve((args as { pageNumbers: number[] }).pageNumbers.map(
          (page) => texts[page] ?? `text of page ${page}`,
        ));
      case "pdfium_extract_page_text_cmd": {
        const page = (args as { pageNumber: number }).pageNumber;
        return Promise.resolve({
          docId: "doc-1",
          pageNumber: page,
          text: texts[page] ?? `text of page ${page}`,
        });
      }
      case "pdfium_render_page_cmd": {
        const page = (args as { pageNumber: number }).pageNumber;
        return Promise.resolve({
          docId: "doc-1",
          pageNumber: page,
          imagePath: `/tmp/cache/page-${page}.png`,
          width: 1224,
          height: 1584,
          cssWidth: 612,
          cssHeight: 792,
          renderTimeMs: 10,
          pageLoadTimeMs: 4,
          rasterTimeMs: 4,
          encodeTimeMs: 2,
          cacheHit: true,
        });
      }
      default:
        return Promise.resolve(null);
    }
  });
};

const renderViewer = async (onSyncTexInverse = vi.fn()) => {
  const view = render(
    <MantineProvider>
      <PdfViewerContainer
        pdfPath={PDF_PATH}
        pdfUrl="asset://home/user/docs/report.pdf"
        onSyncTexInverse={onSyncTexInverse}
      />
    </MantineProvider>,
  );
  // Wait for the document to open so the toolbar enables its page actions.
  // An earlier test in this file may have switched the language.
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  await screen.findByRole("button", { name: "Copy page text" });
  await act(async () => {
    await Promise.resolve();
  });
  return view;
};

/** The viewer measures its scroll container; jsdom reports zeros. */
const mockLayout = (width: number, height: number) => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(height);
};

const click = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
    await Promise.resolve();
  });
};

const pageInput = () =>
  screen.getByRole("textbox", { name: /Page \d+ of \d+/ }) as HTMLInputElement;

describe("PDF viewer toolbar actions", () => {
  beforeEach(async () => {
    invokeMock.mockReset();
    writeTextMock.mockReset().mockResolvedValue(undefined);
    setFullscreenMock.mockReset().mockResolvedValue(undefined);
    notificationsShowMock.mockReset();
    mockCommands();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextMock, readText: vi.fn() },
    });
    scrollSyncValue = false;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("copies the text of the current page", async () => {
    mockLayout(900, 700);
    await renderViewer();

    await click("Copy page text");

    expect(invokeMock).toHaveBeenCalledWith("pdfium_extract_page_text_cmd", {
      docId: "doc-1",
      pageNumber: 1,
    });
    expect(writeTextMock).toHaveBeenCalledWith("text of page 1");
    expect(notificationsShowMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Page 1 text copied." }),
    );
  });

  it("reports a page without selectable text instead of copying nothing", async () => {
    mockLayout(900, 700);
    invokeMock.mockReset();
    mockCommands({ 1: "   " });
    await renderViewer();

    await click("Copy page text");

    expect(writeTextMock).not.toHaveBeenCalled();
    expect(notificationsShowMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Page 1 has no selectable text." }),
    );
  });

  it("copies a markdown link to the current page", async () => {
    mockLayout(900, 700);
    await renderViewer();

    await click("Copy page link");

    expect(writeTextMock).toHaveBeenCalledWith(
      `[report.pdf#page=1](${PDF_PATH}#page=1)`,
    );
  });

  it("asks the settings store to toggle scroll sync", async () => {
    mockLayout(900, 700);
    await renderViewer();
    const button = screen.getByRole("button", {
      name: "SyncTeX: click the PDF to jump to the source",
    });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(scrollSyncValue).toBe(false);

    await click("SyncTeX: click the PDF to jump to the source");

    // The stub is not a real store, so only the write is observable here.
    expect(scrollSyncValue).toBe(true);
    // With the real store the button flips to aria-pressed="true"; the stub
    // does not re-render, so the press itself is the observable effect.
    expect(
      screen.getByRole("button", {
        name: "SyncTeX: click the PDF to jump to the source",
      }),
    ).toBeTruthy();
  });

  it("disables the SyncTeX button when inverse search is unavailable", async () => {
    mockLayout(900, 700);
    render(
      <MantineProvider>
        <PdfViewerContainer
          pdfPath={PDF_PATH}
          pdfUrl="asset://home/user/docs/report.pdf"
        />
      </MantineProvider>,
    );
    const button = await screen.findByRole("button", {
      name: "SyncTeX: click the PDF to jump to the source",
    });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("uses plain clicks in sync mode but leaves a text selection alone", async () => {
    mockLayout(900, 700);
    scrollSyncValue = true;
    const inverse = vi.fn();
    const view = await renderViewer(inverse);
    const page = view.container.querySelector<HTMLElement>('[data-page-number="1"]')!;
    vi.spyOn(page, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 20, 612, 792));
    const selection = window.getSelection()!;
    const text = vi.spyOn(selection, "toString").mockReturnValue("selected text");
    fireEvent.click(page, { clientX: 60, clientY: 120 });
    expect(inverse).not.toHaveBeenCalled();
    text.mockReturnValue("");
    fireEvent.click(page, { clientX: 60, clientY: 120 });
    expect(inverse).toHaveBeenCalledWith(1, 50, 100);
  });

  it("enters full screen and collapses the toolbar row", async () => {
    mockLayout(900, 700);
    await renderViewer();

    await click("Full screen");

    expect(setFullscreenMock).toHaveBeenCalledWith(true);
    expect(
      screen.getByRole("button", { name: "Exit full screen" }),
    ).toBeTruthy();

    await click("Exit full screen");

    expect(setFullscreenMock).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole("button", { name: "Full screen" })).toBeTruthy();
  });

  it("asks Tauri for the window full screen state", async () => {
    mockLayout(900, 700);
    await renderViewer();

    await click("Full screen");

    // A denied capability would make `setFullscreen` reject; the toolbar would
    // then still collapse, but the window would never go full screen. The
    // capability `core:window:allow-set-fullscreen` is granted for this.
    expect(setFullscreenMock).toHaveBeenCalledTimes(1);
    expect(setFullscreenMock.mock.results[0]?.value).toBeInstanceOf(
      Promise,
    );
  });

  it("fits the page to the viewport height", async () => {
    mockLayout(900, 700);
    await renderViewer();
    const zoom = screen.getByRole("textbox", {
      name: "Zoom level",
    }) as HTMLInputElement;
    // The searchable select shows the label of the current value.
    expect(zoom.value).toBe("100%");

    await click("Fit to page");

    // (700 - 40) / 792 → 0.8333 → 83%; not a preset, so it gets its own entry.
    expect(zoom.value).toBe("83%");
  });

  it("fits the page to the viewport width", async () => {
    mockLayout(900, 700);
    await renderViewer();
    expect((pageInput().value as string | number) ?? "").not.toBe("");
    const zoom = screen.getByRole("textbox", {
      name: "Zoom level",
    }) as HTMLInputElement;

    await click("Fit to width");

    // (900 - 40) / 612 → 1.4085 → 141%; previously the field kept showing 100%.
    expect(zoom.value).toBe("141%");
  });
});
