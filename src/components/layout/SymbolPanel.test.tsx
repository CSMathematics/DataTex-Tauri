import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import React from "react";

import i18n from "../../i18n";
import en from "../../locales/en/translation.json";
import { SymbolPanel } from "./SymbolPanel";

const renderPanel = (
  props: Partial<React.ComponentProps<typeof SymbolPanel>> = {},
) => {
  const onInsert = vi.fn();
  const onSelectCategory = vi.fn();
  const onClose = vi.fn();
  render(
    <MantineProvider>
      <SymbolPanel
        activeCategory="greek"
        onSelectCategory={onSelectCategory}
        onInsert={onInsert}
        onClose={onClose}
        {...props}
      />
    </MantineProvider>,
  );
  return { onInsert, onSelectCategory, onClose };
};

// i18next resolves synchronously from inline resources, so hand the initial
// render the English bundle instead of letting keys resolve late.
void i18n.init({
  lng: "en",
  fallbackLng: "en",
  detection: { order: [], caches: [] },
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
});

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SymbolPanel", () => {
  it("is a labelled complementary landmark beside the editor", () => {
    renderPanel();
    expect(
      screen.getByRole("complementary", { name: "Math symbols" }),
    ).toBeInTheDocument();
  });

  it("inserts the LaTeX command of the clicked symbol", () => {
    const { onInsert } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "\\alpha" }));
    expect(onInsert).toHaveBeenCalledWith("\\alpha");
  });

  it("switches category from the category grid", () => {
    const { onSelectCategory } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Operators" }));
    expect(onSelectCategory).toHaveBeenCalledWith("operators");
  });

  it("filters the active category by command name, with or without slash", () => {
    renderPanel();
    const search = screen.getByRole("textbox", {
      name: "Search symbols in the active category",
    });

    fireEvent.change(search, { target: { value: "alpha" } });
    expect(screen.getByRole("button", { name: "\\alpha" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "\\omega" }),
    ).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "\\omega" } });
    expect(screen.getByRole("button", { name: "\\omega" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "\\alpha" }),
    ).not.toBeInTheDocument();
  });

  it("explains an empty search result instead of showing a blank grid", () => {
    renderPanel();
    fireEvent.change(
      screen.getByRole("textbox", {
        name: "Search symbols in the active category",
      }),
      { target: { value: "zzzz-not-a-symbol" } },
    );
    expect(
      screen.getByText("No symbol matches your search."),
    ).toBeInTheDocument();
  });

  it("closes from the header button", () => {
    const { onClose } = renderPanel();
    const panel = screen.getByRole("complementary", { name: "Math symbols" });
    fireEvent.click(
      within(panel).getAllByRole("button", { name: "Hide symbols" })[0],
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
