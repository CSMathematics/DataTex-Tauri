-- ============================================================================
-- Tag Studio: unified tags + resource_tags junction
-- Unifies custom_tags + 7 resource_*_tags junctions + bib_tags.
-- Additive: old tables are left in place for backward compatibility.
-- ============================================================================

CREATE TABLE IF NOT EXISTS tags (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    name_key    TEXT NOT NULL UNIQUE,
    color       TEXT,
    icon        TEXT,
    description TEXT,
    parent_id   TEXT REFERENCES tags(id) ON UPDATE CASCADE ON DELETE SET NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    archived    INTEGER NOT NULL DEFAULT 0,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tags_parent ON tags(parent_id);
CREATE INDEX IF NOT EXISTS idx_tags_archived ON tags(archived);

CREATE TABLE IF NOT EXISTS resource_tags (
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    tag_id      TEXT NOT NULL REFERENCES tags(id) ON UPDATE CASCADE ON DELETE CASCADE,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(resource_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_resource_tags_tag ON resource_tags(tag_id);

-- Internal marker so replaying this migration never re-imports old legacy names
-- after the user renamed or deleted tags.
CREATE TABLE IF NOT EXISTS _tag_studio_state (
    key        TEXT PRIMARY KEY NOT NULL,
    value      TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TRIGGER IF NOT EXISTS update_tags_timestamp
AFTER UPDATE ON tags
BEGIN
    UPDATE tags SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id;
END;

-- ============================================================================
-- Data migration
-- ============================================================================

-- 1. custom_tags -> tags (deterministic palette color from name length)
INSERT OR IGNORE INTO tags (id, name, name_key, color, sort_order)
SELECT lower(hex(randomblob(16))),
       trim(tag),
       lower(trim(tag)),
       CASE (length(trim(tag)) % 12)
           WHEN 0 THEN '#e8590c' WHEN 1 THEN '#d6336c' WHEN 2 THEN '#7950f2'
           WHEN 3 THEN '#4263eb' WHEN 4 THEN '#1c7ed6' WHEN 5 THEN '#0ca678'
           WHEN 6 THEN '#74b816' WHEN 7 THEN '#f08c00' WHEN 8 THEN '#f76707'
           WHEN 9 THEN '#ae3ec9' WHEN 10 THEN '#1098ad' ELSE '#e03131'
       END,
       0
FROM custom_tags
WHERE trim(tag) != ''
  AND NOT EXISTS (SELECT 1 FROM _tag_studio_state WHERE key = 'legacy_imported');

-- 2. bib_tags -> tags (keep existing color; merge duplicate names)
INSERT OR IGNORE INTO tags (id, name, name_key, color, sort_order)
SELECT lower(hex(randomblob(16))),
       trim(name),
       lower(trim(name)),
       COALESCE(color,
           CASE (length(trim(name)) % 12)
               WHEN 0 THEN '#e8590c' WHEN 1 THEN '#d6336c' WHEN 2 THEN '#7950f2'
               WHEN 3 THEN '#4263eb' WHEN 4 THEN '#1c7ed6' WHEN 5 THEN '#0ca678'
               WHEN 6 THEN '#74b816' WHEN 7 THEN '#f08c00' WHEN 8 THEN '#f76707'
               WHEN 9 THEN '#ae3ec9' WHEN 10 THEN '#1098ad' ELSE '#e03131'
           END),
       0
FROM bib_tags
WHERE trim(name) != ''
  AND NOT EXISTS (SELECT 1 FROM _tag_studio_state WHERE key = 'legacy_imported');

-- 3. Seven resource junction tables -> resource_tags
INSERT OR IGNORE INTO resource_tags (resource_id, tag_id)
SELECT j.resource_id, t.id
FROM resource_file_tags j
JOIN tags t ON t.name_key = lower(trim(j.tag))
WHERE NOT EXISTS (SELECT 1 FROM _tag_studio_state WHERE key = 'legacy_imported');

INSERT OR IGNORE INTO resource_tags (resource_id, tag_id)
SELECT j.resource_id, t.id
FROM resource_document_tags j
JOIN tags t ON t.name_key = lower(trim(j.tag))
WHERE NOT EXISTS (SELECT 1 FROM _tag_studio_state WHERE key = 'legacy_imported');

INSERT OR IGNORE INTO resource_tags (resource_id, tag_id)
SELECT j.resource_id, t.id
FROM resource_table_tags j
JOIN tags t ON t.name_key = lower(trim(j.tag))
WHERE NOT EXISTS (SELECT 1 FROM _tag_studio_state WHERE key = 'legacy_imported');

INSERT OR IGNORE INTO resource_tags (resource_id, tag_id)
SELECT j.resource_id, t.id
FROM resource_figure_tags j
JOIN tags t ON t.name_key = lower(trim(j.tag))
WHERE NOT EXISTS (SELECT 1 FROM _tag_studio_state WHERE key = 'legacy_imported');

INSERT OR IGNORE INTO resource_tags (resource_id, tag_id)
SELECT j.resource_id, t.id
FROM resource_command_tags j
JOIN tags t ON t.name_key = lower(trim(j.tag))
WHERE NOT EXISTS (SELECT 1 FROM _tag_studio_state WHERE key = 'legacy_imported');

INSERT OR IGNORE INTO resource_tags (resource_id, tag_id)
SELECT j.resource_id, t.id
FROM resource_package_tags j
JOIN tags t ON t.name_key = lower(trim(j.tag))
WHERE NOT EXISTS (SELECT 1 FROM _tag_studio_state WHERE key = 'legacy_imported');

INSERT OR IGNORE INTO resource_tags (resource_id, tag_id)
SELECT j.resource_id, t.id
FROM resource_class_tags j
JOIN tags t ON t.name_key = lower(trim(j.tag))
WHERE NOT EXISTS (SELECT 1 FROM _tag_studio_state WHERE key = 'legacy_imported');

-- 4. bib_entry_tags now points at unified tags.id (names merged above)
INSERT OR IGNORE INTO _tag_studio_state (key, value)
VALUES ('legacy_imported', '025_tag_studio');

DROP VIEW IF EXISTS v_tag_counts;
CREATE TABLE IF NOT EXISTS bib_entry_tags_unified (
    entry_id TEXT NOT NULL,
    tag_id TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(entry_id, tag_id),
    FOREIGN KEY(entry_id) REFERENCES bib_entries(id) ON DELETE CASCADE,
    FOREIGN KEY(tag_id) REFERENCES tags(id) ON UPDATE CASCADE ON DELETE CASCADE
);

INSERT OR IGNORE INTO bib_entry_tags_unified (entry_id, tag_id, created_at)
SELECT et.entry_id, t.id, et.created_at
FROM bib_entry_tags et
LEFT JOIN bib_tags bt ON bt.id = et.tag_id
JOIN tags t ON t.name_key = lower(trim(COALESCE(bt.name, (SELECT t2.name FROM tags t2 WHERE t2.id = et.tag_id))));

DROP TABLE bib_entry_tags;
ALTER TABLE bib_entry_tags_unified RENAME TO bib_entry_tags;
CREATE INDEX IF NOT EXISTS idx_bib_entry_tags_tag ON bib_entry_tags(tag_id);

-- Counts per tag, one row per tag.
CREATE VIEW IF NOT EXISTS v_tag_counts AS
SELECT t.id AS tag_id,
       COUNT(rt.resource_id) AS total,
       COALESCE(SUM(CASE WHEN r.type = 'file' THEN 1 ELSE 0 END), 0) AS files,
       COALESCE(SUM(CASE WHEN r.type = 'document' THEN 1 ELSE 0 END), 0) AS documents,
       COALESCE(SUM(CASE WHEN r.type = 'table' THEN 1 ELSE 0 END), 0) AS tables,
       COALESCE(SUM(CASE WHEN r.type = 'figure' THEN 1 ELSE 0 END), 0) AS figures,
       COALESCE(SUM(CASE WHEN r.type = 'command' THEN 1 ELSE 0 END), 0) AS commands,
       COALESCE(SUM(CASE WHEN r.type = 'package' THEN 1 ELSE 0 END), 0) AS packages,
       COALESCE(SUM(CASE WHEN r.type = 'class' THEN 1 ELSE 0 END), 0) AS classes,
       COALESCE(SUM(CASE WHEN r.type = 'preamble' THEN 1 ELSE 0 END), 0) AS preambles,
       COALESCE(SUM(CASE WHEN r.type = 'bibliography' THEN 1 ELSE 0 END), 0) AS bibliography,
       (SELECT COUNT(*) FROM bib_entry_tags bet WHERE bet.tag_id = t.id) AS bib_entries
FROM tags t
LEFT JOIN resource_tags rt ON rt.tag_id = t.id
LEFT JOIN resources r ON r.id = rt.resource_id
GROUP BY t.id;
