-- ============================================================================
-- Explicit tag groups.
-- A group is a tags row marked by membership in tag_groups. Groups are used
-- only for organizing tags and are never assigned to resources.
-- ============================================================================

CREATE TABLE IF NOT EXISTS tag_groups (
    tag_id     TEXT PRIMARY KEY NOT NULL REFERENCES tags(id) ON UPDATE CASCADE ON DELETE CASCADE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Existing parent tags that already have children become explicit groups.
INSERT OR IGNORE INTO tag_groups (tag_id)
SELECT DISTINCT parent_id
FROM tags
WHERE parent_id IS NOT NULL;
