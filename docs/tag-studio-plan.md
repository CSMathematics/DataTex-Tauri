# Tag Studio — Σύστημα ετικετών για όλα τα resources της βάσης

Ημερομηνία: 2026-12-17

> **Κατάσταση: πλάνο (προς έγκριση).** Δεν έχει γραφτεί κώδικας· το έγγραφο
> περιγράφει τι υπάρχει σήμερα, τι προτείνεται, τη δομή του feature και τις
> φάσεις υλοποίησης.

## 1. Στόχος

Ένα ενιαίο σύστημα tags που ισχύει για **όλα** τα resources της βάσης (αρχεία,
έγγραφα, πίνακες, σχήματα, εντολές, packages, preambles, classes, bibliography
entries) με:

1. **Γρήγορη επισήμανση** (tagging) από κάθε σημείο που βλέπει ο χρήστης ένα
   resource (Inspector, πίνακας Database, sidebar, basket).
2. **Διαχείριση tags** σε ένα αποκλειστικό workspace «Tag Studio»: rename,
   merge, delete, χρώμα, περιγραφή, ιεραρχία/ομάδες.
3. **Πλήθος αρχείων ανά tag** (συνολικά και ανά τύπο resource).
4. **Φιλτράρισμα** του πίνακα ανά tag (AND / OR / NOT), με δυνατότητα
   συνδυασμού με τα υπάρχοντα φίλτρα στηλών.
5. **Bulk λειτουργίες**: επισήμανση/αφαίρεση tag σε πολλές επιλεγμένες γραμμές.
6. Επέκταση σε «έξυπνες» λειτουργίες (saved filters, κανόνες αυτόματης
   επισήμανσης, προτάσεις) σε δεύτερο κύμα.

Στο `future_improvments.md` υπάρχει ήδη η ιδέα **«Global Tagging System»**
(§4) — αυτό το πλάνο την υλοποιεί πλήρως.

## 2. Τι υπάρχει σήμερα (audit)

| Στοιχείο | Που | Κατάσταση |
|----------|-----|-----------|
| Πίνακας `custom_tags(tag PK, created_at)` | `migrations/002_common_infrastructure.sql` | Μόνο όνομα· χωρίς χρώμα, περιγραφή, ομάδα |
| Junction tables `resource_{file,document,table,figure,command,package,class}_tags(resource_id, tag)` | migrations 003–010 | 7 αντίγραφα του ίδιου pattern, FK στο `custom_tags.tag` με `ON UPDATE CASCADE` |
| Preambles / classes | 009 / 010 | Preambles **δεν** έχουν junction table για tags |
| Bibliography | `017_bibliography_tags.sql`: `bib_tags(id, name, color)` + `bib_entry_tags` | **Ξεχωριστό** σύστημα με χρώμα· δεν μοιράζεται τα tags με τα υπόλοιπα resources |
| Rust | `src/db/typed_metadata.rs`, `typed_metadata_helpers.rs` | Save/load `custom_tags` με DELETE-all + INSERT per resource (6 αντίγραφα) |
| TS types | `src/types/typedMetadata.ts`: `customTags?: string[]` σε 6 types | `CustomTag { tag, createdAt? }` |
| UI επεξεργασία | `TypedMetadataForms.tsx`, `AdditionalMetadataForms.tsx`: `CreatableMultiSelect` | Free-text, χωρίς λίστα υπάρχοντων tags με χρώματα, χωρίς inline rename |
| Πίνακας | `src/config/columnConfig.ts`: στήλη «Tags» (`formatType: "tags"`) για files/documents/classes | Απλό text badge· όχι κλικ για φιλτράρισμα |
| Φίλτρα | `DatabaseView.tsx` `deferredColumnFilters` | Substring σε όλες τις στήλες· δεν ξεχωρίζει tag |
| Sidebar stats | `DatabaseSidebar.tsx` `tagCount` ανά collection | Απλός μετρητής |
| i18n | 9 locales (`src/locales/*`) | Υπάρχουν μόνο «Tags» / «Stats Tags» |

**Κενά:** (α) δύο παράλληλα συστήματα tags (custom vs bib), (β) καμία διαχείριση
tag ως οντότητα, (γ) καμία μέτρηση/φιλτράρισμα ανά tag σε επίπεδο βάσης,
(δ) preambles/packages/bibliography εκτός ενιαίου μοντέλου, (ε) 6 αντίγραφα
save/load κώδικα.

## 3. Αποφάσεις σχεδιασμού

### 3.1 Ένας πίνακας `tags` και ένα junction `resource_tags` (ενιαίο μοντέλο)

Αντικαθιστά το `custom_tags`, τα 7 `resource_*_tags` **και** το `bib_tags` /
`bib_entry_tags`. Όλα τα typed resources έχουν γραμμή στο `resources(id, type, …)`,
άρα ένα junction πάνω στο `resources.id` καλύπτει κάθε τύπο (και μελλοντικούς)
με **μία** υλοποίηση.

Σχέδιο (migration `025_tag_studio.sql`):

```sql
CREATE TABLE tags (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    name_key    TEXT NOT NULL UNIQUE,          -- lower/trim, για uniqueness χωρίς case-sensitivity
    color       TEXT,                           -- '#RRGGBB' ή NULL → αυτόματο από palette
    icon        TEXT,                           -- προαιρετικό (π.χ. emoji / lucide name)
    description TEXT,
    parent_id   TEXT REFERENCES tags(id) ON DELETE SET NULL,   -- ιεραρχία 1 επιπέδου (ομάδες)
    sort_order  INTEGER NOT NULL DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_tags_parent ON tags(parent_id);

CREATE TABLE resource_tags (
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(resource_id, tag_id)
);
CREATE INDEX idx_resource_tags_tag ON resource_tags(tag_id);
-- triggers: updated_at στο tags

-- View για counts με ένα query
CREATE VIEW v_tag_counts AS
SELECT t.id AS tag_id,
       COUNT(rt.resource_id) AS total,
       SUM(r.type = 'file') AS files, SUM(r.type = 'document') AS documents, …
FROM tags t LEFT JOIN resource_tags rt ON rt.tag_id = t.id
            LEFT JOIN resources r ON r.id = rt.resource_id
GROUP BY t.id;
```

Μετανάστευση δεδομένων (idempotent, μέσα στο ίδιο migration):
1. Για κάθε `tag` στο `custom_tags` → `tags(id = uuid ή slug, name, name_key)`.
2. Για κάθε ένα από τα 7 `resource_*_tags` → `INSERT OR IGNORE INTO resource_tags`.
3. Για κάθε `bib_tags` → `tags` (με `color`)· για κάθε `bib_entry_tags` →
   `resource_tags` με `resource_id = (SELECT resource_id FROM bib_sources WHERE id = entry.source_id)`
   — χρειάζεται επιβεβαίωση του mapping entry → resource (βλ. §10).
4. Conflict ονομάτων (π.χ. `Algebra` στα custom και στα bib) → merge στο ίδιο tag.

**Εναλλακτική** (να μείνουν τα per-type junction tables και να εμπλουτιστεί μόνο το
`custom_tags`): μικρότερο migration, αλλά κρατά 6 αντίγραφα κώδικα, δεν καλύπτει
preambles/bibliography και τα counts χρειάζονται UNION 7 πινάκων. **Δεν
προτείνεται**· αναφέρεται για πληρότητα.

### 3.2 Ενιαίο slice Rust `src-tauri/src/tags/`

Αντί για `tags` σκορπισμένα στα `typed_metadata*.rs`, ένα module σαν το
`bibliography/service.rs` (sqlx pool, `Result<_, String>`):

```
src-tauri/src/tags/
  mod.rs        – επαναεξάγει types, service, commands
  types.rs      – Tag, TagCounts, TagFilter, BulkTagRequest, TagMergeRequest …
  service.rs    – CRUD, counts, assign/unassign (bulk, σε transaction), merge, rename, filter query
  commands.rs   – #[tauri::command] wrappers (ή μέσα στο lib.rs όπως σήμερα)
```

Tα σημερινά `save_custom_tags`/`load_custom_tags` στα `typed_metadata*.rs`
αντικαθίστανται από κλήσεις στο service (ένα σημείο αλήθειας).

### 3.3 Tag Studio = full-area workspace (όχι modal)

Στο ίδιο επίπεδο με Package Studio / Preamble Library. Λόγος: διαχείριση
ετικετών + προεπισκόπηση affected resources + bulk εργασίες χρειάζονται πλάτος.
Είσοδοι: Sidebar → νέο activity item «Tags»· Toolbar Database → κουμπί
«Manage tags…»· ResourceInspector → σύνδεσμος δίπλα στο tag picker.

### 3.4 Φιλτράρισμα στο frontend με bulk-fetched tags

Η βάση ήδη φορτώνει όλα τα resources του ενεργού collection στον πίνακα. Τα tags
φορτώνονται **εντάξει** (bulk query, όχι per-row) και κρατούνται σε map
`resourceId → tagIds` στο store. Το φιλτράρισμα AND/OR/NOT γίνεται client-side
μέσα στο υπάρχον `useMemo` pipeline του `DatabaseView`, πριν τα column filters.
Αν το μέγεθος γίνει πρόβλημα (δεκάδες χιλιάδες rows), υπάρχει ήδη η βάση για
server-side `query_resources_by_tags` (βλ. §5.3).

## 4. Δομή οθόνης — Tag Studio

```
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Back      Tag Studio                              [+ New tag]  [Import]  [Export]  │
├──────────────────┬─────────────────────────────────────────┬────────────────────────┤
│ 🔍 Search tags   │  Name            Total  Files  Docs  …  │  Edit tag             │
│ ───────────────  │  ─────────────────────────────────────  │  Name  [ Algebra    ]  │
│ ▾ All tags   42  │  ● algebra         128     120    8      │  Color ▇▇▇▇▇▇  (palette)│
│   ★ favorites 5  │  ● hard             63      63          │  Group [ Chapter ▾ ]   │
│   ▸ algebra  128 │  ● calculus        110     104    6      │  Description [...]     │
│     ▸ derivatives│  ● tikz             41           41(fig) │  ───────────────────   │
│     ▸ limits     │  ● unused-tag       0                 0  │  Used by 128 resources │
│   ▸ geometry  22 │  ● needs-review    7       7             │  [Files 120] [Docs 8]  │
│   ▸ tikz      41 │                                         │  • Derivative def.  file│
│   ▸ 2026-exams 12│  (κλικ σε γραμμή → details, κλικ σε count│  • Limits quiz   doc   │
│ ▸ Ungrouped  10  │   → ανοίγει το Database view φιλτραρισμένο)│  …                     │
│                  │                                         │  [Save] [Merge…] [Del] │
├──────────────────┴─────────────────────────────────────────┴────────────────────────┤
│ Bulk: [ Add tag to selected… ] [ Remove tag from selected… ]   selected: 0            │
└────────────────────────────────────────────────────────────────────────────────────┘
```

Λειτουργίες ανά tag (δεξί κλικ / panel): Rename (με αντιγραφή σε όλα τα
resources), Change color, Move to group, Merge into… (επιλογή target +
preview πόσοι πόροι θα συγχωνευθούν), Delete (confirm με πλήθος affected),
Copy as… , Favorite.

## 5. Backend — Commands (Rust → Tauri)

### 5.1 Διαχείριση tags
| Command | Είσοδος | Έξοδος |
|---------|---------|--------|
| `list_tags_cmd` | `–` | `Vec<Tag>` με counts (`v_tag_counts` + children roll-up) |
| `create_tag_cmd` | `name, color?, parentId?, description?` | `Tag` (απορρίπτει duplicate `name_key`) |
| `update_tag_cmd` | `id, patch` | `Tag` (rename ενημερώνει όλα μέσω FK, όχι μετονομασία strings) |
| `delete_tag_cmd` | `id` | `affected: usize` |
| `merge_tags_cmd` | `sourceIds[], targetId` | `affected` — σε transaction, `INSERT OR IGNORE` + `DELETE source` |
| `reorder_tags_cmd` | `[{id, sortOrder, parentId}]` | `()` |
| `set_tag_favorite_cmd` | `id, fav` | `()` |
| `export_tags_cmd` / `import_tags_cmd` | JSON (`{tags:[…], assignments:[{resourcePath, tag}]}`) | Για backup / sync μεταξύ βάσεων· assignments βάσει `path` |

### 5.2 Ανάθεση σε resources
| Command | Είσοδος | Σημειώσεις |
|---------|---------|-----------|
| `get_resource_tags_bulk_cmd` | `collection? \| resourceIds?` | `HashMap<resourceId, Vec<TagRef>>` — για τον πίνακα |
| `set_resource_tags_cmd` | `resourceId, tagIds[]` | Αντικαθιστά το «delete all + insert» |
| `add_tags_to_resources_cmd` | `resourceIds[], tagIds[]` | Bulk add (transaction) |
| `remove_tags_from_resources_cmd` | `resourceIds[], tagIds[]` | Bulk remove |
| `create_and_assign_tag_cmd` | `resourceIds[], name, color?` | Inline δημιουργία από picker («Type to create») |

### 5.3 Φιλτράρισμα / αναζήτηση (optional server-side, φάση 3)
| Command | Σκοπός |
|---------|--------|
| `query_resource_ids_by_tags_cmd(filter)` | `{ allOf[], anyOf[], noneOf[], types?[] }` → ids. Χρήσιμο για Exam Generator / Basket |
| `suggest_tags_for_resource_cmd(resourceId)` | Πρόταση tags βάσει πεδίων (chapters/sections/difficulty/exercise types) ή συχνής συνύπαρξης |

Τα `load_typed_metadata_*` συνεχίζουν να επιστρέφουν `customTags` για
συμβατότητα, αλλά πλέον γεμίζουν από το `resource_tags` (ένα helper).

Ιστορικό: οι πίνακες `resource_*_history` κρατούν snapshot metadata· να
συμπεριληφθούν και τα tags στο JSON snapshot ώστε το History panel να δείχνει
αλλαγές ετικετών.

## 6. Frontend — δομή

```
src/types/tags.ts                      – Tag, TagCounts, TagFilter, TagRef
src/services/tagService.ts             – invoke wrappers
src/stores/tagStore.ts                 – tagsById, counts, resourceTags map, dirty flags
src/components/tags/
  TagStudioWorkspace.tsx               – full-area view (από §4)
  TagListItem.tsx / TagDetailsPanel.tsx
  TagPicker.tsx                        – dropdown+creatable, χρωματιστά chips, αναζήτηση, last-used
  TagChip.tsx                          – inline chip (κλικ → φίλτρο, x → remove)
  TagColumnCell.tsx                    – renderer για στήλη «Tags» του DatabaseView
  TagFilterBar.tsx                     – ενεργά φίλτρα (AND/OR/NOT chips) πάνω από τον πίνακα
  BulkTagMenu.tsx                      – context menu / toolbar για bulk tag-untag
  MergeTagsDialog.tsx / DeleteTagDialog.tsx
src/components/database/DatabaseSidebar.tsx – νέο section «Tags» με counts (κλικ → φίλτρο)
src/components/database/DatabaseView.tsx      – tag filter πριν τα column filters, στήλη Tags clickable,
                                                 multi-select → bulk tagging
src/components/metadata/*Forms.tsx            – αντικατάσταση CreatableMultiSelect → TagPicker
src/components/bibliography/*                 – χρήση κοινού TagPicker (κατάργηση bib-specific)
src/locales/{el,en,de,es,fr,it,ja,pt,ru,zh-CN}/ – κλειδιά `tags.*`
```

Το `columnConfig.ts` αποκτά `formatType: "tagChips"` (ή reused `"tags"` με νέο
renderer) για **όλους** τους τύπους resources, όχι μόνο files/documents/classes.

## 7. Λίστα λειτουργιών (MVP vs επόμενα κύματα)

### Κύμα 1 — MVP (απαραίτητο)
- [ ] Ενιαίο μοντέλο δεδομένων + migration + merge bib/custom tags
- [ ] Rust service + commands (CRUD, counts, assign, bulk)
- [ ] Tag Studio: λίστα με counts, δημιουργία/rename/χρώμα/περιγραφή, delete, merge
- [ ] TagPicker σε όλα τα metadata forms· inline «create & assign»
- [ ] Στήλη Tags με κλικ → φίλτρο· TagFilterBar AND / OR / NOT
- [ ] Sidebar: section «Tags» με counts ανά collection
- [ ] Bulk add/remove σε επιλεγμένες γραμμές πίνακα
- [ ] i18n σε 10 locales (τουλάχιστον el/en πλήρως, τα υπόλοιπα fallback στο en)
- [ ] History snapshot περιλαμβάνει tags

### Κύμα 2 — Διαχείριση & παραγωγικότητα
- [ ] Ομάδες / ιεραρχία 1 επιπέδου (parent tag) με roll-up counts
- [ ] Favorites και «Recently used» στον picker
- [ ] Drag resource(s) από τον πίνακα πάνω σε tag της sidebar → ανάθεση
- [ ] «Ungrouped» / «Unused (0)» έτοιμα views· εύρεση διπλότυπων (case/τυπογραφικά)
- [ ] Export/Import JSON (backup, συγχρονισμός μεταξύ βάσεων)
- [ ] Σειρά εμφάνισης (sort_order) με drag & drop
- [ ] Keyboard: `Ctrl+Shift+T` = tag selected· πλοήγηση στα φίλτρα με βέλη
- [ ] VisualGraphView: χρώμα κόμβων ανά tag, φίλτρο γραφήματος ανά tag
- [ ] Insert Basket / New Document from Basket: ένδειξη tags στα items, φιλτράρισμα

### Κύμα 3 — «Έξυπνες» λειτουργίες (ιδέες)
- [ ] **Saved filters / Smart collections**: αποθήκευση φίλτρου tags ως εικονική
      συλλογή στο sidebar («Άλυτα άσκησης κεφαλαίου 3» = `file & chapter:3 & !solved`)
- [ ] **Κανόνες αυτόματης επισήμανσης**: «αν difficulty ≥ 4 → tag `hard`», «αν
      χρησιμοποιεί tikzpicture → tag `tikz`». Εφαρμογή σε import/save, με
      εμφανή επισήμανση «auto» και δυνατότητα override
- [ ] **Προτάσεις tags** βάσει συχνής συνύπαρξης («όσοι έχουν `limits` έχουν και
      `derivatives`») και βάσει πεδίων metadata (chapter/section → tag)
- [ ] **Στατιστικά**: usage over time (από `resource_tags.created_at`),
      co-occurrence matrix, «tags per resource» κατανομή
- [ ] **Exam Generator integration**: επιλογή ασκήσεων με tag filter (συνδέεται
      με μελλοντικό Exam Generator στο `future_improvments.md` §4)
- [ ] **AI suggestions**: από τον υπάρχοντα AI assistant, πρόταση tags από το
      περιεχόμενο LaTeX (offline rule-based πρώτα, AI προαιρετικά)
- [ ] **Tag aliases / συνώνυμα** για merge χωρίς απώλεια αναζήτησης

### Επιπλέον νέες ιδέες (προτεινόμενες)
- [ ] **Virtual tag folders στο tree**: τα tags ως εικονικοί φάκελοι δίπλα στα
      κανονικά folders της συλλογής (drag & drop προσθήκης, ίδια συμπεριφορά
      με folder).
- [ ] **Tag pipeline / status**: ειδική κατηγορία tag (π.χ. `todo` →
      `needs-review` → `done`) με μία μόνο τιμή ανά resource και προβολή
      Kanban ανά status.
- [ ] **Tag-scoped ενέργειες**: compile / export / print όλων των resources
      ενός tag ή φίλτρου tags (π.χ. «φτιάξε PDF με όλες τις ασκήσεις
      `hard`+`exam`»), μέσω υπάρχοντος compile pipeline.
- [ ] **Γρήγορη επισήμανση από Command Palette / πληκτρολόγιο**: `Ctrl+K` →
      «Tag selected as…» με fuzzy αναζήτηση και δημιουργία inline.
- [ ] **Tag suggestions από filename / chapter / metadata**: προτεινόμενα
      tags στο picker («Συχνά μαζί», «Ίδιο chapter») χωρίς AI.
- [ ] **Tag inspector στο PDF viewer / search**: όταν βλέπεις αποτέλεσμα
      αναζήτησης, κουμπί άμεσης προσθήκης tag χωρίς άνοιγμα Inspector.
- [ ] **Έλεγχος υγείας tags**: orphan/unused tags, σχεδόν-διπλότυπα
      (case/τονικά/πληθυντικός), tags χωρίς χρώμα, προτάσεις καθαρισμού.
- [ ] **Tag dashboard**: heatmap χρήσης ανά collection/τύπο, top tags,
      «tags per resource» διάγραμμα.
- [ ] **Tag presets / πρότυπα**: αποθήκευση ενός συνόλου tags (π.χ.
      «exam-2026») και εφαρμογή του σε πολλά resources με μία ενέργεια.
- [ ] **Tag-level shortcuts / pinned filters**: καρφίτσωμα φίλτρου tag στην
      sidebar για γρήγορη εναλλαγή (π.χ. `★ hard`, `★ unsolved`).
- [ ] **Interoperability**: import/export tags σε μορφή που διαβάζουν άλλα
      εργαλεία (Obsidian frontmatter, Zotero tags) και αντιστρόφως.
- [ ] **Tag-to-tag relations**: `related` / `prerequisite` σχέσεις μεταξύ
      tags (π.χ. `derivatives` → prerequisite `limits`) και προβολή στο
      VisualGraphView.

## 7.1 Ανοιχτές τεχνικές λεπτομέρειες (να επιβεβαιωθούν στη Φάση 0)
- Το `bib_entries` δεν έχει `resource_id`· η γέφυρα είναι
  `bib_entries.source_id → bib_sources.resource_id`. Όταν `bib_sources.resource_id`
  είναι NULL (π.χ. import χωρίς αντίστοιχο resource), το tag του entry θα
  γίνεται orphan ή θα πρέπει να δημιουργηθεί resource του τύπου `bibliography`.
  Η Φάση 0 πρέπει να μετρήσει πόσα τέτοια entries υπάρχουν.
- Το bibliography workspace (`BibliographyWorkspace.tsx`, `bibliography/service.rs`)
  χρησιμοποιεί `bib_tags`/`bib_entry_tags`· η αλλαγή πρέπει να γίνει μαζί με
  το migration ώστε να μη σπάσει το υπάρχον UI.
- Τα tags ζουν μέσα στο`.db` του project (per-database), όπως και όλα τα
  υπόλοιπα metadata.

## 8. Φάσεις υλοποίησης

| Φάση | Περιεχόμενο | Αρχεία | Εκτ. |
|------|-------------|--------|------|
| **0. Audit & fixtures** | Επιβεβαίωση entry→resource mapping για bib· snapshot πριν/μετά σε test DB· vitest fixtures | `src-tauri/migrations`, tests | 0.5d |
| **1. Migration + Rust service** | `025_tag_studio.sql`, `tags/` module, commands, register στο `lib.rs`, αντικατάσταση helpers σε `typed_metadata*.rs`, history snapshot | `src-tauri/src/tags/*`, `lib.rs`, `db/*` | 2d |
| **2. Picker & columns** | `TagPicker`, `TagChip`, `TagColumnCell`, `tagStore`, integration σε metadata forms, bibliography panel | `src/components/tags/*`, `src/stores/tagStore.ts`, `src/services/tagService.ts`, forms | 2d |
| **3. Filtering & bulk** | TagFilterBar AND/OR/NOT, sidebar section, context-menu bulk, κλικ σε στήλη | `DatabaseView.tsx`, `DatabaseSidebar.tsx`, `columnConfig.ts` | 1.5d |
| **4. Tag Studio UI** | Workspace, details panel, merge/delete dialogs, groups, favorites | `TagStudioWorkspace.tsx` κ.λπ., `App.tsx` view routing | 2.5d |
| **5. i18n, tests, docs** | 10 locales, vitest + cargo tests, `docs/user-guide/tags.md`, README feature | locales, tests, docs | 1d |
| **6. (Κύμα 2)** | export/import, drag-to-tag, VisualGraph coloring, basket integration, shortcuts | — | 2–3d |
| **7. (Κύμα 3)** | saved filters, rules, suggestions, stats | — | ανά feature |

Μέγιστο κρίσιμο μονοπάτι: 1 → 2 → 3 → 4 (≈ 8–9 μέρες). Η σειρά επιτρέπει σε
κάθε φάση να είναι λειτουργικά χρήσιμη (π.χ. μετά τη φάση 3 ο χρήστης έχει ήδη
φιλτράρισμα ανά tag χωρίς το Studio).

## 9. Έλεγχος & κριτήρια αποδοχής

**Rust (cargo test):**
- Migration 025 σε DB με custom + bib tags → τα counts συμφωνούν, κανένα orphan.
- Rename ενημερώνει όλα τα assignments (FK) χωρίς να χάνεται τίποτα.
- Merge 3 tags σε 1 → sum counts σωστό, πηγές διαγραμμένες, κανένα duplicate.
- Bulk add/remove σε 500 ids → transaction, `created_at` μόνο στους νέους.

**Frontend (vitest):**
- `TagFilterBar`: AND/OR/NOT συνδυασμοί με dataset 300 rows.
- `DatabaseView`: κλικ σε chip → φίλτρο· bulk add σε multi-select → store
  ενημερώνεται· clear filters.
- `TagStudioWorkspace`: rename/delete/merge mocks → σωστά invokes και optimistic update.
- Column renderer: κενά tags, πολλά tags (truncation «+3»).

**Χειροκίνητα:** να μπορεί ο χρήστης να (α) προσθέσει tag σε file από τον
Inspector, (β) να το δει αμέσως ως chip στη στήλη και στο sidebar με count,
(γ) να φιλτράρει AND/OR/NOT, (δ) να κάνει merge δύο tags, (ε) να δει το tag
σε bibliography entry και να το φιλτράρει μαζί με files.

**Παράμετροι επιδόσεων:** `get_resource_tags_bulk_cmd` σε collection 5k
resources < 50 ms· φιλτράρισμα 5k rows client-side < 16 ms (να προστεθεί
περίπτωση στα `scripts/` perf scripts και στο PERF.md).

## 10. Ανοιχτά ερωτήματα (χρειάζομαι την απάντησή σου πριν τη Φάση 1)

1. **Ενοποίηση με bibliography tags**: OK να συγχωνευθούν `bib_tags` στο ενιαίο
   σύστημα; (Προτείνω ναι· χάνεται μόνο το per-entry tag text που ήδη
   προκύπτει από το junction.)
2. **Ιεραρχία**: ιεραρχία 1 επιπέδου (ομάδες) αρκεί, ή θες πλήρες tree
   (nested tags, inheritance counts); Το πλάνο προτείνει 1 επίπεδο στην Φάση 4
   και πλήρες tree αργότερα αν χρειαστεί.
3. **Χρώματα**: σταθερή palette 12–16 χρωμάτων με αυτόματη ανάθεση σε νέα tags
   (όπως στο TagStudio.app / Zotero), ή ελεύθερο color picker;
4. **Delete tag**: το «Delete» αφαίρει και όλες τις αναφορές (με confirm) — ή
   προτιμάς «Archive/Hide» ως πρώτη επιλογή;
5. **Σύνδεση με Exam Generator / Basket**: θέλεις τα tags να είναι διαθέσιμα ως
   κριτήριο επιλογής ασκήσεων από την αρχή (Φάση 3) ή να μπει μετά;
6. **Per-database tags ή global**: τα tags ζουν σε κάθε `.db` αρχείο όπως τα
   υπόλοιπα (προτείνω ναι — συνεπές με το «κάθε βάση έχει τα μεταδεδομένα της»).

## 11. Ρίσκα

- **Migration σε παλιές βάσεις**: παλιές εκδόσεις DataTex ανοίγουν την ίδια βάση
  χωρίς να ξέρουν το 025 → να κρατηθεί το migration **προσθετικό** (νέοι
  πίνακες, δεν πειράζονται οι παλιοί) ώστε παλιά builds να μην σπάσουν, και το
  rollback να είναι «αγνοείς τους νέους πίνακες».
- **Συμβατότητα `customTags` στα typed metadata**: να συνεχίσει να γεμίζει ώστε
  η έκφραση του history panel και τα exported JSON να μην αλλάξουν σχήμα.
- **Παράλληλες εργασίες**: το `future_improvments.md` και το `docs/README.md`
  να ενημερωθούν ώστε να μην ξανα-σχεδιαστεί το ίδιο feature.

## 12. Σύνοψη

- Ένα `tags` + ένα `resource_tags` για όλα τα resources, με migration που
  φέρνει μέσα και τα bibliography tags.
- Rust `tags/` service με CRUD, counts, bulk assign, merge, rename.
- Tag Studio full-area workspace + TagPicker παντού + φιλτράρισμα AND/OR/NOT
  στον πίνακα + bulk tagging + sidebar counts.
- 4 φάσεις για MVP (~8–9 μέρες), 2 ακόμα κύματα με smart filters, κανόνες,
  προτάσεις και στατιστικά.
