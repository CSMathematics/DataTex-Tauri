# Βιβλιοθήκη Preambles (Preamble Library) — Πλάνο UI & υλοποίησης

Ημερομηνία: 2026-12-15

> **Κατάσταση: υλοποιημένο.** Οι φάσεις 1–8 του §8 έχουν ολοκληρωθεί· τα tests
> του §9 γράφτηκαν και περνούν (40 tests σε `src/components/preambles/`).

## 1. Στόχος

Ο χρήστης να μπορεί, από ένα σημείο:

1. Να **βλέπει** όλα τα preambles — και τα δικά του **και τα built-in** — σε editor.
2. Να **επεξεργάζεται** τα δικά του (save στο `.tex` + sync στη βάση).
3. Να **διαχειρίζεται** και τα built-in (view, duplicate σε δικό του, set as default,
   assign σε αρχείο) χωρίς να πειράζει τα εργοστασιακά templates.
4. Να βλέπει **ποια αρχεία χρησιμοποιούν** κάθε preamble και να αλλάζει default /
   per-file επιλογή από το ίδιο μέρος.

Παράλληλα, το πλάνο προβλέπει την αφαίρεση:

- του **Preamble Wizard** (παλιό, θα αντικατασταθεί από τη Βιβλιοθήκη),
- της καρτέλας **Package Gallery** από τη Sidebar και το αντίστοιχο view, αφού όλες
  οι λειτουργίες της έχουν μεταφερθεί στο **PackageStudioWorkspace**.

## 2. Απόφαση: πού ζει η Βιβλιοθήκη

**Προτεινόμενο: νέο full-area workspace «Preambles»**, στο ίδιο επίπεδο με το
Package Studio — όχι subpage μέσα στις Ρυθμίσεις και όχι modal.

Λόγος: η επεξεργασία preamble είναι επεξεργασία LaTeX. Χρειάζεται πλάτος για
Monaco, λίστα αρχείων, validation και preview. Ένα modal (όπως ο σημερινός
`PreambleManager`) είναι ακριβώς ο περιορισμός που θέλουμε να ξεπεράσουμε.

Σημεία εισόδου (και τα δύο ζητούμενα καλύπτονται):

| Από | Τι κάνει |
|-----|----------|
| **Sidebar → Preambles** (νέο activity item, κάτω από Packages) | Ανοίγει τη Βιβλιοθήκη |
| **Settings → Compilation** | Κουμπί «Manage preambles…» που ανοίγει τη Βιβλιοθήκη |
| **Tools menu** | Το «Preamble Wizard» γίνεται «Preambles» → Βιβλιοθήκη |
| **Per-file metadata / ResourceInspector** | Το dropdown Preamble αποκτά σύνδεσμο «Manage…» |
| **Start Page** | Η κάρτα Preamble Wizard αφαιρείται (ή γίνεται «Manage preambles») |

## 3. Δομή οθόνης

```
┌───────────────────────────────────────────────────────────────────────────┐
│ ← Back to editor     Preambles                              [Test compile]│
├───────────────────┬───────────────────────────────────────┬───────────────┤
│ Search…           │  Article (Standard)      [built-in]   │ Details       │
│                   │  templates/preambles/article.tex      │ Used by 4     │
│ BUILT-IN          │  ⓘ Built-in template — read only      │ Set as default│
│  • Article     🔒 │                                       │ Duplicate…    │
│  • Book        🔒 │  \documentclass{article}              │ Assign to     │
│  • Standalone  🔒 │  \usepackage{amsmath}                 │ current file  │
│  • Beamer      🔒 │  ...                                  │               │
│  • FFExercises 🔒 │                                       │               │
│                   │                                       │               │
│ MY PREAMBLES      │                                       │               │
│  • Thesis  (3)    │                                       │               │
│  • Lab     (0)    │                                       │               │
│                   │  [status: 1 \documentclass · valid]   │               │
│ + New preamble    │                                       │               │
└───────────────────┴───────────────────────────────────────┴───────────────┘
```

- **Αριστερά**: search + δύο ομάδες. Τα built-in με badge/lock, τα δικά του με
  πλήθος χρήσεων και badge «default» όπου ισχύει.
- **Κέντρο**: Monaco editor (lazy `@monaco-editor/react`, ίδιο theme με τον editor
  των ρυθμίσεων). Για built-in: `readOnly`.
- **Δεξιά**: στοιχεία preamble (όνομα, id, path), ενέργειες, λίστα «Used by» με
  clickable αρχεία, αποτέλεσμα test compile.
- **Κάτω status bar**: validation + dirty state + μήνυμα sync.

## 4. Συμπεριφορά ανά τύπο preamble

### 4.1 Built-in (read-only)

Πηγή: `src/data/preambles.ts` (`BUILTIN_PREAMBLES`, imported `?raw` από
`templates/preambles/*.tex`).

- Εμφανίζονται πάντα, ακόμη κι αν δεν υπάρχει αντίστοιχο resource στη βάση.
- Ο editor δείχνει το **ωμό template** (χωρίς τις γραμμές encoding που
  προστίθενται στο compile), με σημείωση ότι αυτές εισάγονται αυτόματα.
- Ενέργειες:
  - **Duplicate to my preambles…** → δημιουργεί νέο resource `kind: "preamble"`
    από το περιεχόμενο, ζητά όνομα/collection, γράφει `.tex`, κάνει sync.
  - **Set as default** → `settings.compilation.defaultFilePreamble`.
  - **Assign to current file** → γράφει `preambleId` στο metadata του ενεργού
    αρχείου (χωρίς να αγγίξει άλλα keys).
  - **Copy content**.
- Δεν προσφέρεται άμεση επεξεργασία. Αιτιολόγηση:
  - Τα templates είναι compiled στο Rust binary (`include_str!` στο
    `src-tauri/src/preambles.rs`) και χρησιμοποιούνται και ως fallback.
  - Οτιδήποτε γραφόταν εκεί θα χανόταν στο επόμενο update της εφαρμογής.
  - Άρα «παραμετροποίηση built-in» = **Duplicate → επεξεργασία του αντιγράφου**.

### 4.2 Δικά του preambles (editable)

Πηγή αλήθειας: το `.tex` στο `resources.path`.
(`resource_preambles.content` είναι cache, όπως ορίστηκε στο προηγούμενο βήμα.)

- Άνοιγμα → `readTextFile(path)`.
- **Save** (Ctrl/Cmd+S):
  1. `writeTextFile(path, content)`
  2. `invoke("sync_preamble_content_cmd", { resourceId })`
  3. Ενημέρωση dirty/saved state.
- **Rename** → `renameResource` (το path δεν αλλάζει· αλλάζει το display name).
- **Duplicate** → νέο resource με νέο path, αρχικό περιεχόμενο το τρέχον.
- **Delete** → confirm με αριθμό χρήσεων· διαγράφει το resource και επαναφέρει
  το default σε `auto` αν χρειάζεται (ίδια σημασιολογία με σήμερα· το αρχείο
  παραμένει στον δίσκο).
- **Set as default**, **Assign to current file**, **Test compile**, **Open file**.
- Validation ζωντανά (`preambleProblem`):
  - ακριβώς ένα `\documentclass`
  - όχι `\begin{document}` / `\end{document}`
  - προειδοποίηση αν είναι κενό.

### 4.3 «Auto» (προεπιλογή)

Δεν είναι αρχείο· εμφανίζεται ως ειδική εγγραφή στην κορυφή της λίστας
(«Automatic (fragment preamble)») με **read-only preview** από
`fragment_preamble_cmd` για τον τρέχοντα engine. Μόνο «Set as default» και
«Assign to current file».

## 5. Ενέργειες που πρέπει να περνούν από ένα σημείο

Όλες οι παρακάτω υπάρχουν ήδη στον `PreambleManager` και μεταφέρονται σε κοινό
hook/component:

| Ενέργεια | Υπάρχουσα βάση |
|----------|----------------|
| Λίστα preambles + usage counts | `useDatabaseStore` (`allLoadedResources`) |
| Ανάγνωση/εγγραφή αρχείου | `readTextFile` / `writeTextFile` |
| Sync cache | `sync_preamble_content_cmd` |
| Test compile | `test_compile_preamble_cmd` |
| Auto preview | `fragment_preamble_cmd` |
| Default | `settings.compilation.defaultFilePreamble` |
| Assign σε αρχείο | `save_typed_metadata_cmd` (στέλνει μόνο `preambleId`) |

Δεν χρειάζεται νέο backend command για τη Βιβλιοθήκη. Το μόνο προαιρετικό
backend addition είναι ένα query «usage list» (IDs αρχείων ανά preamble), αν
θέλουμε clickable λίστα χωρίς φόρτωση όλων των collections· μπορεί να γίνει
αργότερα, αφού το client-side υπολογίζεται ήδη σωστά.

## 6. Αρχιτεκτονική frontend

Νέα αρχεία:

```
src/components/preambles/
  PreambleLibraryWorkspace.tsx   // shell: header, back, layout
  PreambleList.tsx               // search + built-in/user groups
  PreambleEditor.tsx             // Monaco + validation + save
  PreambleDetails.tsx            // metadata, usage, actions
  usePreambleLibrary.ts          // state + actions (μεταφορά από PreambleManager)
  preambleValidation.ts          // preambleProblem, αν δεν μείνει στο σημερινό module
```

Αλλαγές σε υπάρχοντα:

- `src/components/layout/Sidebar.tsx`
  - `SidebarSection` += `"preambles"`.
  - Νέο activity item με icon (π.χ. `faFileCode`) και panel που δείχνει σύντομη
    λίστα + κουμπί «Open library».
- `src/App.tsx`
  - `ViewType` += `"preambles"`.
  - Lazy import του `PreambleLibraryWorkspace`.
  - Branch στο κύριο area (όπως `package-studio`), με `onBackToEditor`.
  - `viewKeepsEditorMounted`: να μην κρατά τον editor mount-αρισμένο όταν
    `activeView === "preambles"` (ίδιο σκεπτικό με `package-studio`).
  - `handleNavigateView("preambles")` → `setActiveActivity("preambles")`.
- `src/components/settings/CompilationSettings.tsx`
  - Κουμπί «Manage preambles…» με callback `onOpenPreambleLibrary`.
- `src/components/metadata/TypedMetadataForms.tsx` / `ResourceInspector`
  - Σύνδεσμος «Manage…» δίπλα στο select.
- `src/components/layout/Header.tsx`, `StartPage.tsx`
  - Αντικατάσταση/αφαίρεση των entry points του Preamble Wizard.

### Αφαίρεση Preamble Wizard

- Διαγραφή `src/components/wizards/PreambleWizard.tsx`.
- Διαγραφή των wizard-only modules:
  `preamble/tabs/*`, `preamble/generators/preambleGenerators.ts`,
  `preamble/preview/PageVisualizer.tsx` — **μόνο αφού** επιβεβαιωθεί ότι δεν τα
  χρησιμοποιεί άλλο feature. Προσοχή: το `preamble/LanguageDb.ts` το
  χρησιμοποιεί το `PackageStudioWorkspace`, και τα `SymbolDB.ts`, `packages.ts`,
  `wizardRegistry.ts` τα χρησιμοποιούν Sidebar/EditorArea/SymbolPanel/services.
  Αυτά **μένουν** (ή μετακινούνται αργότερα σε πιο ουδέτερο folder).
- `ViewType` χωρίς `"wizard-preamble"`, αφαίρεση branch και `handleOpenPreambleWizard`.

### Αφαίρεση Package Gallery

- `Sidebar.tsx`: αφαίρεση section `"gallery"`, `GALLERY_CATEGORIES`,
  `PACKAGES_BY_CATEGORY`, του activity item και του panel content.
- `App.tsx`: αφαίρεση lazy import και branch `activeView === "gallery"`.
- `Header.tsx`: αφαίρεση «Package Gallery» από το Tools menu.
- `src/components/wizards/PackageGallery.tsx`: διαγραφή.
- Legacy «Package Browser»: αφαιρείται επίσης από Sidebar/Header/App, αφού η
  περιήγηση πακέτων γίνεται πλέον αποκλειστικά στο PackageStudioWorkspace —
  **να επιβεβαιωθεί** πριν τη διαγραφή `src/components/tools/PackageBrowser.tsx`.
- Καθαρισμός μεταφράσεων (`sidebar.gallery`, `menu.tools.packageGallery`,
  `menu.tools.packageBrowser`, `sidebar.openPackageDatabase`, κ.λπ.) σε όλα τα
  locales.

## 7. Λεπτομέρειες UX που πρέπει να προβλεφθούν

- **Unsaved changes guard** όταν αλλάζει επιλογή ή γίνεται back.
- **Save με Ctrl/Cmd+S** μέσα στον editor.
- **Deep link** από «Used by» αρχείο: άνοιγμα του αρχείου στον editor (και
  προαιρετικά άνοιγμα του ResourceInspector).
- **Default indicator** παντού (λίστα, details, settings).
- **Missing preamble** (το resource διαγράφηκε): εμφάνιση warning όπως σήμερα
  στο metadata form.
- **Built-in + engine**: στο preview των built-in να φαίνεται η ένδειξη ότι οι
  γραμμές encoding προστίθενται κατά το compile.
- **Sync failures**: το save δεν πρέπει να χάνει το αρχείο αν αποτύχει το sync·
  μήνυμα ότι «το αρχείο γράφτηκε, η cache θα ενημερωθεί στην επόμενη φόρτωση».

## 8. Φάσεις υλοποίησης

| Φάση | Περιεχόμενο | Παραδοτέο | Κατάσταση |
|------|-------------|-----------|-----------|
| 1 | Extract `usePreambleLibrary` από `PreambleManager` (χωρίς UI αλλαγές) | Ίδια συμπεριφορά, testable hook | ✅ |
| 2 | Νέο workspace shell + Sidebar/App wiring | Ανοίγει άδεια Βιβλιοθήκη από Sidebar | ✅ |
| 3 | Built-in λίστα + read-only editor + duplicate/default/assign | Πλήρης προβολή built-in | ✅ |
| 4 | User preambles: editor, save/sync, rename/duplicate/delete, test compile, usage | Πλήρης διαχείριση | ✅ |
| 5 | Settings/Tools/metadata entry points + Start Page | Όλα τα σημεία εισόδου | ✅ |
| 6 | Αφαίρεση Preamble Wizard | Καθαρό `App.tsx`/`Sidebar.tsx` | ✅ |
| 7 | Αφαίρεση Package Gallery (+ legacy browser αν επιβεβαιωθεί) | Καθαρή Sidebar | ✅ (και ο legacy browser) |
| 8 | i18n (11 locales), tests, docs | Ολοκληρωμένο | ✅ (πλήρη κλειδιά σε en/el, `defaultValue` στα υπόλοιπα) |

Κάθε φάση κλείνει με: `npx tsc --noEmit`, `npx vitest run`, και για backend
αλλαγές (αν προκύψουν) `cargo test --manifest-path src-tauri/Cargo.toml --lib`.

## 9. Τεστ (υλοποιημένα)

- `preambleValidation.test.ts` (13 tests): `validatePreamble`,
  `firstPreambleError`, `documentClassCount` — και οι γωνίες που μπερδεύουν
  (σχολιασμένα `\documentclass`, `\begin {document}` με κενό).
- `usePreambleLibrary.test.ts` (23 tests): σειρά/ομαδοποίηση entries, fetch από
  όλα τα collections, Auto fragment, read-only built-in, φόρτωση/αποθήκευση
  `.tex` + sync, save gate, sync warning, default, missing references, assign
  με load-then-merge, remove + reset default, duplicate με `composePreamble`.
- `preamblesI18n.test.ts` (4 tests): κάθε literal `t()` key των `.tsx` υπάρχει
  στα en/el, και το `preambles` namespace δεν είναι κενό.
- Smoke: δεν υπάρχουν dangling imports για `PreambleWizard`, `PackageGallery`,
  `PackageBrowser` ή το `gallery` view (τα components διαγράφηκαν).

## 10. Αποφάσεις (κλειδωμένες)

1. **Legacy Package Browser**: διαγράφεται μαζί με τη Gallery — όλα βρίσκονται
   πλέον στο `PackageStudioWorkspace`.
2. **Auto entry** στη Βιβλιοθήκη: read-only preview του fragment που παράγει ο
   backend, ώστε ο χρήστης να βλέπει τι προστίθεται αυτόματα.
3. **Built-in customization**: duplicate-only. Δεν υπάρχει override μηχανισμός
   που να κρατά το built-in id· το αντίγραφο γίνεται κανονικό user preamble με
   γραμμές engine (`composePreamble`).
