# Handoff — DataTeX v2: Preamble Library

Ημερομηνία: 2026-12-15
Repo: `/home/spyros/datatex-v2`, branch `master`, working tree με 59 αλλαγές (uncommitted).
**Καμία commit/push δεν έχει γίνει** — απαγορεύεται χωρίς ρητό αίτημα του χρήστη.

## Στόχος του χρήστη

Ο χρήστης ζήτησε να βλέπει και να διαχειρίζεται το περιεχόμενο **κάθε** preamble —
και των built-in — μέσα από editor, από τη Sidebar ή τις Ρυθμίσεις. Το legacy
Preamble Wizard και ολόκληρο το Package Gallery tab αφαιρούνται (τα πακέτα ζουν
πλέον στο `PackageStudioWorkspace`).

Κλειδωμένες αποφάσεις χρήστη:
1. Αφαιρείται και ο legacy Package Browser.
2. Η Auto καταχώρηση είναι **read-only preview**.
3. Τα built-in preambles είναι **duplicate-only** (όχι override).

Πλάνο και κατάσταση: `docs/preamble-library-plan.md` (γραμμένο, υλοποιημένο, με
πίνακα φάσεων και locked decisions). Οδηγός χρήστη: `docs/user-guide/wizards.md`
(ενότητα «Preambles Library»).

## Τι έχει υλοποιηθεί

- Πυρήνας: `src/components/preambles/` — `PreambleLibraryWorkspace.tsx`,
  `PreambleList.tsx`, `PreambleEditor.tsx`, `PreambleDetails.tsx`,
  `PreambleSidebarPanel.tsx`, `usePreambleLibrary.ts`, `preambleValidation.ts`.
  Περιλαμβάνει Auto (read-only), 5 built-ins (read-only, Set as default / Assign /
  Duplicate), user preambles με Save (Ctrl/Cmd+S μέσα στο Monaco), Test compile,
  Rename, Remove from library, validation (`\documentclass`, `\begin{document}`,
  `\end{document}`), unsaved-changes prompt.
- Wiring: `src/App.tsx` (lazy workspace, listener για `datatex:open-preambles`,
  `viewKeepsEditorMounted`), `Sidebar.tsx` (section «preambles»),
  `CompilationSettings.tsx` (κουμπί Manage preambles…),
  `TypedMetadataForms.tsx` (CustomEvent), `StartPage.tsx` (κάρτα).
- Backend: `src-tauri/src/preambles.rs`, `src-tauri/src/lib.rs`,
  `src-tauri/capabilities/default.json` (commands: `get_resources_by_collections_cmd`,
  `fragment_preamble_cmd`, `sync_preamble_content_cmd`, `test_compile_preamble_cmd`).
- Αφαιρέθηκαν: `src/components/wizards/PreambleWizard.tsx`,
  `src/components/wizards/preamble/PreambleManager.tsx`,
  `src/components/wizards/PackageGallery.tsx`,
  `src/components/tools/PackageBrowser.tsx` (και οι αντίστοιχες i18n εγγραφές,
  dead `tools.packageBrowser` namespace, `sidebar.gallery`).
- i18n: και τα 10 locale αρχεία ξαναγράφτηκαν programmatically· en/el έχουν πλήρες
  `preambles` namespace, τα υπόλοιπα 8 βασίζονται σε `defaultValue`. Προστέθηκε
  `common.clear`. Τα hardcoded αγγλικά tooltips του `PreambleList.tsx`
  αντικαταστάθηκαν με `preambles.isDefault` / `preambles.usedByCount`.
- Docs (καθαρίστηκαν από αναφορές σε αφαιρεμένα features): `README.md`,
  `docs/SUMMARY.md`, `docs/user-guide/README.md`, `interface.md`, `quick-start.md`,
  rename `package-gallery.md` → `package-studio.md` με νέο περιεχόμενο, σημείωση
  στο `docs/preamble-system-audit-and-plan.md`. Ιστορικά plans
  (`package-studio-plan.md`, `package-studio-wizard-inventory.md`) δεν αγγίχτηκαν.

## Επαλήθευση (τρέχουσα)

- `npx vitest run src/components/preambles src/data/preambles.test.ts` → **57/57
  περνούν** (4 files). Το directory preambles μόνο: 40 tests
  (`usePreambleLibrary.test.ts`, `preambleValidation.test.ts`,
  `preamblesI18n.test.ts`).
- `npx tsc --noEmit` → καθαρό.
- Vitest include ενημερώθηκε στο `vitest.config.ts`.

## Γνωστές αποτυχίες που ΔΕΝ είναι από αυτή τη δουλειά

Το full `npx vitest run` δίνει 29 αποτυχίες σε 2 untracked αρχεία:
`src/components/database/PdfViewerContainer.test.tsx` και
`src/components/database/PdfViewerToolbar.test.tsx`.

Αιτία: το (τροποποιημένο, παράλληλο workstream) `PdfViewerContainer.tsx` καλεί ~49
**top-level** `pdfViewer.*` κλειδιά (π.χ. `pdfViewer.toolbar.copyPageText`). Κανένα
locale δεν έχει top-level `pdfViewer` namespace· το HEAD είχε μόνο
`settings.pdfViewer.*` (12 άλλα κλειδιά). Άρα δεν προκλήθηκε από την Preamble
Library και δεν διορθώθηκε. Απόφαση χρήστη εκκρεμεί: προσθήκη των κλειδιών στα 10
locales ή άφημα στο PDF workstream.

## Επόμενο βήμα

1. **Resume του review workflow** που σταμάτησε πριν ολοκληρωθεί (δεν πρόλαβε να
   παραδώσει ευρήματα — ήταν στη φάση Review με 4 ενεργούς reviewers):

   ```
   Workflow({
     scriptPath: "/home/spyros/.claude/projects/-home-spyros-datatex-v2/7c244016-1a92-4de3-8c89-90ea7730d848/workflows/scripts/review-preamble-library-wf_7abc24a4-e9f.js",
     resumeFromRunId: "wf_7abc24a4-e9f"
   })
   ```

   Αφορά τις διαστάσεις dataflow / backend / tests / integration πάνω στις
   uncommitted αλλαγές, με adversarial verifier ανά διάσταση. Διόρθωσε μόνο τα
   CONFIRMED ευρήματα και ξανατρέξε tests + `tsc`.
2. Ρώτησε/περίμενε απόφαση για τα PDF tests (πάνω).
3. Commit μόνο αν το ζητήσει ο χρήστης.

## Constraints / προτιμήσεις

- Ο χρήστης γράφει **ελληνικά**· απαντήσεις στα ελληνικά.
- Commit/push μόνο κατόπιν αιτήματος.
- Ultracode είναι ενεργό: χρήση Workflow για ουσιαστικές εργασίες, adversarial
  verification.
- Μην τερματίζεις προγράμματα που δεν ξεκίνησες.
- Τα locale JSON πρέπει να μένουν σε μορφή
  `json.dumps(..., ensure_ascii=False, indent=2) + "\n"`.
- Δεν υπάρχει prettier/eslint setup στο project — μην επιβάλλεις reformat.

## Suggested skills

- `workflow-authoring` — πριν κάνεις resume/αλλάξεις το workflow script (script
  API, resume semantics, quality patterns).
- `code-review` — εναλλακτική αν το resume αποτύχει· review του τρέχοντος diff
  (π.χ. `/code-review high`).
