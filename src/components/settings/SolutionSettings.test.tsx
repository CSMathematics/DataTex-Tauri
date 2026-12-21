import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import i18n from "../../i18n";
import { DEFAULT_SETTINGS, solutionCompileOnSave, useSettingsStore } from "../../stores/settingsStore";
import { SolutionSettings } from "./SolutionSettings";
import { KeyboardShortcutsSettings } from "./KeyboardShortcutsSettings";

const state = useSettingsStore.getState;
const key = "app-settings-store";

function Preferences() {
  const { settings, updateSolutionSettings } = useSettingsStore();
  return <MantineProvider env="test">
    <SolutionSettings settings={settings.solutions} globalCompileOnSave={settings.compilation.compileOnSave}
      onUpdate={updateSolutionSettings} />
  </MantineProvider>;
}

const scrollIntoView = HTMLElement.prototype.scrollIntoView;
beforeEach(async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  await i18n.changeLanguage("en");
});
afterEach(() => {
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  cleanup();
  useSettingsStore.setState(useSettingsStore.getInitialState());
  localStorage.clear();
});

it("migrates old profiles and rejects unknown layouts and malformed preferences", async () => {
  const settings = { shortcuts: { "file.save": "Ctrl+Alt+W" }, editor: { fontSize: 18 } };
  localStorage.setItem(key, JSON.stringify({ state: { settings } }));
  await useSettingsStore.persist.rehydrate();
  expect(state().settings.solutions).toEqual(DEFAULT_SETTINGS.solutions);
  expect(state().settings.shortcuts).toMatchObject({ ...settings.shortcuts, "editor.toggleSolution": "Ctrl+Alt+S" });
  const solutions = { initialLayout: "constructor", lockSource: "false", compileOnSave: "yes", copyTags: true };
  localStorage.setItem(key, JSON.stringify({ state: { settings: { ...settings, solutions } } }));
  await useSettingsStore.persist.rehydrate();
  expect(state().settings.solutions).toEqual({ ...DEFAULT_SETTINGS.solutions, copyTags: true });
  expect(state().settings.editor.fontSize).toBe(18);
});

it("persists preferences and resets just this section", async () => {
  state().updateCompilationSetting("compileOnSave", true);
  state().updateShortcut("editor.toggleSolution", "F8");
  render(<Preferences />);
  const reset = screen.getByRole("button", { name: "Reset solution preferences" });
  expect(reset).toBeDisabled();
  fireEvent.click(screen.getByLabelText("Initial layout", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: i18n.t("workspace.presets.full") }));
  fireEvent.click(screen.getByLabelText("Compile the solution on save", { selector: "input" }));
  fireEvent.click(await screen.findByRole("option", { name: "Never" }));
  fireEvent.click(screen.getByText(i18n.t("solution.copyTags")));
  fireEvent.click(screen.getByText(i18n.t("settings.solutions.lock")));
  fireEvent.click(screen.getByText(i18n.t("settings.solutions.showPdf")));
  const expected = { initialLayout: "full", compileOnSave: "never", copyTags: true, lockSource: false, showPdf: false };
  expect(JSON.parse(localStorage.getItem(key)!).state.settings.solutions).toEqual(expected);
  await act(async () => useSettingsStore.persist.rehydrate());
  expect(state().settings.solutions).toEqual(expected);
  fireEvent.click(reset);
  expect(state().settings.solutions).toEqual(DEFAULT_SETTINGS.solutions);
  expect(state().settings.compilation.compileOnSave).toBe(true);
  expect(state().settings.shortcuts["editor.toggleSolution"]).toBe("F8");
  expect(reset).toBeDisabled();
});

it("inherits the live compile setting until the user overrides it for solutions", () => {
  for (const global of [true, false]) {
    expect(solutionCompileOnSave("inherit", global)).toBe(global);
    expect(solutionCompileOnSave("always", global)).toBe(true);
    expect(solutionCompileOnSave("never", global)).toBe(false);
  }
});

it("rejects plain typing and duplicate bindings before saving a custom solution shortcut", async () => {
  render(<MantineProvider env="test"><KeyboardShortcutsSettings /></MantineProvider>);
  const row = screen.getByText("Toggle solution mode").closest("tr")!;
  fireEvent.click(within(row).getByTitle(i18n.t("settings.shortcuts.edit")));
  const dialog = within(await screen.findByRole("dialog"));
  const save = dialog.getByRole("button", { name: i18n.t("settings.shortcuts.editModal.save") });
  fireEvent.keyDown(window, { key: "s" });
  expect(save).toBeDisabled();
  expect(dialog.getByRole("alert")).toHaveTextContent("Ctrl");
  fireEvent.keyDown(window, { key: "s", ctrlKey: true });
  expect(save).toBeDisabled();
  expect(dialog.getByRole("alert")).toHaveTextContent("already assigned");
  fireEvent.keyDown(window, { key: "F8" });
  expect(save).toBeEnabled();
  fireEvent.click(save);
  expect(state().settings.shortcuts["editor.toggleSolution"]).toBe("F8");
});
