import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { StoicheiaPackageStudioAdapterProps } from "../../features/stoicheia/bridge/StoicheiaPackageStudioAdapter";
import type { BuilderDescriptor } from "../../services/packageStudioService";

const loadFrontend = vi.fn();
const invoke = vi.fn();
vi.mock("../../features/stoicheia/bridge/loadFrontend", () => ({
  loadStoicheiaFrontend: () => loadFrontend(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (_key: string, options: { defaultValue: string }) => options.defaultValue,
  }),
}));

const builders: BuilderDescriptor[] = [{
  schemaVersion: 1,
  id: "graphics-studio",
  displayName: "Graphics Studio",
  category: "graphics",
  description: "",
  packageIds: ["tikz"],
  outputTargets: ["body"],
  supportLevel: "nativeEditable",
  capabilities: {
    supportsImport: true, supportsPreview: true,
    supportsPresets: false, requiresExactCompile: false,
  },
}];
const target = { ordinal: 0, label: "Drawing A", sourceSha256: "a" };
const discovery = "package_studio_discover_graphics_tikzpictures_cmd";
const prepare = "package_studio_prepare_graphics_tikzpicture_cmd";

async function openGraphics() {
  const { PackageStudioWorkspace } = await import("./PackageStudioWorkspace");
  const view = (path: string, content: string) => (
    <MantineProvider env="test">
      <PackageStudioWorkspace
        builders={builders}
        activeBuilderId="graphics-studio"
        activeFilePath={path}
        activeFileContent={content}
        onSelectBuilder={vi.fn()}
        onBackToEditor={vi.fn()}
        onInsertCode={vi.fn()}
        onApplyBuilderConfiguration={vi.fn()}
      />
    </MantineProvider>
  );
  const { rerender } = render(view("a.tex", "A"));
  return (path: string, content: string) => rerender(view(path, content));
}

afterEach(() => {
  cleanup();
  vi.resetModules();
  invoke.mockReset();
  loadFrontend.mockReset();
});

it("waits for target selection and retries the frontend without repeating preparation", async () => {
  invoke.mockImplementation(async (cmd) => {
    if (cmd === discovery) return {
      baselineSha256: "a",
      targets: [target, { ...target, ordinal: 1, label: "Drawing B" }],
    };
    if (cmd === prepare) return { target, baselineSha256: "a", workingSource: "drawing A" };
    return { packages: [], declarations: [], diagnostics: [] };
  });
  loadFrontend.mockRejectedValueOnce("Chunk unavailable").mockResolvedValue({
    StoicheiaPackageStudioAdapter: ({ hostDocument }: StoicheiaPackageStudioAdapterProps) =>
      <div>{hostDocument?.workingSource}</div>,
  });
  await openGraphics();
  const choices = await screen.findAllByText("Edit this drawing");
  expect(loadFrontend).not.toHaveBeenCalled();
  fireEvent.click(choices[0]);
  await screen.findByText("Chunk unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await screen.findByText("drawing A");
  expect(loadFrontend).toHaveBeenCalledTimes(2);
  expect(invoke.mock.calls.filter(([cmd]) => cmd === prepare)).toHaveLength(1);
});

it("never mounts an obsolete target when the document changes during or after loading", async () => {
  invoke.mockImplementation(async (cmd, { request }) => {
    if (cmd === discovery) return {
      baselineSha256: request.baselineSha256,
      targets: request.baselineSource === "B" ? [] : [target],
    };
    if (cmd === prepare) return {
      target, baselineSha256: request.baselineSha256,
      workingSource: `drawing ${request.baselineSource}`,
    };
    return { packages: [], declarations: [], diagnostics: [] };
  });
  const adapter = vi.fn(({ hostDocument }: StoicheiaPackageStudioAdapterProps) =>
    <div>{hostDocument?.workingSource}</div>,
  );
  let resolve!: () => void;
  loadFrontend.mockReturnValue(new Promise((done) => {
    resolve = () => done({ StoicheiaPackageStudioAdapter: adapter });
  }));
  const change = await openGraphics();
  await screen.findByText("Range-safe");
  change("b.tex", "B");
  await screen.findByText("No TikZ drawing found");
  await act(async () => resolve());
  expect(adapter).not.toHaveBeenCalled();
  change("c.tex", "C");
  await screen.findByText("drawing C");
  adapter.mockClear();
  change("c.tex", "D");
  expect(adapter).not.toHaveBeenCalled();
  expect(screen.queryByText("Edit this drawing")).toBeNull();
  await screen.findByText("drawing D");
  expect(loadFrontend).toHaveBeenCalledOnce();
});
