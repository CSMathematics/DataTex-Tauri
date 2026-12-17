import { StrictMode } from "react";
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (_key: string, options: { defaultValue: string }) => options.defaultValue,
  }),
}));

afterEach(() => {
  cleanup();
  vi.resetModules();
  vi.doUnmock("./PackageStudioSidebarPanel");
  invoke.mockReset();
});

it("starts one catalog request at mount, retries both panels and reopens warm", async () => {
  const { PackageStudioSidebarPanel, PackageStudioWorkspace } =
    await import("./PackageStudioEntries");
  const select = vi.fn();
  const back = vi.fn();
  const catalog = "package_studio_list_builders_cmd";
  invoke.mockRejectedValueOnce("Catalog unavailable").mockResolvedValueOnce([{
    id: "tables", category: "tables", displayName: "Table Workbench",
    capabilities: {}, outputTargets: [], packageIds: ["booktabs"],
  }]).mockResolvedValue({ code: "x", requirements: [], warnings: [] });
  const open = () => render(
    <MantineProvider env="test">
      <StrictMode>
        <PackageStudioSidebarPanel onOpenWorkspace={select} />
        <PackageStudioWorkspace
          onBackToEditor={back}
          onSelectBuilder={select}
          onInsertCode={vi.fn()}
          onApplyBuilderConfiguration={vi.fn()}
        />
      </StrictMode>
    </MantineProvider>,
  );
  expect(invoke).not.toHaveBeenCalled();
  const first = open();
  // Synchronous assertion: discovery must not wait for either chunk to resolve.
  expect(invoke).toHaveBeenCalledExactlyOnceWith(catalog);
  expect(await screen.findAllByText("Catalog unavailable")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Editor" }));
  expect(back).toHaveBeenCalledOnce();
  fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[0]);
  await screen.findByLabelText("Row 1, column 1", {}, { timeout: 3000 });
  expect(select).toHaveBeenCalledWith("tables");
  expect(screen.getByRole("button", { name: /Table Workbench/ })).toBeVisible();
  first.unmount();
  open();
  expect(screen.getByLabelText("Row 1, column 1")).toBeVisible();
  expect(invoke.mock.calls.filter(([cmd]) => cmd === catalog)).toHaveLength(2);
});

it("retries a failed sidebar import without fetching the catalog again", async () => {
  vi.doMock("./PackageStudioSidebarPanel", () => {
    throw new Error("Missing chunk");
  });
  const { PackageStudioSidebarPanel } = await import("./PackageStudioEntries");
  invoke.mockResolvedValue([]);
  render(
    <MantineProvider env="test">
      <PackageStudioSidebarPanel onOpenWorkspace={vi.fn()} />
    </MantineProvider>,
  );
  const retry = await screen.findByRole("button", { name: "Retry" });
  vi.doUnmock("./PackageStudioSidebarPanel");
  fireEvent.click(retry);
  await screen.findByRole("button", { name: "Open Studio" });
  expect(invoke).toHaveBeenCalledExactlyOnceWith("package_studio_list_builders_cmd");
});
