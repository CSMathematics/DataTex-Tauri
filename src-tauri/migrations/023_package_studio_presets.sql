-- ============================================================================
-- Package Studio reusable presets
--
-- Presets are deliberately separate from resource_packages: the latter owns
-- tracked .sty resources, while this table stores versioned builder state.
-- ============================================================================

CREATE TABLE IF NOT EXISTS package_studio_presets (
    id TEXT PRIMARY KEY NOT NULL,
    schema_version INTEGER NOT NULL DEFAULT 1 CHECK(schema_version >= 1),
    builder_id TEXT NOT NULL,
    builder_version INTEGER NOT NULL CHECK(builder_version >= 1),
    name TEXT NOT NULL,
    description TEXT,
    scope TEXT NOT NULL CHECK(scope IN ('app', 'collection', 'project', 'document')),
    scope_key TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(tags_json)),
    payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
    required_packages_json TEXT NOT NULL DEFAULT '[]'
        CHECK(json_valid(required_packages_json)),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(scope, scope_key, builder_id, name)
);

CREATE INDEX IF NOT EXISTS idx_package_studio_presets_builder
    ON package_studio_presets(builder_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_package_studio_presets_scope
    ON package_studio_presets(scope, scope_key, updated_at DESC);

CREATE TRIGGER IF NOT EXISTS update_package_studio_presets_timestamp
AFTER UPDATE ON package_studio_presets
BEGIN
    UPDATE package_studio_presets
    SET updated_at = CURRENT_TIMESTAMP
    WHERE id = NEW.id;
END;
