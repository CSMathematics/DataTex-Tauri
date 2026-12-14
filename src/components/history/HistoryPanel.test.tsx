import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import React from "react";

import i18n from "../../i18n";
import en from "../../locales/en/translation.json";
import { HistoryPanel } from "./HistoryPanel";
import * as historyService from "../../services/historyService";

vi.mock("../../services/historyService", async () => {
  const actual = await vi.importActual<
    typeof import("../../services/historyService")
  >("../../services/historyService");
  return {
    ...actual,
    getFileHistory: vi.fn(),
    getSnapshotContent: vi.fn(),
    diffWithCurrent: vi.fn(),
    restoreSnapshot: vi.fn(),
    deleteSnapshot: vi.fn(),
    saveHistorySnapshot: vi.fn(),
  };
});

const service = vi.mocked(historyService);

const entry = (id: string, filePath = "a.tex") => ({
  id,
  filePath,
  contentHash: `${id}-hash-123456`,
  createdAt: "2025-01-02 03:04:05",
  summary: null,
  isManualSnapshot: false,
});

const renderPanel = (props: Partial<React.ComponentProps<typeof HistoryPanel>>) =>
  render(
    <MantineProvider>
      <HistoryPanel
        activeFilePath="a.tex"
        currentContent="hello"
        onRestoreContent={() => {}}
        {...props}
      />
    </MantineProvider>,
  );

// i18next resolves synchronously from inline resources, so send the initial
// render the English bundle up front instead of letting keys resolve late.
void i18n.init({
  lng: "en",
  fallbackLng: "en",
  // The language detector runs otherwise and the host's locale leaks in.
  detection: { order: [], caches: [] },
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
});

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("HistoryPanel", () => {
  it("asks for a document when none is open", () => {
    renderPanel({ activeFilePath: null, currentContent: "" });
    expect(
      screen.getByText("Open a document to see its history."),
    ).toBeInTheDocument();
    expect(service.getFileHistory).not.toHaveBeenCalled();
  });

  it("lists snapshots for the active document", async () => {
    service.getFileHistory.mockResolvedValue([entry("snap-1")]);
    renderPanel({});
    await waitFor(() =>
      expect(service.getFileHistory).toHaveBeenCalledWith("a.tex"),
    );
    await waitFor(() => expect(screen.getByText(/snap-1-h/)).toBeTruthy());
  });

  it("never writes a snapshot into a different document", async () => {
    service.getFileHistory.mockResolvedValue([entry("snap-1")]);
    service.getSnapshotContent.mockResolvedValue("old");
    service.diffWithCurrent.mockResolvedValue({
      oldContent: "old",
      newContent: "hello",
      changes: [],
      stats: { additions: 1, deletions: 0, unchanged: 0 },
    });
    // The snapshot belongs to another file than the one that is now active.
    service.restoreSnapshot.mockResolvedValue(["other.tex", "old"]);

    const onRestoreContent = vi.fn();
    renderPanel({ onRestoreContent });

    fireEvent.click(await screen.findByText(/snap-1-h/));
    fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
    // The confirmation lives in a modal; the panel behind it has its own
    // "Restore" button, so scope the click to the dialog.
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Restore" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(/other\.tex/),
    );
    expect(onRestoreContent).not.toHaveBeenCalled();
  });

  it("restores when the snapshot belongs to the active document", async () => {
    service.getFileHistory.mockResolvedValue([entry("snap-1")]);
    service.getSnapshotContent.mockResolvedValue("old");
    service.diffWithCurrent.mockResolvedValue({
      oldContent: "old",
      newContent: "hello",
      changes: [],
      stats: { additions: 1, deletions: 0, unchanged: 0 },
    });
    service.restoreSnapshot.mockResolvedValue(["a.tex", "old"]);

    const onRestoreContent = vi.fn();
    renderPanel({ onRestoreContent });

    fireEvent.click(await screen.findByText(/snap-1-h/));
    fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
    // The confirmation lives in a modal; the panel behind it has its own
    // "Restore" button, so scope the click to the dialog.
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Restore" }));

    await waitFor(() => expect(onRestoreContent).toHaveBeenCalledWith("old"));
  });

  it("surfaces a failed load instead of showing an empty list", async () => {
    service.getFileHistory.mockRejectedValue("no such table: file_history");
    renderPanel({});
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(/file_history/),
    );
  });
});
