# Έλεγχος συστήματος Preambles (fragment files) — Ευρήματα και Πλάνο

Ημερομηνία: 2026-12-14

> **Σημείωση (2026-12-15):** Το έγγραφο καταγράφει την κατάσταση *πριν* την
> υλοποίηση της Preamble Library. Το Preamble Wizard και το Package
> Gallery/Browser έχουν πλέον αφαιρεθεί· η προβολή και διαχείριση preambles
> γίνεται από το Preambles workspace (βλ. `docs/preamble-library-plan.md`).

## 1. Σύνοψη

Ένα μεμονωμένο `.tex` αρχείο (fragment) δεν περιέχει preamble. Για να μεταγλωττιστεί
μόνο του, το DataTex πρέπει να του προσθέσει ένα preamble. Σήμερα αυτό γίνεται με
**πέντε ανεξάρτητους μηχανισμούς** που δεν συμφωνούν μεταξύ τους. Το αποτέλεσμα:

- Το preamble δεν φαίνεται ποτέ στον editor (σκόπιμο), αλλά ο χρήστης δεν μπορεί να
  δει ούτε ποιο preamble θα χρησιμοποιηθεί.
- Υπάρχει "αυτόματο" preamble (`fragment_preamble_cmd`), αλλά είναι **κρυφό, μη
  ρυθμίσιμο και χωρίς UI**.
- Τα ενσωματωμένα preamble templates (`BUILTIN_PREAMBLES`) **δεν είναι επιλέξιμα
  από κανένα UI**.
- Τα metadata του αρχείου (preamble επιλογή) **δεν διαβάζονται από τον compiler** για
  documents, και **δεν υπάρχει καθόλου πεδίο** για file resources.
- Το compile ενός fragment χωρίς preamble αποτυγχάνει με σφάλμα LaTeX
  (`Missing \begin{document}`), εκτός αν ο χρήστης περάσει από το Insert Basket.

Χαρακτηρισμός: **λειτουργικό αλλά εύθραυστο**. Χρειάζεται ενοποίηση σε μία πηγή
αλήθειας και ένα βασικό UI διαχείρισης.

## 2. Πώς δουλεύει σήμερα

### Ροή compile

1. Ο editor καλεί `useCompilation.handleCompile` (`src/hooks/useCompilation.ts:229`).
2. Αν το resource έχει `metadata.preamble`:
   - `builtin:*` → το frontend στέλνει `preambleOverride` από `BUILTIN_PREAMBLES`.
   - custom ID → το backend διαβάζει το αρχείο του preamble resource.
3. Αλλιώς καλεί `compile_tex` στο **ωμό fragment**, χωρίς preamble.
4. Το backend (`compile_resource_cmd`, `src-tauri/src/lib.rs:621`) τυλίγει το σώμα
   σε `\begin{document}...\end{document}` **μόνο αν** υπάρχει preamble και **μόνο αν**
   το σώμα δεν έχει ήδη `\begin{document}`.

### Πέντε πηγές preamble

| # | Πηγή | Τοποθεσία | Χρήση |
|---|------|-----------|-------|
| 1 | Auto fragment preamble (Rust, με `kpsewhich` probes) | `src-tauri/src/lib.rs:781` | Insert Basket build, New Document (auto) |
| 2 | Ενσωματωμένα templates (TS) | `src/data/preambles.ts` | Μόνο μέσω `useCompilation` για `builtin:*` |
| 3 | Hardcoded builtin fallbacks (Rust) | `src-tauri/src/lib.rs:693-698` | Όταν λείπει override |
| 4 | Preamble generator του Wizard | `src/components/wizards/preamble/generators/preambleGenerators.ts` | Μόνο insert στον editor |
| 5 | Fixture πλήρους εγγράφου | `src-tauri/src/package_studio/fixtures/preamble-default-article.tex` | Tests / Package Studio |

Επιπλέον, το `NewDocumentFromBasketModal` εξάγει preamble από τα templates
(`templatePreamble`, γραμμή 51).

## 3. Λάθη και ασυμφωνίες (με στοιχεία)

### Κρίσιμα

1. **Το `preambleId` δεν φτάνει στον compiler.**
   `compile_resource_cmd` διαβάζει `metadata.get("preamble")` (`lib.rs:637`), αλλά το
   typed save γράφει `preambleId` (`lib.rs:3346`) και το migration διαβάζει και τα δύο
   (`014_json_metadata_backfill.sql:89`). Άρα document με επιλεγμένο preamble μπορεί
   να μεταγλωττιστεί χωρίς αυτό.

2. **Τα file resources δεν έχουν καθόλου πεδίο preamble.**
   Το `FileMetadataForm` (`src/components/metadata/TypedMetadataForms.tsx:198`) δεν
   έχει selector. Το `resource_files.preamble_id` υπάρχει στη DB
   (`009_resource_preambles.sql` / `typed_metadata.rs:24`) και στο TypeScript type,
   αλλά δεν εκτίθεται και δεν διαβάζεται από το compile.

3. **Fragment χωρίς preamble αποτυγχάνει στο κανονικό compile.**
   Αν το resource δεν έχει `metadata.preamble`, το `useCompilation` καλεί `compile_tex`
   στο σώμα. Ο auto μηχανισμός `fragment_preamble_cmd` δεν χρησιμοποιείται εκτός
   Insert Basket / New Document.

4. **Δύο διαφορετικά builtin περιεχόμενα.**
   Το `builtin:article` στο `preambles.ts` είναι `FFExercises` + `nimbusserif` +
   `mtpro2` + `mathimatika`, ενώ το Rust fallback (`lib.rs:696`) δίνει απλό
   `article` + `amsmath`. Το ίδιο ID παράγει διαφορετικό αποτέλεσμα ανάλογα με το
   μονοπάτι (editor vs `compileResource()` από το graph).

5. **Λάθος encoding για XeLaTeX/LuaLaTeX.**
   Το auto preamble προσθέτει πάντα `\usepackage[utf8]{inputenc}` (`lib.rs:792`).
   Με `xelatex`/`lualatex` αυτό προκαλεί σφάλμα. Το `buildCommand` του resource
   αγνοείται στο auto preamble, και το `compile_resource_cmd` δεν περνά
   `-shell-escape` (απαραίτητο για `minted`).

### Σοβαρά

6. **Τα builtin templates δεν είναι προσβάσιμα.**
   Το `BUILTIN_PREAMBLES` χρησιμοποιείται μόνο για `getPreambleContent`. Κανένα
   dropdown δεν τα εμφανίζει. Ο selector preamble (`AdditionalMetadataForms.tsx:426`)
   δείχνει μόνο resources με `kind === "preamble"`.

7. **Το `autoDetectPreambles` setting είναι νεκρό.**
   Υπάρχει σε store/UI (`settingsStore.ts:83`, `DatabaseSettings.tsx:98`) αλλά κανένα
   code path δεν το διαβάζει.

8. **Το Preamble Wizard δεν αποθηκεύει preamble.**
   Παράγει πλήρες έγγραφο (`generateFullPreamble` τελειώνει με `\begin{document}`,
   `preambleGenerators.ts:398`) και το "Insert Preamble" το ρίχνει στον editor. Δεν
   υπάρχει "Save as preamble", ούτε τρόπος να το ξαναχρησιμοποιήσεις.

9. **Το Preamble metadata form δεν επεξεργάζεται το περιεχόμενο.**
   Το `PreambleMetadataForm` (`AdditionalMetadataForms.tsx:1346`) έχει όνομα, τύπο,
   class, πακέτα κ.λπ., αλλά **όχι** πεδίο `content`. Το πραγματικό preamble είναι το
   αρχείο στο `path`, χωρίς validation (μπορεί να περιέχει `\begin{document}`).

10. **Καμία διαχείριση preamble resources.**
    Δεν υπάρχει λίστα/CRUD view για `kind === "preamble"`. Δημιουργούνται μόνο με
    αλλαγή kind (`ResourceInspector.tsx:185`) ή import. Η DB έχει πλήρες schema
    (`resource_preambles`, junction tables) που μένει ανεκμετάλλευτο.

11. **Ο auto μηχανισμός ελέγχει μόνο 6 πακέτα.**
    `amsmath`, `amssymb`, `amsthm`, `graphicx`, `multicol`, `babel-greek`. Λείπουν
    `geometry`, `xcolor`, `hyperref`, `tikz`, `pgfplots`, `enumitem`, `booktabs`,
    `tabularx`, `multirow`, `longtable`, `siunitx`, `tcolorbox` κ.λπ. Αν λείπει ένα
    πακέτο, δεν υπάρχει graceful fallback.

### Μέτρια

12. **Καμία ένδειξη στον χρήστη.** Το log panel δεν λέει ποιο preamble
    χρησιμοποιήθηκε ούτε ποια πακέτα παραλείφθηκαν.
13. **Καμία caching.** Κάθε build τρέχει πολλά `kpsewhich` synchronously.
14. **Temp file collision.** Το `{stem}_preview.tex` (`lib.rs:713`) μπορεί να
    συγκρουστεί με πραγματικό αρχείο και απαιτεί εγγράψιμο φάκελο.
15. **Διπλό `\documentclass`.** Ο έλεγχος κοιτά μόνο `\begin{document}`, όχι
    `\documentclass`. Preamble που περιέχει `\begin{document}` ή σώμα που περιέχει
    `\documentclass` παράγει διπλές δηλώσεις.
16. **Καμία προειδοποίηση για χαμένο preamble resource.** Αν διαγραφεί το preamble,
    το compile αποτυγχάνει με "Preamble resource not found".

## 4. Τι λείπει (gaps)

- Ένα **default preamble για fragments**, ορατό και ρυθμίσιμο.
- **Engine-aware** σύνθεση preamble (pdflatex / xelatex / lualatex).
- **Package capability detection** με ασφαλή fallback (`\IfFileExists`).
- **Επιλογή preamble ανά αρχείο**, αποθηκευμένη σε ένα μόνο πεδίο.
- **Προεπισκόπηση / δοκιμαστικό compile** του preamble.
- **Βιβλιοθήκη preamble** (λίστα, δημιουργία, επεξεργασία, αντιγραφή, default).
- **Validation** (όχι `\begin{document}`, σωστό class, διαθέσιμα πακέτα).
- **Διαγνωστικά** στο compile log.
- **Migration/consistency** μεταξύ `preamble` και `preambleId`.
- Ενημέρωση documentation (`docs/user-guide/wizards.md` λέει μόνο "manage globally").

## 5. Πλάνο βελτίωσης

### Φάση 0 — Διορθώσεις χωρίς UI (προτεραιότητα)

1. Ένας resolver στο backend: `preamble` → `preambleId` → typed
   `resource_files/resource_documents.preamble_id` → `auto`.
2. Πέρασε `buildCommand` στο `fragment_preamble_cmd`. Για `xelatex`/`lualatex`:
   χωρίς `inputenc`/`fontenc`, με `fontspec` (και ελληνικό font) όταν χρειάζεται.
3. Αντικατέστησε τα hardcoded builtin strings (`lib.rs:693`) με κοινή πηγή
   (embedded template ή πάντα override από το frontend).
4. Στο compile: πέρασε `-shell-escape` από settings, χρησιμοποίησε μοναδικό temp
   file (`tempfile`) και έλεγξε και `\documentclass` και `\begin{document}`.
5. Πρόσθεσε `\IfFileExists{...}{\usepackage{...}}{}` ή προ-υπολογισμένη λίστα στο
   auto preamble, ώστε ένα λείπον πακέτο να μη σκοτώνει το build.
6. Διόρθωσε το `builtin:article` ώστε να είναι φορητό (χωρίς `FFExercises`,
   `nimbusserif`, `mtpro2`) και κράτα το σημερινό ως "Local (FFExercises)".

Αποδοχή: fragment χωρίς metadata μεταγλωττίζεται με pdflatex/xelatex/lualatex.
Document με `preambleId` χρησιμοποιεί το preamble. Το log δείχνει την πηγή.

### Φάση 1 — Επιλογή ανά αρχείο και ρυθμίσεις

1. Πρόσθεσε `Preamble` selector στο `FileMetadataForm` (ίδιο με Document):
   `Auto (fragment)`, builtin templates, custom preamble resources.
2. Αποθήκευσε σε **ένα** πεδίο (`preamble`) και συγχρόνισε το typed
   `preamble_id`. Κατάργησε τη διπλή ονομασία.
3. Settings → Compilation:
   - "Default preamble for files": Auto / builtin / custom resource.
   - "Edit auto preamble" (advanced textarea + Reset).
   - Ενεργοποίησε ή αφαίρεσε το `autoDetectPreambles`.
4. Δείξε στο log: `Preamble: auto (article, 8 packages, 2 skipped)`.
5. Κάνε το `BUILTIN_PREAMBLES` διαθέσιμο και στον Insert Basket selector.

### Φάση 2 — Preamble Manager

Νέα προβολή "Preambles" (φίλτρο `kind === "preamble"` στη Database):

- Λίστα με όνομα, τύπο, class, engines, "χρησιμοποιείται από N αρχεία", default star.
- Create: από template, από Preamble Wizard, από τρέχον αρχείο, από Package Studio.
- Edit: code editor για το περιεχόμενο, με live preview και "Test compile".
- Duplicate / Rename / Delete (με έλεγχο αναφορών).
- Set as default για files / documents.
- Export/Import `.tex` preamble.
- Validation πριν το save: όχι `\begin{document}`, ένα `\documentclass`, γνωστά
  πακέτα, σωστό encoding για το engine.

Σημείωση αρχιτεκτονικής: κράτησε **μία** βιβλιοθήκη preamble (TS module) και
αντίγραψε το ίδιο περιεχόμενο στο backend (embedded) ή ζήτα πάντα resolved content
από το frontend. Μην κρατάς τρία διαφορετικά κείμενα.

### Φάση 3 — Ποιότητα

- Tests: precedence resolver, engine handling, missing package, fragment με δικό του
  `\documentclass`, round-trip preamble resource.
- Ενημέρωση docs + user guide.
- Μετρικό: πόσα builds χρησιμοποίησαν auto preamble και πόσα απέτυχαν λόγω
  preamble (από το log).

## 6. Πώς μπορεί ο χρήστης να διαχειριστεί τα preambles

Προτεινόμενη εμπειρία, από το πιο συχνό στο πιο σπάνιο:

1. **Ανά αρχείο** — Inspector → Metadata → Preamble:
   `Auto (fragment)` ή συγκεκριμένο preamble. Δίπλα, κουμπί "View code" (read-only)
   και "Edit".
2. **Default** — Settings → Compilation → Default preamble for files. Μία επιλογή
   ισχύει για όλα τα fragments χωρίς δικό τους preamble.
3. **Βιβλιοθήκη** — Preambles view: δημιουργία από template/Wizard, επεξεργασία,
   αντιγραφή, default, διαγραφή με έλεγχο χρήσης.
4. **Γρήγορη ενέργεια** — Δεξί κλικ σε αρχείο → "Set preamble…" και
   "Preview with preamble…".
5. **Ορατότητα** — Status bar / compile log: ποιο preamble εφαρμόστηκε και ποια
   πακέτα παραλείφθηκαν.
6. **Wizard** — "Save as preamble" εκτός από "Insert", με επιλογή "preamble only"
   (χωρίς `\begin{document}`).

## 7. Αντιστοίχιση αρχείων προς αλλαγή

| Αλλαγή | Αρχεία |
|--------|--------|
| Resolver + engine + args | `src-tauri/src/lib.rs` (`compile_resource_cmd`, `fragment_preamble_cmd`) |
| Κοινά templates | `src/data/preambles.ts`, `src-tauri/src/lib.rs` |
| Ανά αρχείο επιλογή | `src/components/metadata/TypedMetadataForms.tsx`, `src/hooks/useCompilation.ts` |
| Ρυθμίσεις | `src/stores/settingsStore.ts`, `src/components/settings/DatabaseSettings.tsx` |
| Preamble Manager | `src/components/database/*`, `src/components/wizards/PreambleWizard.tsx` |
| Persistence | `src-tauri/migrations/009_resource_preambles.sql`, `src-tauri/src/lib.rs` (save/load preamble) |
| Docs | `docs/user-guide/wizards.md`, `docs/user-guide/package-gallery.md` |

## 8. Προτεινόμενη σειρά

1. Φάση 0, βήματα 1–3 (διορθώνει το βασικό πρόβλημα: fragment χωρίς preamble).
2. Φάση 1, βήματα 1–2 (ο χρήστης βλέπει και επιλέγει preamble).
3. Φάση 2, MVP (λίστα + edit + default).
4. Φάση 0, βήματα 4–6 και Φάση 3.

Εκτίμηση: Φάση 0 ≈ 1–2 ημέρες, Φάση 1 ≈ 1 ημέρα, Φάση 2 MVP ≈ 2–3 ημέρες.

## 9. Κατάσταση υλοποίησης (2026-12-14)

- [x] Resolver: `preamble` → `preambleId` → typed table → default → auto.
- [x] Engine-aware σύνθεση (pdflatex / xelatex / lualatex).
- [x] Κοινά templates στο `templates/preambles/` (frontend + backend).
- [x] Πεδίο preamble στα file resources και built-in επιλογές.
- [x] Default preamble για files στις ρυθμίσεις.
- [x] Shell escape, μοναδικό temp file, ασφαλή πακέτα, έλεγχος διπλού class.
- [x] Preambles Manager MVP (λίστα, edit, create, default, validation).
- [x] Tests για σύνθεση, built-ins, validation και επιλογές/έλλειψη preamble.
- [x] Test compile μέσα στον manager, με το engine των ρυθμίσεων.
- [x] Χρήση/usage count, rename, duplicate και delete (το `.tex` μένει στον δίσκο).
- [x] Διαγνωστικά: το compile error αναφέρει το preamble που εφαρμόστηκε.
- [x] Προειδοποίηση «Preamble resource not found» και «Use Auto» στα metadata.
- [x] Καθαρισμός ρυθμίσεων: αφαιρέθηκε το νεκρό `autoDetectPreambles`.
- [x] Συγχρονισμός `resource_preambles.content` με το αρχείο.
