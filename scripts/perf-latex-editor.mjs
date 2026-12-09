/**
 * Headless performance check for LaTeX documents opened in the DataTeX editor.
 *
 * Measures the work that happens when a `.tex` file is opened and edited, using
 * the real Monarch grammar (`src/languages/latex.ts`) and the real citation
 * diagnostics implementation (`src/services/citationDiagnostics.ts`):
 *
 *   1. grammar compile (once per editor session)
 *   2. full-document tokenization at 200 / 1,000 / 5,000 / 20,000 lines
 *   3. first-viewport tokenization (what Monaco does before the first paint)
 *   4. single-line re-tokenization (typing)
 *   5. pathological single lines (no superlinear regex behaviour)
 *   6. debounced whole-document citation scan
 *   7. LSP `didOpen` payload serialization
 *
 * Run with `pnpm run perf:latex-editor` (optionally `--json`).
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const moduleUrlCache = new Map();

function resolveTypeScriptImport(importerPath, specifier) {
  const unresolved = resolve(dirname(importerPath), specifier);
  const candidates = extname(unresolved)
    ? [unresolved]
    : [
        unresolved,
        `${unresolved}.ts`,
        `${unresolved}.tsx`,
        resolve(unresolved, "index.ts"),
        resolve(unresolved, "index.tsx"),
      ];

  const resolvedPath = candidates.find((candidate) => existsSync(candidate));
  assert.ok(
    resolvedPath,
    `Cannot resolve TypeScript import ${JSON.stringify(specifier)} from ${importerPath}`,
  );
  return resolvedPath;
}

/**
 * Loads the project's browser-free TypeScript modules in Node by transpiling
 * them and rewriting relative imports to data URLs.
 */
async function typeScriptModuleUrl(filePath) {
  const absolutePath = resolve(filePath);
  const cached = moduleUrlCache.get(absolutePath);
  if (cached) return cached;

  const loading = (async () => {
    const source = await readFile(absolutePath, "utf8");
    const transpiled = ts.transpileModule(source, {
      fileName: absolutePath,
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2020,
      },
    });
    const relativeImport = /(["'])(\.\.?\/[^"'\n]+)\1/g;
    const matches = [...transpiled.outputText.matchAll(relativeImport)];
    let cursor = 0;
    let javascript = "";

    for (const match of matches) {
      const dependencyUrl = await typeScriptModuleUrl(
        resolveTypeScriptImport(absolutePath, match[2]),
      );
      javascript += transpiled.outputText.slice(cursor, match.index);
      javascript += JSON.stringify(dependencyUrl);
      cursor = match.index + match[0].length;
    }
    javascript += transpiled.outputText.slice(cursor);

    return `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`;
  })();

  moduleUrlCache.set(absolutePath, loading);
  return loading;
}

const importTypeScript = async (relativePath) =>
  import(await typeScriptModuleUrl(resolve(projectRoot, relativePath)));

const asDataModule = async (source, fileName) => {
  const transpiled = ts.transpileModule(source, {
    fileName,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2020,
    },
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(transpiled.outputText).toString("base64")}`
  );
};

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const measure = (fn, runs = 5) =>
  median(Array.from({ length: runs }, () => fn()));

/* ------------------------------------------------------------------ */
/* Fixture documents                                                   */
/* ------------------------------------------------------------------ */

const BLOCK = [
  "% a comment line with \\commands inside and $math$",
  "\\section{Introduction to the method}",
  "In this section we recall the standard definitions and fix notation for the",
  "remainder of the document, see \\cite{knuth1984} and \\ref{sec:results}.",
  "Inline math $x_1 + 12.5 \\sin(\\alpha) \\times y \\leq \\infty$ stays short.",
  "\\begin{equation}",
  "  \\sum_{n=1}^{\\infty} \\frac{-3}{4}\\mathbb{R},\\quad n\\neq0",
  "\\end{equation}",
  "\\begin{itemize}",
  "  \\item First item with \\textbf{bold} and \\emph{emphasis}.",
  "  \\item Second item with \\cite{lamport1994,knuth1984}.",
  "\\end{itemize}",
  "\\begin{tabular}{lll}",
  "  \\toprule",
  "  Name & Value & Unit \\\\",
  "  \\midrule",
  "  alpha & 1.5 & m/s \\\\",
  "  beta & 2.25 & kg \\\\",
  "  \\bottomrule",
  "\\end{tabular}",
  "\\begin{tikzpicture}[scale=1]",
  "  \\draw (0,0) -- (1,1) node[right] {$y = x$};",
  "  \\fill[blue!20] (0,0) circle (2pt);",
  "\\end{tikzpicture}",
  "\\begin{verbatim}",
  "raw text with $ and \\ and % kept verbatim",
  "\\end{verbatim}",
];

const documentLines = (targetLines) => {
  const lines = [
    "\\documentclass[11pt]{article}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage{amsmath,amssymb,booktabs,tikz}",
    "\\begin{document}",
  ];
  while (lines.length < targetLines - 1) lines.push(...BLOCK);
  lines.push("\\end{document}");
  return lines.slice(0, targetLines);
};

/* ------------------------------------------------------------------ */
/* 1-4. Monarch tokenization                                           */
/* ------------------------------------------------------------------ */

const { latexLanguage } = await importTypeScript("src/languages/latex.ts");
const { compile } = await import(
  resolve(
    projectRoot,
    "node_modules/monaco-editor/esm/vs/editor/standalone/common/monarch/monarchCompile.js",
  )
);
const { MonarchTokenizer } = await import(
  resolve(
    projectRoot,
    "node_modules/monaco-editor/esm/vs/editor/standalone/common/monarch/monarchLexer.js",
  )
);

const disposable = { dispose() {} };
const languageService = {
  getLanguageIdByLanguageName() {},
  getLanguageIdByMimeType() {},
  isRegisteredLanguageId() {
    return false;
  },
  requestBasicLanguageFeatures() {},
  languageIdCodec: { encodeLanguageId: () => 1 },
};
const themeService = { getColorTheme: () => ({ tokenTheme: {} }) };
const configurationService = {
  getValue: () => 100_000,
  onDidChangeConfiguration: () => disposable,
};

const compileStart = performance.now();
const lexer = compile("my-latex", latexLanguage);
const grammarCompileMs = performance.now() - compileStart;

const createTokenizer = () =>
  new MonarchTokenizer(
    languageService,
    themeService,
    "my-latex",
    lexer,
    configurationService,
  );

const tokenizeLines = (lines) => {
  const tokenizer = createTokenizer();
  let state = tokenizer.getInitialState();
  let tokenCount = 0;
  const start = performance.now();
  try {
    for (const line of lines) {
      const result = tokenizer.tokenize(line, true, state);
      tokenCount += result.tokens.length;
      state = result.endState;
    }
  } finally {
    tokenizer.dispose();
  }
  return { ms: performance.now() - start, tokenCount };
};

const documents = [200, 1000, 5000, 20000].map((lineCount) => {
  const lines = documentLines(lineCount);
  return {
    lineCount,
    lines,
    kb: Math.round(lines.join("\n").length / 1024),
  };
});

tokenizeLines(documents[0].lines);

const tokenizeRows = documents.map((document) => {
  const result = measure(() => tokenizeLines(document.lines));
  return {
    lines: document.lineCount,
    kb: document.kb,
    ms: Number(result.ms.toFixed(2)),
    tokens: result.tokenCount,
    usPerLine: Number(((result.ms * 1000) / document.lineCount).toFixed(2)),
  };
});

const largest = documents[documents.length - 1];
const firstViewportMs = Number(
  measure(() => tokenizeLines(largest.lines.slice(0, 60)), 9).ms.toFixed(2),
);

const incremental = (() => {
  const tokenizer = createTokenizer();
  let state = tokenizer.getInitialState();
  for (const line of largest.lines) {
    state = tokenizer.tokenize(line, true, state).endState;
  }
  const editLine = "  \\item edited line with $a^2+b^2=c^2$ and \\textbf{text}";
  const iterations = 1000;
  const start = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    tokenizer.tokenize(editLine, true, state);
  }
  const ms = performance.now() - start;
  tokenizer.dispose();
  return Number((ms / iterations).toFixed(4));
})();

/* ------------------------------------------------------------------ */
/* 5. Pathological single lines                                        */
/* ------------------------------------------------------------------ */

const stressCases = [
  { name: "plain-text-line-200kb", lines: ["word ".repeat(40_000)] },
  {
    name: "many-commands-200kb",
    lines: ["\\textbf{alpha beta gamma} ".repeat(8_000)],
  },
  {
    name: "math-line-200kb",
    lines: [
      "$" +
        "\\alpha_1 + \\beta_2 \\times \\gamma_3 \\leq \\infty ".repeat(4_000) +
        "$",
    ],
  },
  { name: "comment-line-200kb", lines: [`% ${"commentary text ".repeat(12_000)}`] },
  { name: "nested-braces-40k", lines: [`\\section{${"{".repeat(40_000)}}`] },
  {
    name: "verbatim-row-200kb",
    lines: [
      "\\begin{verbatim}",
      "raw ".repeat(50_000),
      "\\end{verbatim}",
    ],
  },
];

const stressRows = stressCases.map((testCase) => {
  const result = measure(() => tokenizeLines(testCase.lines), 5);
  return {
    case: testCase.name,
    kb: Math.round(testCase.lines.join("\n").length / 1024),
    ms: Number(result.ms.toFixed(2)),
  };
});

/* ------------------------------------------------------------------ */
/* 6. Debounced whole-document citation scan                           */
/* ------------------------------------------------------------------ */

globalThis.window = {
  setTimeout: (...args) => globalThis.setTimeout(...args),
  clearTimeout: (id) => globalThis.clearTimeout(id),
};

const diagnosticsSource = await readFile(
  resolve(projectRoot, "src/services/citationDiagnostics.ts"),
  "utf8",
);
const strippedSource = diagnosticsSource.replace(
  /^import[\s\S]*?from\s+"\.\/citationCompletions";\n/m,
  [
    "const invoke = async () => [];",
    "const resolveResourceIdForModel = () => null;",
    "",
  ].join("\n"),
);
const { attachCitationDiagnostics } = await asDataModule(
  strippedSource,
  "citationDiagnostics.ts",
);

const makeModel = (lines) => ({
  uri: {
    fsPath: "/tmp/document.tex",
    path: "/tmp/document.tex",
    toString: () => "file:///tmp/document.tex",
  },
  getLanguageId: () => "my-latex",
  getLineCount: () => lines.length,
  getLineContent: (lineNumber) => lines[lineNumber - 1],
});

const makeEditor = (model) => ({
  getModel: () => model,
  onDidChangeModel: () => ({ dispose() {} }),
  onDidChangeModelContent: () => ({ dispose() {} }),
});

const monaco = {
  editor: { setModelMarkers: () => {}, MarkerSeverity: { Warning: 4, Info: 3 } },
};

const measureCitationScan = (lines) => {
  const editor = makeEditor(makeModel(lines));
  const originalSetTimeout = globalThis.setTimeout;
  // Run the debounced pass inline so the measurement is the scan itself.
  globalThis.setTimeout = (callback) => {
    callback();
    return 0;
  };
  const start = performance.now();
  const handle = attachCitationDiagnostics(editor, monaco);
  const ms = performance.now() - start;
  globalThis.setTimeout = originalSetTimeout;
  handle.dispose();
  return ms;
};

const citationRows = documents.map((document) => ({
  lines: document.lineCount,
  kb: document.kb,
  ms: Number(measure(() => measureCitationScan(document.lines), 3).toFixed(2)),
}));

/* ------------------------------------------------------------------ */
/* 7. LSP didOpen payload                                              */
/* ------------------------------------------------------------------ */

const lspRows = documents.map((document) => {
  const text = document.lines.join("\n");
  const result = measure(() => {
    const start = performance.now();
    const payload = JSON.stringify({ uri: "/tmp/document.tex", languageId: "latex", text });
    return { ms: performance.now() - start, bytes: payload.length };
  }, 5);
  return {
    lines: document.lineCount,
    payloadKb: Math.round(result.bytes / 1024),
    serializeMs: Number(result.ms.toFixed(2)),
  };
});

/* ------------------------------------------------------------------ */
/* Report                                                              */
/* ------------------------------------------------------------------ */

const report = {
  suite: "datatex-latex-editor-open-performance",
  capturedAt: new Date().toISOString(),
  node: process.version,
  grammarCompileMs: Number(grammarCompileMs.toFixed(2)),
  tokenize: tokenizeRows,
  firstViewport60LinesMs: firstViewportMs,
  incrementalLineTokenizeMs: incremental,
  stress: stressRows,
  citationScan: citationRows,
  lspDidOpen: lspRows,
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("DataTeX LaTeX editor open performance\n");
  console.log(`grammar compile: ${report.grammarCompileMs} ms (once per session)`);
  console.log("\ntokenize whole document");
  for (const row of report.tokenize) {
    console.log(
      `  ${String(row.lines).padStart(6)} lines ${String(row.kb).padStart(5)} KB  ` +
        `${String(row.ms).padStart(7)} ms  ${String(row.usPerLine).padStart(6)} µs/line`,
    );
  }
  console.log(`\nfirst viewport (60 lines): ${report.firstViewport60LinesMs} ms`);
  console.log(`single edited line: ${report.incrementalLineTokenizeMs} ms`);
  console.log("\npathological single lines");
  for (const row of report.stress) {
    console.log(
      `  ${row.case.padEnd(24)} ${String(row.kb).padStart(5)} KB  ${String(row.ms).padStart(7)} ms`,
    );
  }
  console.log("\ndebounced citation scan (whole document)");
  for (const row of report.citationScan) {
    console.log(
      `  ${String(row.lines).padStart(6)} lines ${String(row.kb).padStart(5)} KB  ${String(row.ms).padStart(7)} ms`,
    );
  }
  console.log("\nLSP didOpen payload");
  for (const row of report.lspDidOpen) {
    console.log(
      `  ${String(row.lines).padStart(6)} lines ${String(row.payloadKb).padStart(6)} KB  ` +
        `${String(row.serializeMs).padStart(6)} ms to serialize`,
    );
  }
}
