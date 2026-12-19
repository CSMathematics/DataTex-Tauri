import { beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { afterEach } from "vitest";
import i18n from "../../i18n";
import { GraphicxWizard } from "../wizards/GraphicxWizard";
import { UnifiedTableWizard } from "../wizards/UnifiedTableWizard";
import { MathWizard } from "../wizards/MathWizard";

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

afterEach(() => {
  cleanup();
});

describe("wizard prefill", () => {
  it("opens GraphicxWizard pre-filled and inserts the generated code on click", () => {
    const onInsert = vi.fn();
    render(
      <MantineProvider env="test">
        <GraphicxWizard
          prefill={{
            filePath: "figures/plot.png",
            width: "0.5",
            widthUnit: "\\textwidth",
            caption: "A plot",
            label: "fig:plot",
          }}
          onInsert={onInsert}
        />
      </MantineProvider>,
    );

    expect(screen.getByPlaceholderText("path/to/image.png")).toHaveValue(
      "figures/plot.png",
    );
    fireEvent.click(screen.getByRole("button", { name: /insert code/i }));
    expect(onInsert).toHaveBeenCalledWith(
      "\\includegraphics[width=0.5\\textwidth, keepaspectratio]{figures/plot.png}",
    );
  });

  it("prefills advanced UnifiedTableWizard options and cells", () => {
    const onInsert = vi.fn();
    render(
      <MantineProvider env="test">
        <UnifiedTableWizard
          prefill={{
            mode: "booktabs",
            rows: 2,
            cols: 2,
            cells: [
              ["A", "B"],
              ["1", "2"],
            ],
            caption: "Cap",
            label: "tab:x",
            colOptions: [{ type: "l" }, { type: "r" }],
          }}
          onInsert={onInsert}
        />
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /^insert$/i }));
    expect(onInsert).toHaveBeenCalledTimes(1);
    const code = onInsert.mock.calls[0][0] as string;
    expect(code).toContain("A");
    expect(code).toContain("B");
    expect(code).toContain("1");
    expect(code).toContain("2");
    expect(code).toContain("\\captionof{table}{Cap}");
    expect(code).toContain("\\label{tab:x}");
  });

  it("prefills MathWizard environment fields", () => {
    const onInsert = vi.fn();
    render(
      <MantineProvider env="test">
        <MathWizard
          prefill={{
            envType: "equation",
            envLabel: "eq:demo",
            envContent: "a=b",
          }}
          onInsert={onInsert}
        />
      </MantineProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /insert environment/i }),
    );
    expect(onInsert).toHaveBeenCalledWith(
      "\\begin{equation}\n  \\label{eq:demo}\n  a=b\n\\end{equation}",
    );
  });
});
