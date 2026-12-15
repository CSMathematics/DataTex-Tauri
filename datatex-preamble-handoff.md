# Handoff — DataTeX v2: preamble flow verification

Date: 2026-12-14
Workspace: `/home/spyros/datatex-v2` (Tauri + React + TypeScript, Rust backend, SQLite)

## Goal of the finished session

The user asked (in Greek): open the app and check the preamble flow — selection per file,
default setting, Preambles Manager create/edit/save, and a fragment build with pdflatex and
xelatex. Report what fails.

Status: **done**. Four real bugs were found and fixed, the flow was checked in the running
UI, test data was cleaned up, and a Greek report was given.

No new request is open. A next session is only needed for: commit of the changes,
re-verification, or extra checks the user asks for.

## Changes made (already in the working tree, not committed)

| File | Change |
| --- | --- |
| `src-tauri/src/lib.rs` | `compile_resource_cmd` takes `engine: Option<String>`; empty `buildCommand` now falls back to `pdflatex` (before: `Compile Error: Invalid engine: .`). Save writes `resource_files.preamble_id` only when the id is non-empty and does not start with `builtin:` (before: `FOREIGN KEY constraint failed`, code 787). `load_typed_metadata_with_manager` loads `preamble_id` for file and document resources, ignores empty strings, and falls back with `COALESCE(json_extract(metadata,'$.preambleId'), json_extract(metadata,'$.preamble'))`. |
| `src/hooks/useCompilation.ts` | Passes `engine` to `compile_resource_cmd` only for `pdflatex\|xelatex\|lualatex\|latexmk`. |
| `src/App.tsx` | Mounts `<Notifications />` and shows a "Compile Error" toast in `setCompileError`. Before, `notifications.show` was never visible. |
| `src/main.tsx` | Imports `@mantine/notifications/styles.css`. |
| `src/components/database/ResourceInspector.tsx` | The legacy "Fragment Preamble" selector is hidden for DB `resource.kind === "file"` (kept for table/figure and `.dtex` fileType) because it duplicated the new typed `Preamble` field. |

Data model note: `preambleId` is the canonical field; the backend also mirrors it into the
legacy JSON key `preamble`. Built-in ids (`builtin:*`) have no row in `resources`, so they are
never written to `resource_files.preamble_id`; they live only in the metadata JSON and the
load path falls back to the JSON.

Engine priority: toolbar engine → file `buildCommand` → `pdflatex`.

## Verified in the running app (X11 + xdotool + `import`)

- Select `Article (Standard)` → Save → DB metadata `builtin:article|builtin:article`, typed
  `preamble_id` NULL; after restart the field shows `Article (Standard)`.
- Custom preamble → DB has both `resource_files.preamble_id` and the JSON key.
- Default setting "Preamble για αρχεία" survived a restart and applied to a build of a file
  with no per-file preamble (0 errors).
- Preambles Manager create / edit / save / validation.
- `test4.tex` build: pdflatex 0 errors, xelatex 0 errors (simple custom preamble).

## Not verified / known environment problems (not app bugs)

- The machine's TeX Live lacks `xcolor.sty` and `infwarerr.sty` (`kpsewhich` returns nothing),
  so the built-in `Article` preamble and the auto preamble fail with
  `File 'xcolor.sty' not found`. Install `texlive-latex-recommended` / `texlive-latex-extra`
  before re-testing those paths.
- `npm run build` stops in `scripts/check-stoicheia-copy-baseline.mjs`:
  `AssertionError: Unexpected change outside the Phase 4 boundary: setupTests.ts`
  (pre-existing, unrelated). `vite build` itself passes.
- `npx vite build` runs out of memory (exit 134). Use:
  `node --max-old-space-size=4096 ./node_modules/vite/bin/vite.js build`
- No new screenshots were taken after the last edits; the newest UI state was only checked by
  the steps above.

## Checks that passed

`tsc` 0, `vite build` 0 (4 GB heap), `cargo check` 0,
`cargo test --lib preambles::tests` 4/4, `vitest src/data/preambles.test.ts` 6/6.

## Data / processes left behind

- Test resource `7526133a-8a1c-4812-b8fb-6c7bfaef9505` was deleted.
- `test4.tex` (resource `338ebea1-aeca-461e-89d2-c34e46ddf9f5`,
  `/home/spyros/testLatex/test4.tex`) is back to Auto (JSON `auto`, typed NULL).
- Default file preamble is back to `auto`.
- The app may still be running as PID 81112 (background process of the tool). Vite dev server
  on `localhost:1420`. Check with `ps` before starting a second instance.
- DB: `/home/spyros/.local/share/datatex/project.db`.

## How to drive the UI again

```
env -u WAYLAND_DISPLAY GDK_BACKEND=x11 DISPLAY=:1 ./src-tauri/target/debug/DataTeX
DISPLAY=:1 xdotool search --name DataTeX      # window id, usually 31457283 after resize to 1600x950
DISPLAY=:1 import -window <WID> /tmp/x.png
```

Flow after a fresh start: Database icon (24,62) → dropdown (197,127) → collection (80,172) →
filter search (503,681) → test4 row (~y 812) → Metadata tab (1157,53).
The metadata panel needs a scroll before clicking "Save Metadata" (~1504,894 at 1600x950);
without the scroll the click hits another field.

## Suggested next steps

1. Commit the five files above (only if the user asks).
2. If the user wants a re-check of built-in preambles, install the missing TeX packages first.
3. Nothing else is pending.

## Suggested skills for the next agent

- `diagnosing-bugs` — if a new failure appears in the compile or preamble path.
- No other skill from the list applies to this codebase task.

---

## Follow-up session (2026-12-14): 5-step preamble plan — done

The 5-step plan in `docs/preamble-system-audit-and-plan.md` §9 was completed:

1. **Preambles Manager**: usage count ("used by N"), test compile with the settings engine and
   open test PDF, rename (display name only), duplicate, delete (keeps the `.tex` on disk and
   resets the default to Auto), set default.
2. **Test compile / start from Auto** wired into the manager.
3. **Diagnostics**: compile errors name the preamble that was applied; the metadata forms warn
   early with **Preamble resource not found** + **Use Auto**.
4. **Settings cleanup**: dead `autoDetectPreambles` removed from the store, UI, and all 10
   locales.
5. **Tests & docs**: preamble option/missing-selection logic extracted to tested helpers in
   `src/data/preambles.ts`; backend validation extracted to `preambles::validate_preamble`;
   `docs/user-guide/wizards.md` expanded.

Checks after the plan: `vitest src/data/preambles.test.ts` 17/17, `cargo test --lib
preambles::tests` 7/7, `tsc` 0, Prettier clean on all edited TS/TSX files.

Nothing was committed. Still unchecked in the audit doc: syncing
`resource_preambles.content` with the file. The earlier "Suggested next steps" remain valid;
step 1 now covers the whole working tree, not just five files.
