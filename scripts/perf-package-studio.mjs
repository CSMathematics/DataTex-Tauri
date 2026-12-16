/**
 * Synchronous React work, not browser paint or Tauri latency.
 * Run with `node scripts/perf-package-studio.mjs` (add --check for work budgets).
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setImmediate } from "node:timers/promises";
import { JSDOM } from "jsdom";
import ts from "typescript";

process.env.NODE_ENV = "production";
const { window } = new JSDOM("<div id='root'></div>", {
  pretendToBeVisual: true,
  url: "http://localhost",
});
globalThis.window = window;
for (const key of [
  "document", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "Node",
  "Element", "MutationObserver", "Document", "ShadowRoot", "SVGElement",
  "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame",
]) globalThis[key] = window[key];
window.matchMedia = () => ({
  matches: false, addEventListener() {}, removeEventListener() {},
});
// Keep the lazy KaTeX preview off screen in both runs.
window.ResizeObserver = globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
window.IntersectionObserver = globalThis.IntersectionObserver = class { observe() {} disconnect() {} };

const require = createRequire(import.meta.url);
const { MantineProvider } = require("@mantine/core");
const { createRoot } = require("react-dom/client");
const { flushSync } = require("react-dom");
const runtime = require("react/jsx-runtime");
const root = createRoot(document.getElementById("root"));
let cellRenders = 0;
let snippetReads = 0;
let snippetCount = 0;
const trace = (jsx) => (type, props, key) => {
  if (props?.["aria-label"]?.startsWith("Row ")) cellRenders++;
  return jsx(type, props, key);
};
const generate = async () => ({ code: "x", requirements: [], warnings: [] });
const services = {
  generateMath: generate,
  generateTable: generate,
  analyzeLatexPackages: async () => ({ packages: [], declarations: [], diagnostics: [] }),
  listPackageBuilders: async () => ["tables", "math"].map((id) => ({
    id, displayName: id, category: id, capabilities: {}, outputTargets: [], packageIds: [],
  })),
  listMathImports: async () => Array.from({ length: snippetCount }, (_, i) => ({
    id: String(i), kind: "inline", line: i + 1, preview: "x+y",
    get label() { snippetReads++; return `Expression ${i}`; },
    request: { mode: "matrix", matrixCells: [[String(i), "b"], ["c", "d"]] },
  })),
};
const translation = { t: (_, options) => options.defaultValue };
const mocks = {
  "react/jsx-runtime": { ...runtime, jsx: trace(runtime.jsx), jsxs: trace(runtime.jsxs) },
  "react-i18next": { useTranslation: () => translation },
  "../../services/packageStudioService": services,
  "../../features/stoicheia/bridge/loadFrontend": {},
  "../wizards/preamble/LanguageDb": { LANGUAGES_DB: [] },
};
const source = await readFile(
  new URL("../src/components/packages/PackageStudioWorkspace.tsx", import.meta.url), "utf8",
);
const { outputText } = ts.transpileModule(`${source}\nexport { parseDelimitedTableText };`, {
  compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  },
});
const workspace = {};
new Function("exports", "require", outputText)(workspace, (id) => mocks[id] ?? require(id));

const byLabel = (label) => document.querySelector(`[aria-label="${label}"]`);
const button = (text) => [...document.querySelectorAll("button")].find((item) =>
  item.textContent.includes(text),
);
function input(element, value) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value);
  element.dispatchEvent(new window.Event("input", { bubbles: true }));
}
async function mount(id) {
  flushSync(() => root.render(runtime.jsx(MantineProvider, {
    children: runtime.jsx(workspace.PackageStudioWorkspace, {
      activeBuilderId: id, activeFilePath: "test.tex", activeFileContent: "$x$ ".repeat(snippetCount),
    }, `${id}-${snippetCount}`),
  })));
  // Drain builder discovery and the mocked document import before timing.
  for (let i = 0; i < 6; i++) await setImmediate();
}
function measure(name, action) {
  const samples = [];
  for (let i = 0; i < 9; i++) {
    cellRenders = snippetReads = 0;
    const start = performance.now();
    action(i);
    if (i >= 2) samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  const ms = (i) => samples[i].toFixed(2);
  console.log(`${name}: ${ms(3)} ms median [${ms(0)}–${ms(6)}], cells=${cellRenders}, labels=${snippetReads}`);
}

try {
  await mount("tables");
  flushSync(() => input(byLabel("Paste CSV or spreadsheet data"), ("a,".repeat(19) + "b\n").repeat(50)));
  flushSync(() => button("Import grid").click());
  assert.equal(byLabel("Row 50, column 20").value, "b");
  const first = byLabel("Row 1, column 1");
  const second = byLabel("Row 2, column 2");
  measure("50×20 select another cell (down + up)", (i) => {
    const target = i % 2 ? first : second;
    for (const type of ["mousedown", "mouseup"]) {
      flushSync(() => target.dispatchEvent(new window.MouseEvent(type, { bubbles: true })));
    }
    assert.equal(target.style.borderColor, "var(--mantine-color-cyan-5)");
  });
  if (process.argv.includes("--check")) assert.equal(cellRenders, 2);
  const bold = byLabel("Toggle bold for selected table cells");
  measure("50×20 toggle bold", () => flushSync(() => bold.click()));
  assert.equal(second.style.fontWeight, "700");

  for (snippetCount of [5, 100, 500]) {
    await mount("math");
    const cell = byLabel("Matrix cell 1, 1");
    assert.ok(button(`Expression ${snippetCount - 1}`));
    measure(`Edit matrix with ${snippetCount} snippets`, (i) => flushSync(() => input(cell, `x${i}`)));
    assert.equal(cell.value, "x8");
    if (process.argv.includes("--check")) assert.equal(snippetReads, 0);
    flushSync(() => button(`Expression ${snippetCount - 1}`).click());
    assert.equal(cell.value, String(snippetCount - 1));
  }

  const row = Array.from({ length: 20 }, (_, i) => `data${i}`).join(",") + "\n";
  for (const size of [50, 5000, 50000]) {
    const csv = row.repeat(size);
    let rows;
    measure(`Parse ${size}×20 CSV`, () => { rows = workspace.parseDelimitedTableText(csv); });
    assert.equal(rows[49][19], "data19");
    if (process.argv.includes("--check")) assert.equal(rows.length, 50);
  }
} finally {
  root.unmount();
  window.close();
}
