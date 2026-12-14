-- ============================================================================
-- 024: Local file history
--
-- Versioned snapshots of the documents edited in the editor. This table backs
-- the History sidebar (src-tauri/src/history.rs). It is deliberately separate
-- from `resource_file_history`: that table only exists for rows tracked in the
-- `resources` table, while the editor also opens files that were never
-- imported into a collection.
--
-- `file_path` stores the same identifier the editor uses for tabs: the
-- resource path (e.g. "main.tex") for collection documents and the absolute
-- path for files opened outside a collection.
-- ============================================================================

CREATE TABLE IF NOT EXISTS file_history (
    id TEXT PRIMARY KEY NOT NULL,
    file_path TEXT NOT NULL,
    content TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    summary TEXT,
    is_manual_snapshot INTEGER NOT NULL DEFAULT 0
        CHECK(is_manual_snapshot IN (0, 1)),
    -- Stored as UTC. `strftime` keeps the "YYYY-MM-DD HH:MM:SS" shape of
    -- CURRENT_TIMESTAMP without relying on the connection's clock format.
    created_at DATETIME NOT NULL DEFAULT (
        strftime('%Y-%m-%d %H:%M:%S', 'now')
    )
);

-- History is always read per file, newest first.
CREATE INDEX IF NOT EXISTS idx_file_history_path_created
    ON file_history(file_path, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_file_history_manual
    ON file_history(file_path, is_manual_snapshot);
