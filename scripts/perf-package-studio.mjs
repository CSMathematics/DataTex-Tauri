/**
 * Synchronous React work, not browser paint or Tauri latency.
 * Run with `node scripts/perf-package-studio.mjs` (add --check for work budgets).
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setImmediate, setTimeout as delay } from "node:timers/promises";
import { JSDOM } from "jsdom";
import ts from "typescript";

process.env.NODE_ENV = "production";
const check = process.argv.includes("--check");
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
let tableRenders = 0;
let generations = 0;
const importedSources = [];
let presetReads = 0;
let snippetGenerations = 0;
let review;
const trace = (jsx) => (type, props, key) => {
  if (props?.["aria-label"]?.startsWith("Row ")) cellRenders++;
  if (props?.["aria-label"] === "Table mode") tableRenders++;
  return jsx(type, props, key);
};
const generate = async () => {
  generations++;
  return { code: "x", requirements: [], warnings: [], buildProfile: { shellEscapeRequired: false } };
};
const services = {
  generateGeometry: generate,
  generateCodeHighlighting: generate,
  generateCodeHighlightingSnippet: async (_request, source) => {
    snippetGenerations++;
    return `Generated: ${source}`;
  },
  generateXcolor: generate,
  generateFancyhdr: generate,
  generateEnumitem: generate,
  generateSiunitx: generate,
  importSiunitx: async () => ({}),
  listBuilderOptions: async () => [],
  listPackagePresets: async () => { presetReads++; return []; },
  generateMath: generate,
  generateTable: generate,
  analyzeLatexPackages: async () => ({ packages: [], declarations: [], diagnostics: [] }),
  calculateSourceSha256: async () => "sample-hash",
  discoverGraphicsTikzpictures: async () => ({ targets: [] }),
  selectGraphicsTikzpictureFromFocus: () => null,
  listPackageBuilders: async () => [
    "tables", "math", "graphicx", "geometry", "code-highlighting",
    "xcolor", "fancyhdr", "enumitem", "siunitx", "graphics-studio",
  ].map((id) => ({
    id, displayName: id, category: ({
      graphicx: "graphics", tables: "tables", math: "math", "code-highlighting": "code",
    })[id] ?? "layout",
    capabilities: {}, outputTargets: [], packageIds: [],
  })),
  generateGraphicx: generate,
  // The benchmark document is ASCII: one "$x$ " per imported expression.
  utf8ByteOffsetToStringIndex: (_source, byte) => byte,
  listMathImports: async (source) => {
    importedSources.push(source);
    return Array.from({ length: snippetCount }, (_, i) => ({
      id: String(i), kind: "inline", line: i + 1, preview: "x+y",
      get label() { snippetReads++; return `Expression ${i}`; },
      request: {
        mode: "matrix", matrixCells: [[String(i), "b"], ["c", "d"]],
        importedSourceRange: { start: { byte: i * 4 }, end: { byte: i * 4 + 3 } },
      },
    }));
  },
};
const translation = { t: (_, options) => options.defaultValue };
const mocks = {
  "react/jsx-runtime": { ...runtime, jsx: trace(runtime.jsx), jsxs: trace(runtime.jsxs) },
  "react-i18next": { useTranslation: () => translation },
  "../../services/packageStudioService": services,
  "../../features/stoicheia/bridge/loadFrontend": {},
  "./LazyStoicheiaPackageStudio": {
    LazyStoicheiaPackageStudio() {
      throw new Error("Graphics frontend mounted without a selected drawing");
    },
  },
  "../wizards/preamble/LanguageDb": { LANGUAGES_DB: [] },
};
// A historical workspace can be piped in for comparison with the same harness.
const source = process.argv.includes("--stdin")
  ? await new Response(process.stdin).text()
  : await readFile(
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
const builders = await services.listPackageBuilders();

const byLabel = (label) => document.querySelector(`[aria-label="${label}"]`);
const button = (text) => [...document.querySelectorAll("button")].find((item) =>
  item.textContent.includes(text),
);
function input(element, value) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value);
  element.dispatchEvent(new window.Event("input", { bubbles: true }));
}
async function mount(id, path = "test.tex", content = "$x$ ".repeat(snippetCount)) {
  flushSync(() => root.render(runtime.jsx(MantineProvider, {
    children: runtime.jsx(workspace.PackageStudioWorkspace, {
      builders,
      activeBuilderId: id, activeFilePath: path, activeFileContent: content,
      onReviewEditPlan: (plan) => { review = plan; return true; },
    }, String(snippetCount)),
  })));
  // Drain pending effects and the mocked document import before timing.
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
  if (check) assert.equal(cellRenders, 2);
  const bold = byLabel("Toggle bold for selected table cells");
  measure("50×20 toggle bold", () => flushSync(() => bold.click()));
  assert.equal(second.style.fontWeight, "700");
  if (check) {
    const gridScroll = () => byLabel("Row 1, column 1").closest('[style*="overflow-x: auto"]');
    gridScroll().scrollLeft = 800;
    gridScroll().dispatchEvent(new window.Event("scroll"));
    await mount("math");
    await mount("tables");
    assert.equal(byLabel("Row 1, column 1"), first, "A direct return rebuilt the grid");
    await mount("math");
    await mount("siunitx");
    assert.equal(byLabel("Row 1, column 1"), null, "A distant tab retained 1,000 cells");
    await mount("tables");
    assert.equal(byLabel("Row 50, column 20").value, "b");
    assert.equal(byLabel("Row 2, column 2").style.fontWeight, "700");
    assert.equal(gridScroll().scrollLeft, 800);
  }

  for (snippetCount of [5, 100, 500]) {
    snippetReads = 0;
    await mount("math");
    const cell = byLabel("Matrix cell 1, 1");
    const list = byLabel("Detected math snippets");
    const mountedRows = () => list.querySelectorAll("button").length;
    if (check) {
      assert.ok(list);
      assert.ok(snippetReads <= 12, "Opening Math must not read every snippet label");
      assert.ok(mountedRows() <= 12);
      assert.match(list.querySelector('[aria-pressed="true"]').textContent, /Expression 0/);
    }
    measure(`Edit matrix with ${snippetCount} snippets`, (i) => flushSync(() => input(cell, `x${i}`)));
    assert.equal(cell.value, "x8");
    if (check) assert.equal(snippetReads, 0);
    if (list) {
      const navigate = (key, position) => {
        const event = new window.KeyboardEvent("keydown", { key, bubbles: true });
        flushSync(() => document.activeElement.dispatchEvent(event));
        assert.equal(document.activeElement.parentElement.ariaPosInSet, String(position));
        assert.equal(document.activeElement.parentElement.ariaSetSize, String(snippetCount));
        assert.ok(mountedRows() <= 12);
      };
      list.querySelector("button").focus();
      navigate("End", snippetCount);
      navigate("ArrowUp", snippetCount - 1);
      navigate("ArrowDown", snippetCount);
      navigate("Home", 1);
      assert.equal(cell.value, "x8", "Browsing must not replace the edited request");
      if (snippetCount >= 100) {
        // jsdom does not lay out the scroll box. Use its declared extent.
        const scrollToMiddle = async () => {
          list.scrollTop = parseFloat(list.firstElementChild.style.height) / 2;
          list.dispatchEvent(new window.Event("scroll"));
          await setImmediate();
        };
        await scrollToMiddle();
        navigate("Home", 1);
        assert.equal(list.scrollTop, 0);
        await scrollToMiddle();
        const middle = button(`Expression ${snippetCount / 2}`);
        assert.ok(middle);
        assert.ok(mountedRows() <= 12);
        assert.ok(list.contains(document.activeElement), "Scrolling lost the tab stop");
        flushSync(() => middle.click());
        assert.equal(cell.value, String(snippetCount / 2));
        middle.focus();
      }
      navigate("End", snippetCount);
    }
    flushSync(() => button(`Expression ${snippetCount - 1}`).click());
    assert.equal(cell.value, String(snippetCount - 1));
    if (check && snippetCount === 500) {
      await delay(150);
      flushSync(() => button("Replace imported").click());
      assert.deepEqual(review.edits[0].range, { start: { byte: 1996 }, end: { byte: 1999 } });
      const imports = importedSources.length;
      await mount("graphics-studio");
      await mount("math");
      const restored = byLabel("Detected math snippets");
      assert.equal(byLabel("Matrix cell 1, 1").value, "499");
      assert.ok(restored.scrollTop > 0);
      assert.equal(button("Expression 499").getAttribute("aria-pressed"), "true");
      assert.equal(importedSources.length, imports);
      restored.scrollTop = 12000;
      restored.dispatchEvent(new window.Event("scroll"));
      await setImmediate();
      await mount("tables");
      await mount("siunitx");
      assert.equal(byLabel("Detected math snippets"), null);
      await mount("math");
      assert.equal(byLabel("Detected math snippets").scrollTop, 12000);
      assert.ok(button("Expression 250"));
      assert.equal(byLabel("Matrix cell 1, 1").value, "499");
      assert.equal(importedSources.length, imports);
    }
  }

  const row = Array.from({ length: 20 }, (_, i) => `data${i}`).join(",") + "\n";
  for (const size of [50, 5000, 50000]) {
    const csv = row.repeat(size);
    let rows;
    measure(`Parse ${size}×20 CSV`, () => { rows = workspace.parseDelimitedTableText(csv); });
    assert.equal(rows[49][19], "data19");
    if (check) assert.equal(rows.length, 50);
  }

  if (check) {
    const parse = workspace.parseDelimitedTableText;
    assert.deepEqual(parse('\r\n"two\nlines";"a""b"\r\n ; \r\n1;2'), [
      ["two\nlines", 'a"b'], ["1", "2"],
    ]);
    assert.deepEqual(parse('\t"one,two"\t3'), [["", "one,two", "3"]]);
    assert.deepEqual(parse("1,".repeat(20) + '"ignored\nfield"\n2,3'), [
      Array(20).fill("1"), ["2", "3"],
    ]);
  }

  snippetCount = 5;
  await mount("tables", "a.tex", "$a$");
  await mount("math", "a.tex", "$a$");
  // Allow the initial 90 ms generation to finish before changing documents.
  await delay(150);
  tableRenders = importedSources.length = 0;
  await mount("math", "b.tex", "$b$");
  await delay(550);
  console.log("Change document in Math:", { tableRenders, importedSources });
  if (check) {
    assert.deepEqual(importedSources, ["$b$"]);
    assert.equal(tableRenders, 0);

    // Drag a rectangle, release, then move outside it before formatting.
    const show = (id) => mount(id, "b.tex", "$b$");
    await show("tables");
    const mouse = (label, type, shiftKey = false) => {
      const event = new window.MouseEvent(type, { bubbles: true, shiftKey });
      flushSync(() => byLabel(label).dispatchEvent(event));
    };
    mouse("Row 2, column 1", "mousedown");
    mouse("Row 3, column 2", "mouseover");
    await setImmediate();
    mouse("Row 3, column 2", "mouseup");
    mouse("Row 3, column 3", "mouseover");
    await setImmediate();
    flushSync(() => byLabel("Toggle italic for selected table cells").click());
    for (const row of [2, 3]) {
      for (const column of [1, 2, 3]) {
        const cell = byLabel(`Row ${row}, column ${column}`);
        assert.equal(cell.style.fontStyle, column <= 2 ? "italic" : "");
      }
    }
    mouse("Row 2, column 2", "mousedown", true);
    mouse("Row 2, column 2", "mouseup");
    flushSync(() => button("Merge").click());
    assert.equal(byLabel("Row 2, column 2"), null);
    assert.ok(byLabel("Row 3, column 2"));
    flushSync(() => button("Split").click());
    assert.ok(byLabel("Row 2, column 2"));

    // Abandon an import, then retry a rejected import on the next visit.
    const pending = Promise.withResolvers();
    const failure = new Error("simulated graphicx import failure");
    let attempts = 0;
    services.importGraphicx = async () => {
      attempts++;
      if (attempts === 1) return pending.promise;
      if (attempts === 2) throw failure;
      return { filePath: "current.png" };
    };
    await show("graphicx");
    await show("tables");
    pending.resolve({ filePath: "obsolete.png" });
    await setImmediate();
    const originalError = console.error;
    let reported = false;
    try {
      console.error = (...args) => {
        if (args.includes(failure)) reported = true;
        else originalError(...args);
      };
      await show("graphicx");
    } finally {
      console.error = originalError;
    }
    assert.ok(reported, "The failed import must reach the builder error handler");
    const file = () => document.querySelector('input[placeholder="figures/diagram.pdf"]');
    assert.notEqual(file().value, "obsolete.png");
    await show("tables");
    await show("graphicx");
    assert.equal(file().value, "current.png");
    await show("tables");
    await show("graphicx");
    assert.equal(attempts, 3, "A successful import should be reused");

    // Graphics uses a separate full-bleed branch. Returning must restore the
    // drafts (including UI-only fields) without remounting every visited panel.
    flushSync(() => input(file(), "draft.png"));
    await show("math");
    flushSync(() => button("Expression 3").click());
    flushSync(() => input(byLabel("Matrix cell 1, 1"), "draft math"));
    await show("tables");
    flushSync(() => input(byLabel("Row 2, column 1"), "unsaved"));
    flushSync(() => input(byLabel("Paste CSV or spreadsheet data"), "unparsed,CSV"));
    await delay(150);
    generations = 0;
    importedSources.length = 0;
    await show("graphics-studio");
    assert.equal(document.querySelector(".package-studio-main-scroll"), null);
    await show("tables");
    const restored = byLabel("Row 2, column 1");
    assert.equal(restored.value, "unsaved");
    assert.equal(restored.style.fontStyle, "italic");
    assert.equal(byLabel("Paste CSV or spreadsheet data").value, "unparsed,CSV");
    await show("math");
    assert.equal(byLabel("Matrix cell 1, 1").value, "draft math");
    await show("graphicx");
    assert.equal(file().value, "draft.png");
    assert.equal(attempts, 3);
    assert.deepEqual(importedSources, []);
    assert.equal(generations, 0, "Restoring drafts should not regenerate outputs");

    // Leave before the 90 ms debounce fires. The cached preview belongs to
    // the previous request, so generate exactly once for the restored edit.
    await show("tables");
    flushSync(() => input(byLabel("Row 2, column 1"), "last edit"));
    await show("graphics-studio");
    await show("tables");
    assert.equal(byLabel("Row 2, column 1").value, "last edit");
    assert.equal(generations, 1);
    generations = 0;

    await show("graphics-studio");
    await mount("graphics-studio", "c.tex", "$c$");
    await mount("tables", "c.tex", "$c$");
    assert.notEqual(byLabel("Row 2, column 1").value, "unsaved");
    assert.equal(byLabel("Paste CSV or spreadsheet data").value, "");
    assert.equal(generations, 1, "Only the new document's active panel should mount");
    await mount("math", "c.tex", "$c$");
    assert.deepEqual(importedSources, ["$c$"]);
    assert.equal(byLabel("Matrix cell 1, 1").value, "0");

    // A changed source under the same path must refresh imported ranges.
    flushSync(() => input(byLabel("Matrix cell 1, 1"), "outdated"));
    await mount("graphics-studio", "c.tex", "$c$");
    await mount("graphics-studio", "c.tex", "$updated$");
    await delay(450);
    await mount("math", "c.tex", "$updated$");
    assert.deepEqual(importedSources, ["$c$", "$updated$"]);
    assert.equal(byLabel("Matrix cell 1, 1").value, "0");

    // Visit every native builder twice, independently of document imports.
    // Test actual controls, including edits that never reach a generator.
    const fields = [
      ["geometry", "Name", "My layout"],
      ["code-highlighting", "Code content", "print(42)"],
      ["xcolor", "Color name", "Ocean"],
      ["fancyhdr", "Custom option", "nocheck"],
      ["enumitem", "List name", "Exercises"],
      ["graphicx", "File path", "image.pdf"],
      ["tables", "Paste CSV or spreadsheet data", "1,2"],
      ["math", "Label", "eq:sample"],
      ["siunitx", "Number", "98.6"],
    ];
    const native = (id) => mount(id, "empty.tex", "");
    const control = (label) => {
      const active = document.querySelector('[data-builder-form="active"]');
      const field = active.querySelector(`[aria-label="${label}"]`) ??
        [...active.querySelectorAll("label")].find((item) => item.textContent === label)?.control;
      assert.ok(field, `Missing ${label}`);
      return field;
    };
    for (const [id, label, value] of fields) {
      await native(id);
      flushSync(() => input(control(label), value));
    }
    await delay(150);
    generations = presetReads = snippetGenerations = 0;
    for (const [id, label, value] of fields) {
      await native(id);
      assert.equal(control(label).value, value, `Lost ${id} edit`);
      const mounted = document.querySelectorAll("[data-builder-form]");
      assert.ok(mounted.length <= 4, `Retained too many forms on ${id}: ${mounted.length}`);
      assert.equal(document.querySelectorAll("[data-builder-form]:not([hidden])").length, 1);
      if (id === "code-highlighting") {
        assert.equal(control("Generated body snippet").value, "Generated: print(42)");
      }
    }
    await delay(150);
    assert.equal(presetReads, 0, "Switching tabs reloaded presets");
    assert.equal(snippetGenerations, 0, "Switching tabs regenerated code");
    assert.equal(generations, 0, "Switching tabs regenerated previews");

    // The full source import owns inline mode. A late analysis or returning
    // from Graphics must not reapply the package declaration over an edit.
    const enumSource = "\\usepackage[inline]{enumitem}";
    const visit = (id) => mount(id, "lists.tex", enumSource);
    let enumImports = 0;
    services.importEnumitem = async () => {
      enumImports++;
      return {
        enabled: true, inline: true, globalSpacing: "default",
        itemizeLabel: "default", enumerateLabel: "default", customLists: [],
      };
    };
    services.analyzeLatexPackages = async () => ({
      packages: ["enumitem"], diagnostics: [],
      declarations: [{ kind: "usePackage", name: "enumitem", options: ["inline"] }],
    });
    await visit("enumitem");
    assert.equal(control("Inline lists").checked, true);
    flushSync(() => control("Inline lists").click());
    await visit("tables");
    await visit("math");
    await delay(450);
    await visit("enumitem");
    assert.equal(control("Inline lists").checked, false);
    await visit("graphics-studio");
    await visit("enumitem");
    assert.equal(control("Inline lists").checked, false);
    assert.equal(enumImports, 1);
  }
} finally {
  root.unmount();
  window.close();
}
