use crate::tags::types::{CreateTagRequest, Tag, UpdateTagRequest};
use sqlx::{Row, Sqlite, SqlitePool, Transaction};
use std::collections::{BTreeSet, HashMap};
use uuid::Uuid;

use super::types::TAG_PALETTE;

pub fn name_key(name: &str) -> String {
    name.trim().to_lowercase()
}

/// Deterministic palette color for a tag name.
pub fn auto_color(name: &str) -> String {
    let key = name_key(name);
    let hash = key.bytes().fold(0usize, |acc, b| {
        acc.wrapping_mul(31).wrapping_add(b as usize)
    });
    TAG_PALETTE[hash % TAG_PALETTE.len()].to_string()
}

fn row_to_tag(row: &sqlx::sqlite::SqliteRow) -> Tag {
    let color: Option<String> = row.try_get("color").ok().flatten();
    let name: String = row.try_get("name").unwrap_or_default();
    Tag {
        id: row.try_get("id").unwrap_or_default(),
        name_key: row.try_get("name_key").unwrap_or_default(),
        color: Some(color.unwrap_or_else(|| auto_color(&name))),
        icon: row.try_get("icon").ok().flatten(),
        description: row.try_get("description").ok().flatten(),
        parent_id: row.try_get("parent_id").ok().flatten(),
        is_group: row.try_get::<i64, _>("is_group").unwrap_or(0) != 0,
        sort_order: row.try_get("sort_order").unwrap_or(0),
        is_favorite: row.try_get::<i64, _>("is_favorite").unwrap_or(0) != 0,
        archived: row.try_get::<i64, _>("archived").unwrap_or(0) != 0,
        created_at: row.try_get("created_at").ok().flatten(),
        updated_at: row.try_get("updated_at").ok().flatten(),
        total: row.try_get("total").unwrap_or(0),
        files: row.try_get("files").unwrap_or(0),
        documents: row.try_get("documents").unwrap_or(0),
        tables: row.try_get("tables").unwrap_or(0),
        figures: row.try_get("figures").unwrap_or(0),
        commands: row.try_get("commands").unwrap_or(0),
        packages: row.try_get("packages").unwrap_or(0),
        classes: row.try_get("classes").unwrap_or(0),
        preambles: row.try_get("preambles").unwrap_or(0),
        bibliography: row.try_get("bibliography").unwrap_or(0),
        bib_entries: row.try_get("bib_entries").unwrap_or(0),
        name,
    }
}

const TAG_SELECT: &str = "SELECT t.id, t.name, t.name_key, t.color, t.icon, t.description,
        t.parent_id, CASE WHEN EXISTS (SELECT 1 FROM tag_groups g WHERE g.tag_id = t.id)
            THEN 1 ELSE 0 END AS is_group,
        t.sort_order, t.is_favorite, t.archived, t.created_at, t.updated_at,
        COALESCE(c.total, 0) AS total,
        COALESCE(c.files, 0) AS files,
        COALESCE(c.documents, 0) AS documents,
        COALESCE(c.tables, 0) AS tables,
        COALESCE(c.figures, 0) AS figures,
        COALESCE(c.commands, 0) AS commands,
        COALESCE(c.packages, 0) AS packages,
        COALESCE(c.classes, 0) AS classes,
        COALESCE(c.preambles, 0) AS preambles,
        COALESCE(c.bibliography, 0) AS bibliography,
        COALESCE(c.bib_entries, 0) AS bib_entries
     FROM tags t
     LEFT JOIN v_tag_counts c ON c.tag_id = t.id";

pub async fn list_tags(pool: &SqlitePool) -> Result<Vec<Tag>, String> {
    let sql = format!(
        "{} ORDER BY (t.parent_id IS NOT NULL), t.sort_order, lower(t.name)",
        TAG_SELECT
    );
    let rows = sqlx::query(&sql)
        .fetch_all(pool)
        .await
        .map_err(|e| format!("Failed to list tags: {e}"))?;
    Ok(rows.iter().map(row_to_tag).collect())
}

async fn get_tag(pool: &SqlitePool, id: &str) -> Result<Tag, String> {
    let sql = format!("{} WHERE t.id = ?", TAG_SELECT);
    let row = sqlx::query(&sql)
        .bind(id)
        .fetch_optional(pool)
        .await
        .map_err(|e| format!("Failed to load tag: {e}"))?
        .ok_or_else(|| "Tag not found".to_string())?;
    Ok(row_to_tag(&row))
}

/// Groups are one level deep: a parent must exist, must not itself have a
/// parent, must not be archived, and must not be the tag being edited.
async fn validate_parent(
    pool: &SqlitePool,
    parent_id: &str,
    tag_id: Option<&str>,
) -> Result<(), String> {
    if tag_id == Some(parent_id) {
        return Err("A tag cannot be its own group".to_string());
    }
    let parent: Option<(Option<String>, i64, i64)> = sqlx::query_as(
        "SELECT parent_id, archived,
                CASE WHEN EXISTS (SELECT 1 FROM tag_groups g WHERE g.tag_id = tags.id)
                     THEN 1 ELSE 0 END AS is_group
         FROM tags WHERE id = ?",
    )
    .bind(parent_id)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;
    let Some((parent_parent, archived, is_group)) = parent else {
        return Err("Group not found".to_string());
    };
    if is_group == 0 {
        return Err("Tags can only be grouped under a group".to_string());
    }
    if archived != 0 {
        return Err("Cannot use an archived group".to_string());
    }
    if parent_parent.is_some() {
        return Err("Groups are one level deep".to_string());
    }
    if let Some(tag_id) = tag_id {
        let tag_is_group: i64 = sqlx::query_scalar(
            "SELECT CASE WHEN EXISTS (SELECT 1 FROM tag_groups g WHERE g.tag_id = ?)
                         THEN 1 ELSE 0 END FROM tags WHERE id = ?",
        )
        .bind(tag_id)
        .bind(tag_id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?
        .unwrap_or(0);
        if tag_is_group != 0 {
            return Err("A group cannot be moved into another group".to_string());
        }
    }
    Ok(())
}

pub async fn create_tag(pool: &SqlitePool, request: CreateTagRequest) -> Result<Tag, String> {
    let name = request.name.trim().to_string();
    if name.is_empty() {
        return Err("Tag name is required".to_string());
    }
    let key = name_key(&name);
    let exists: Option<String> = sqlx::query_scalar("SELECT id FROM tags WHERE name_key = ?")
        .bind(&key)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;
    if exists.is_some() {
        return Err(format!("Tag '{name}' already exists"));
    }
    let parent = request
        .parent_id
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string);
    if request.is_group && parent.is_some() {
        return Err("A group cannot be inside another group".to_string());
    }
    if let Some(parent_id) = &parent {
        validate_parent(pool, parent_id, None).await?;
    }
    let id = Uuid::new_v4().to_string();
    let color = request
        .color
        .map(|c| c.trim().to_string())
        .filter(|c| !c.is_empty())
        .unwrap_or_else(|| auto_color(&name));
    let description = request
        .description
        .map(|d| d.trim().to_string())
        .filter(|d| !d.is_empty());
    let icon = request
        .icon
        .map(|i| i.trim().to_string())
        .filter(|i| !i.is_empty());
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    sqlx::query(
        "INSERT INTO tags (id, name, name_key, color, icon, description, parent_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&key)
    .bind(&color)
    .bind(&icon)
    .bind(&description)
    .bind(&parent)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to create tag: {e}"))?;
    if request.is_group {
        sqlx::query("INSERT INTO tag_groups (tag_id) VALUES (?)")
            .bind(&id)
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("Failed to create group: {e}"))?;
    }
    tx.commit().await.map_err(|e| e.to_string())?;
    get_tag(pool, &id).await
}

pub async fn update_tag(pool: &SqlitePool, request: UpdateTagRequest) -> Result<Tag, String> {
    let existing = get_tag(pool, &request.id).await?;
    let mut name = existing.name.clone();
    let mut key = existing.name_key.clone();
    if let Some(next_name) = request.name {
        let trimmed = next_name.trim().to_string();
        if trimmed.is_empty() {
            return Err("Tag name is required".to_string());
        }
        let next_key = name_key(&trimmed);
        if next_key != key {
            let conflict: Option<String> =
                sqlx::query_scalar("SELECT id FROM tags WHERE name_key = ? AND id != ?")
                    .bind(&next_key)
                    .bind(&request.id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| e.to_string())?;
            if conflict.is_some() {
                return Err(format!("Tag '{trimmed}' already exists"));
            }
        }
        name = trimmed;
        key = next_key;
    }
    let color = match request.color {
        Some(c) => Some(c.trim().to_string()).filter(|c| !c.is_empty()),
        None => existing.color,
    };
    let icon = match request.icon {
        Some(i) => Some(i.trim().to_string()).filter(|i| !i.is_empty()),
        None => existing.icon,
    };
    let description = match request.description {
        Some(d) => Some(d.trim().to_string()).filter(|d| !d.is_empty()),
        None => existing.description,
    };
    let parent_id = match request.parent_id {
        Some(p) => {
            let p = p.trim().to_string();
            if p.is_empty() {
                None
            } else {
                if existing.is_group {
                    return Err("A group cannot be moved into another group".to_string());
                }
                validate_parent(pool, &p, Some(&request.id)).await?;
                Some(p)
            }
        }
        None => existing.parent_id,
    };
    let archived = request.archived.unwrap_or(existing.archived);
    let favorite = request.is_favorite.unwrap_or(existing.is_favorite);
    sqlx::query(
        "UPDATE tags SET name = ?, name_key = ?, color = ?, icon = ?, description = ?,
            parent_id = ?, archived = ?, is_favorite = ? WHERE id = ?",
    )
    .bind(&name)
    .bind(&key)
    .bind(&color)
    .bind(&icon)
    .bind(&description)
    .bind(&parent_id)
    .bind(archived as i64)
    .bind(favorite as i64)
    .bind(&request.id)
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to update tag: {e}"))?;
    get_tag(pool, &request.id).await
}

/// Hard delete of a tag and all its assignments. Returns affected assignment count.
pub async fn delete_tag(pool: &SqlitePool, id: &str) -> Result<i64, String> {
    let affected_resource_ids: Vec<String> =
        sqlx::query_scalar("SELECT DISTINCT resource_id FROM resource_tags WHERE tag_id = ?")
            .bind(id)
            .fetch_all(pool)
            .await
            .map_err(|e| e.to_string())?;
    let before = load_tag_names_map(pool, &affected_resource_ids).await?;
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    let resource_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM resource_tags WHERE tag_id = ?")
            .bind(id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    let bib_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM bib_entry_tags WHERE tag_id = ?")
        .bind(id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    sqlx::query("UPDATE tags SET parent_id = NULL WHERE parent_id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    sqlx::query("DELETE FROM tags WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to delete tag: {e}"))?;
    tx.commit().await.map_err(|e| e.to_string())?;
    record_tag_history_changes(pool, &affected_resource_ids, &before).await;
    Ok(resource_count + bib_count)
}

/// Merge source tags into target. Returns number of moved/new assignments.
pub async fn merge_tags(
    pool: &SqlitePool,
    source_ids: &[String],
    target_id: &str,
) -> Result<i64, String> {
    if source_ids.iter().any(|id| id == target_id) {
        return Err("Cannot merge a tag into itself".to_string());
    }
    if get_tag(pool, target_id).await?.is_group {
        return Err("Groups cannot be merged with tags".to_string());
    }
    let mut affected_resource_ids = BTreeSet::new();
    for source_id in source_ids {
        if get_tag(pool, source_id).await?.is_group {
            return Err("Groups cannot be merged with tags".to_string());
        }
        let rows: Vec<String> =
            sqlx::query_scalar("SELECT DISTINCT resource_id FROM resource_tags WHERE tag_id = ?")
                .bind(source_id)
                .fetch_all(pool)
                .await
                .map_err(|e| e.to_string())?;
        affected_resource_ids.extend(rows);
    }
    let affected_resource_ids: Vec<String> = affected_resource_ids.into_iter().collect();
    let before = load_tag_names_map(pool, &affected_resource_ids).await?;
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    let mut affected = 0i64;
    for source_id in source_ids {
        let moved: i64 = sqlx::query(
            "INSERT OR IGNORE INTO resource_tags (resource_id, tag_id, created_at)
             SELECT resource_id, ?, created_at FROM resource_tags WHERE tag_id = ?",
        )
        .bind(target_id)
        .bind(source_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to merge resource tags: {e}"))?
        .rows_affected() as i64;
        let bib_moved: i64 = sqlx::query(
            "INSERT OR IGNORE INTO bib_entry_tags (entry_id, tag_id, created_at)
             SELECT entry_id, ?, created_at FROM bib_entry_tags WHERE tag_id = ?",
        )
        .bind(target_id)
        .bind(source_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to merge bibliography tags: {e}"))?
        .rows_affected() as i64;
        sqlx::query("UPDATE tags SET parent_id = ? WHERE parent_id = ?")
            .bind(target_id)
            .bind(source_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        sqlx::query("DELETE FROM tags WHERE id = ?")
            .bind(source_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("Failed to delete merged tag: {e}"))?;
        affected += moved + bib_moved;
    }
    tx.commit().await.map_err(|e| e.to_string())?;
    record_tag_history_changes(pool, &affected_resource_ids, &before).await;
    Ok(affected)
}

pub async fn reorder_tags(
    pool: &SqlitePool,
    items: &[(String, i64, Option<String>)],
) -> Result<(), String> {
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    for (id, sort_order, parent_id) in items {
        let parent = parent_id
            .as_deref()
            .map(str::trim)
            .filter(|p| !p.is_empty() && p != id);
        sqlx::query("UPDATE tags SET sort_order = ?, parent_id = ? WHERE id = ?")
            .bind(sort_order)
            .bind(parent)
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }
    tx.commit().await.map_err(|e| e.to_string())
}

pub async fn set_tag_favorite(pool: &SqlitePool, id: &str, favorite: bool) -> Result<(), String> {
    sqlx::query("UPDATE tags SET is_favorite = ? WHERE id = ?")
        .bind(favorite as i64)
        .bind(id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Find an existing tag by name (case-insensitive) or create it inside a transaction.
pub async fn ensure_tag_tx(
    tx: &mut Transaction<'_, Sqlite>,
    raw_name: &str,
) -> Result<String, String> {
    let name = raw_name.trim();
    if name.is_empty() {
        return Err("Tag name is empty".to_string());
    }
    let key = name_key(name);
    if let Some((existing, is_group)) = sqlx::query_as::<_, (String, i64)>(
        "SELECT id, CASE WHEN EXISTS (SELECT 1 FROM tag_groups g WHERE g.tag_id = tags.id)
                         THEN 1 ELSE 0 END FROM tags WHERE name_key = ?",
    )
    .bind(&key)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|e| format!("Failed to look up tag: {e}"))?
    {
        if is_group != 0 {
            return Err("A group cannot be used as a tag".to_string());
        }
        return Ok(existing);
    }
    let id = Uuid::new_v4().to_string();
    let color = auto_color(name);
    sqlx::query("INSERT INTO tags (id, name, name_key, color) VALUES (?, ?, ?, ?)")
        .bind(&id)
        .bind(name)
        .bind(&key)
        .bind(&color)
        .execute(&mut **tx)
        .await
        .map_err(|e| format!("Failed to create tag: {e}"))?;
    Ok(id)
}

/// Mirror the current resource_tags names into the legacy `metadata.customTags`
/// JSON snapshot. This keeps old readers in sync and clears stale legacy names
/// after the last tag is removed.
async fn sync_metadata_custom_tags_tx(
    tx: &mut Transaction<'_, Sqlite>,
    resource_id: &str,
) -> Result<(), String> {
    let raw: Option<String> = sqlx::query_scalar("SELECT metadata FROM resources WHERE id = ?")
        .bind(resource_id)
        .fetch_optional(&mut **tx)
        .await
        .map_err(|e| e.to_string())?;
    let Some(raw) = raw else { return Ok(()) };
    let Ok(mut value) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return Ok(());
    };
    if !value.is_object() {
        return Ok(());
    }
    let names = load_resource_tag_names(&mut **tx, resource_id).await?;
    if let Some(object) = value.as_object_mut() {
        object.insert("customTags".to_string(), serde_json::json!(names));
    }
    let serialized = serde_json::to_string(&value).map_err(|e| e.to_string())?;
    sqlx::query("UPDATE resources SET metadata = ? WHERE id = ?")
        .bind(serialized)
        .bind(resource_id)
        .execute(&mut **tx)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Replace all tags of one resource using tag names (used by typed metadata saves).
pub async fn replace_resource_tags_tx(
    tx: &mut Transaction<'_, Sqlite>,
    resource_id: &str,
    names: &[String],
) -> Result<(), String> {
    sqlx::query("DELETE FROM resource_tags WHERE resource_id = ?")
        .bind(resource_id)
        .execute(&mut **tx)
        .await
        .map_err(|e| e.to_string())?;
    let mut seen = std::collections::HashSet::new();
    for raw in names {
        let name = raw.trim();
        if name.is_empty() {
            continue;
        }
        let key = name_key(name);
        if !seen.insert(key) {
            continue;
        }
        let tag_id = ensure_tag_tx(tx, name).await?;
        sqlx::query("INSERT OR IGNORE INTO resource_tags (resource_id, tag_id) VALUES (?, ?)")
            .bind(resource_id)
            .bind(&tag_id)
            .execute(&mut **tx)
            .await
            .map_err(|e| e.to_string())?;
    }
    sync_metadata_custom_tags_tx(tx, resource_id).await?;
    Ok(())
}

pub async fn load_resource_tag_names<'a>(
    pool: impl sqlx::Executor<'a, Database = Sqlite>,
    resource_id: &str,
) -> Result<Vec<String>, String> {
    let rows = sqlx::query(
        "SELECT t.name FROM resource_tags rt
         JOIN tags t ON t.id = rt.tag_id
         WHERE rt.resource_id = ?
         ORDER BY lower(t.name)",
    )
    .bind(resource_id)
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;
    Ok(rows.iter().map(|r| r.get::<String, _>("name")).collect())
}

async fn load_tag_names_map(
    pool: &SqlitePool,
    resource_ids: &[String],
) -> Result<HashMap<String, Vec<String>>, String> {
    let mut map = HashMap::new();
    for resource_id in resource_ids {
        if !map.contains_key(resource_id) {
            map.insert(
                resource_id.clone(),
                load_resource_tag_names(pool, resource_id).await?,
            );
        }
    }
    Ok(map)
}

async fn record_tag_history_change(
    pool: &SqlitePool,
    resource_id: &str,
    before: &[String],
    after: &[String],
) {
    let before_set: BTreeSet<&str> = before.iter().map(String::as_str).collect();
    let after_set: BTreeSet<&str> = after.iter().map(String::as_str).collect();
    if before_set == after_set {
        return;
    }
    let added: Vec<String> = after
        .iter()
        .filter(|name| !before_set.contains(name.as_str()))
        .cloned()
        .collect();
    let removed: Vec<String> = before
        .iter()
        .filter(|name| !after_set.contains(name.as_str()))
        .cloned()
        .collect();
    let path: Option<String> = sqlx::query_scalar("SELECT path FROM resources WHERE id = ?")
        .bind(resource_id)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();
    let Some(path) = path else { return };
    if let Err(error) = crate::history::record_tag_change(pool, &path, &added, &removed).await {
        eprintln!("Failed to record tag history for {resource_id}: {error}");
    }
}

async fn record_tag_history_changes(
    pool: &SqlitePool,
    resource_ids: &[String],
    before: &HashMap<String, Vec<String>>,
) {
    for resource_id in resource_ids {
        let Some(before_names) = before.get(resource_id) else {
            continue;
        };
        let after = load_resource_tag_names(pool, resource_id)
            .await
            .unwrap_or_default();
        record_tag_history_change(pool, resource_id, before_names, &after).await;
    }
}

/// Replace the tags of one resource using tag names (immediate save from
/// TagPicker in the Resource Inspector and Database table).
pub async fn set_resource_tags_by_names(
    pool: &SqlitePool,
    resource_id: &str,
    names: &[String],
) -> Result<(), String> {
    let exists: Option<String> = sqlx::query_scalar("SELECT id FROM resources WHERE id = ?")
        .bind(resource_id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;
    if exists.is_none() {
        return Err("Resource not found".to_string());
    }
    let before = load_resource_tag_names(pool, resource_id).await?;
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    replace_resource_tags_tx(&mut tx, resource_id, names).await?;
    tx.commit().await.map_err(|e| e.to_string())?;
    let after = load_resource_tag_names(pool, resource_id).await?;
    record_tag_history_change(pool, resource_id, &before, &after).await;
    Ok(())
}

/// Bulk tag map for the database table: resourceId -> tags.
/// Every resource in scope is present in the map, with an empty list when it has
/// no tags. The frontend can then treat the map as the source of truth instead
/// of falling back to stale `metadata.customTags`.
pub async fn get_resource_tags_bulk(
    pool: &SqlitePool,
    collection: Option<&str>,
    resource_ids: Option<&[String]>,
) -> Result<HashMap<String, Vec<Tag>>, String> {
    if matches!(resource_ids, Some(ids) if ids.is_empty()) {
        return Ok(HashMap::new());
    }
    let scoped_ids: Vec<String> = match resource_ids {
        Some(ids) => ids.to_vec(),
        None => {
            let mut sql = String::from("SELECT id FROM resources");
            if collection.is_some() {
                sql.push_str(" WHERE collection = ?");
            }
            let mut q = sqlx::query_scalar::<_, String>(&sql);
            if let Some(collection) = collection {
                q = q.bind(collection);
            }
            q.fetch_all(pool)
                .await
                .map_err(|e| format!("Failed to load tagged resources: {e}"))?
        }
    };
    let mut map: HashMap<String, Vec<Tag>> =
        scoped_ids.into_iter().map(|id| (id, Vec::new())).collect();

    let mut query = String::from(
        "SELECT rt.resource_id AS resource_for_tag, t.id, t.name, t.name_key, t.color, t.icon,
                t.description, t.parent_id,
                CASE WHEN EXISTS (SELECT 1 FROM tag_groups g WHERE g.tag_id = t.id)
                     THEN 1 ELSE 0 END AS is_group,
                t.sort_order, t.is_favorite, t.archived,
                t.created_at, t.updated_at
         FROM resource_tags rt
         JOIN tags t ON t.id = rt.tag_id
         JOIN resources r ON r.id = rt.resource_id
         WHERE 1 = 1",
    );
    if collection.is_some() {
        query.push_str(" AND r.collection = ?");
    }
    if let Some(ids) = resource_ids {
        let placeholders = vec!["?"; ids.len()].join(", ");
        query.push_str(&format!(" AND rt.resource_id IN ({placeholders})"));
    }
    query.push_str(" ORDER BY lower(t.name)");
    let mut q = sqlx::query(&query);
    if let Some(collection) = collection {
        q = q.bind(collection);
    }
    if let Some(ids) = resource_ids {
        for id in ids {
            q = q.bind(id);
        }
    }
    let rows = q
        .fetch_all(pool)
        .await
        .map_err(|e| format!("Failed to load resource tags: {e}"))?;
    for row in rows {
        let resource_id: String = row.get("resource_for_tag");
        let name: String = row.get("name");
        let mut tag = row_to_tag(&row);
        // row_to_tag expects count columns; missing ones default to auto color/0.
        tag.color = Some(
            row.try_get::<Option<String>, _>("color")
                .ok()
                .flatten()
                .unwrap_or_else(|| auto_color(&name)),
        );
        map.entry(resource_id).or_default().push(tag);
    }
    Ok(map)
}

async fn ensure_tag_is_not_group(pool: &SqlitePool, id: &str) -> Result<(), String> {
    let row: Option<i64> = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM tag_groups WHERE tag_id = ?) FROM tags WHERE id = ?",
    )
    .bind(id)
    .bind(id)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;
    match row {
        None => Err("Tag not found".to_string()),
        Some(count) if count > 0 => Err("A group cannot be assigned to resources".to_string()),
        Some(_) => Ok(()),
    }
}

pub async fn set_resource_tags_by_tags(
    pool: &SqlitePool,
    resource_id: &str,
    tag_ids: &[String],
) -> Result<(), String> {
    for tag_id in tag_ids {
        ensure_tag_is_not_group(pool, tag_id).await?;
    }
    let before = load_resource_tag_names(pool, resource_id).await?;
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    sqlx::query("DELETE FROM resource_tags WHERE resource_id = ?")
        .bind(resource_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    for tag_id in tag_ids {
        sqlx::query("INSERT OR IGNORE INTO resource_tags (resource_id, tag_id) VALUES (?, ?)")
            .bind(resource_id)
            .bind(tag_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }
    sync_metadata_custom_tags_tx(&mut tx, resource_id).await?;
    tx.commit().await.map_err(|e| e.to_string())?;
    let after = load_resource_tag_names(pool, resource_id).await?;
    record_tag_history_change(pool, resource_id, &before, &after).await;
    Ok(())
}

pub async fn add_tags_to_resources(
    pool: &SqlitePool,
    resource_ids: &[String],
    tag_ids: &[String],
) -> Result<i64, String> {
    let unique_ids: Vec<String> = resource_ids
        .iter()
        .cloned()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    for tag_id in tag_ids {
        ensure_tag_is_not_group(pool, tag_id).await?;
    }
    let before = load_tag_names_map(pool, &unique_ids).await?;
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    let mut affected = 0i64;
    for resource_id in resource_ids {
        for tag_id in tag_ids {
            affected += sqlx::query(
                "INSERT OR IGNORE INTO resource_tags (resource_id, tag_id) VALUES (?, ?)",
            )
            .bind(resource_id)
            .bind(tag_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?
            .rows_affected() as i64;
        }
    }
    for resource_id in &unique_ids {
        sync_metadata_custom_tags_tx(&mut tx, resource_id).await?;
    }
    tx.commit().await.map_err(|e| e.to_string())?;
    record_tag_history_changes(pool, &unique_ids, &before).await;
    Ok(affected)
}

pub async fn remove_tags_from_resources(
    pool: &SqlitePool,
    resource_ids: &[String],
    tag_ids: &[String],
) -> Result<i64, String> {
    let unique_ids: Vec<String> = resource_ids
        .iter()
        .cloned()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let before = load_tag_names_map(pool, &unique_ids).await?;
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    let mut affected = 0i64;
    for resource_id in resource_ids {
        for tag_id in tag_ids {
            affected +=
                sqlx::query("DELETE FROM resource_tags WHERE resource_id = ? AND tag_id = ?")
                    .bind(resource_id)
                    .bind(tag_id)
                    .execute(&mut *tx)
                    .await
                    .map_err(|e| e.to_string())?
                    .rows_affected() as i64;
        }
    }
    for resource_id in &unique_ids {
        sync_metadata_custom_tags_tx(&mut tx, resource_id).await?;
    }
    tx.commit().await.map_err(|e| e.to_string())?;
    record_tag_history_changes(pool, &unique_ids, &before).await;
    Ok(affected)
}

pub async fn create_and_assign_tag(
    pool: &SqlitePool,
    resource_ids: &[String],
    name: &str,
    color: Option<String>,
) -> Result<Tag, String> {
    let key = name_key(name);
    let existing: Option<(String, i64)> = sqlx::query_as(
        "SELECT id, CASE WHEN EXISTS (SELECT 1 FROM tag_groups g WHERE g.tag_id = tags.id)
                         THEN 1 ELSE 0 END FROM tags WHERE name_key = ?",
    )
    .bind(&key)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;
    if matches!(existing, Some((_, is_group)) if is_group != 0) {
        return Err("A group cannot be assigned to resources".to_string());
    }
    let tag = match existing {
        Some((id, _)) => {
            // Unarchive when reused.
            sqlx::query("UPDATE tags SET archived = 0 WHERE id = ?")
                .bind(&id)
                .execute(pool)
                .await
                .map_err(|e| e.to_string())?;
            get_tag(pool, &id).await?
        }
        None => {
            create_tag(
                pool,
                CreateTagRequest {
                    name: name.to_string(),
                    color,
                    icon: None,
                    description: None,
                    parent_id: None,
                    is_group: false,
                },
            )
            .await?
        }
    };
    let ids: Vec<String> = vec![tag.id.clone()];
    let resources: Vec<String> = resource_ids.to_vec();
    add_tags_to_resources(pool, &resources, &ids).await?;
    Ok(tag)
}

pub async fn query_resource_ids_by_tags(
    pool: &SqlitePool,
    all_of: &[String],
    any_of: &[String],
    none_of: &[String],
    types: &[String],
) -> Result<Vec<String>, String> {
    let mut condition = String::from("SELECT r.id FROM resources r WHERE 1 = 1");
    if !types.is_empty() {
        let ph = vec!["?"; types.len()].join(", ");
        condition.push_str(&format!(" AND r.type IN ({ph})"));
    }
    for _ in all_of {
        condition.push_str(
            " AND EXISTS (SELECT 1 FROM resource_tags rt WHERE rt.resource_id = r.id
               AND rt.tag_id IN (SELECT id FROM tags WHERE name_key = lower(trim(?))))",
        );
    }
    if !any_of.is_empty() {
        let mut inner = Vec::new();
        for _ in any_of {
            inner.push("?");
        }
        condition.push_str(&format!(
            " AND EXISTS (SELECT 1 FROM resource_tags rt WHERE rt.resource_id = r.id
               AND rt.tag_id IN (SELECT id FROM tags WHERE name_key IN ({})))",
            inner.join(", ")
        ));
    }
    for _ in none_of {
        condition.push_str(
            " AND NOT EXISTS (SELECT 1 FROM resource_tags rt WHERE rt.resource_id = r.id
               AND rt.tag_id IN (SELECT id FROM tags WHERE name_key = lower(trim(?))))",
        );
    }
    let mut q = sqlx::query_scalar::<_, String>(&condition);
    for t in types {
        q = q.bind(t);
    }
    for t in all_of {
        q = q.bind(name_key(t));
    }
    for t in any_of {
        q = q.bind(name_key(t));
    }
    for t in none_of {
        q = q.bind(name_key(t));
    }
    q.fetch_all(pool)
        .await
        .map_err(|e| format!("Failed to filter resources by tags: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::DatabaseManager;
    use crate::tags::types::CreateTagRequest;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn test_pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("in-memory db");
        sqlx::query("PRAGMA foreign_keys = ON")
            .execute(&pool)
            .await
            .expect("foreign keys");
        DatabaseManager::init_schema(&pool).await.expect("schema");
        sqlx::query("INSERT INTO collections (name, type) VALUES ('db', 'files')")
            .execute(&pool)
            .await
            .expect("collection");
        for (id, path, kind) in [
            ("r1", "/a.tex", "file"),
            ("r2", "/b.tex", "file"),
            ("r3", "/doc.tex", "document"),
        ] {
            sqlx::query(
                "INSERT INTO resources (id, path, type, collection, title) VALUES (?, ?, ?, 'db', ?)",
            )
            .bind(id)
            .bind(path)
            .bind(kind)
            .bind(id)
            .execute(&pool)
            .await
            .expect("resource");
        }
        pool
    }

    #[tokio::test]
    async fn create_rename_merge_archive_and_counts_work() {
        let pool = test_pool().await;
        let algebra = create_tag(
            &pool,
            CreateTagRequest {
                name: "Algebra".into(),
                color: None,
                icon: None,
                description: None,
                parent_id: None,
                is_group: false,
            },
        )
        .await
        .expect("create");
        assert!(algebra.color.is_some());
        assert!(create_tag(
            &pool,
            CreateTagRequest {
                name: " algebra ".into(),
                color: None,
                icon: None,
                description: None,
                parent_id: None,
                is_group: false,
            },
        )
        .await
        .is_err());

        let hard = create_tag(
            &pool,
            CreateTagRequest {
                name: "Hard".into(),
                color: Some("#e03131".into()),
                icon: None,
                description: Some("difficult".into()),
                parent_id: None,
                is_group: false,
            },
        )
        .await
        .expect("create hard");

        let added = add_tags_to_resources(
            &pool,
            &["r1".into(), "r2".into(), "r3".into()],
            &[algebra.id.clone(), hard.id.clone()],
        )
        .await
        .expect("bulk add");
        assert_eq!(added, 6);

        let tags = list_tags(&pool).await.expect("list");
        let algebra_row = tags.iter().find(|t| t.id == algebra.id).expect("tag");
        assert_eq!(algebra_row.total, 3);
        assert_eq!(algebra_row.files, 2);
        assert_eq!(algebra_row.documents, 1);

        let renamed = update_tag(
            &pool,
            UpdateTagRequest {
                id: algebra.id.clone(),
                name: Some("Algebra I".into()),
                color: None,
                icon: None,
                description: None,
                parent_id: None,
                archived: None,
                is_favorite: Some(true),
            },
        )
        .await
        .expect("rename");
        assert_eq!(renamed.name, "Algebra I");
        assert!(renamed.is_favorite);
        assert_eq!(load_resource_tag_names(&pool, "r1").await.unwrap().len(), 2);

        let archived = update_tag(
            &pool,
            UpdateTagRequest {
                id: hard.id.clone(),
                name: None,
                color: None,
                icon: None,
                description: None,
                parent_id: None,
                archived: Some(true),
                is_favorite: None,
            },
        )
        .await
        .expect("archive");
        assert!(archived.archived);

        let moved = merge_tags(&pool, &[hard.id.clone()], &algebra.id)
            .await
            .expect("merge");
        assert_eq!(moved, 0);
        let after = list_tags(&pool).await.unwrap();
        assert!(after.iter().all(|t| t.id != hard.id));
        let target = after.iter().find(|t| t.id == algebra.id).unwrap();
        // r1 and r2 already had both tags, r3 had both, so no new attachments.
        assert_eq!(target.total, 3);

        let affected = delete_tag(&pool, &algebra.id).await.expect("delete");
        assert_eq!(affected, 3);
        let empty = list_tags(&pool).await.unwrap();
        assert!(empty.is_empty());
    }

    #[tokio::test]
    async fn set_resource_tags_by_names_replaces_and_preserves_groups_one_level_deep() {
        let pool = test_pool().await;
        set_resource_tags_by_names(
            &pool,
            "r1",
            &["Algebra".into(), "hard".into(), "Algebra".into()],
        )
        .await
        .expect("set tags");
        let names = load_resource_tag_names(&pool, "r1").await.unwrap();
        assert_eq!(names, vec!["Algebra".to_string(), "hard".to_string()]);
        set_resource_tags_by_names(&pool, "r1", &["hard".into()])
            .await
            .expect("replace tags");
        assert_eq!(
            load_resource_tag_names(&pool, "r1").await.unwrap(),
            vec!["hard"]
        );
        assert!(set_resource_tags_by_names(&pool, "missing", &[])
            .await
            .is_err());

        let group = create_tag(
            &pool,
            CreateTagRequest {
                name: "Group".into(),
                color: None,
                icon: None,
                description: None,
                parent_id: None,
                is_group: true,
            },
        )
        .await
        .unwrap();
        let child = create_tag(
            &pool,
            CreateTagRequest {
                name: "Child".into(),
                color: None,
                icon: None,
                description: None,
                parent_id: Some(group.id.clone()),
                is_group: false,
            },
        )
        .await
        .unwrap();
        // A group cannot become a child of another group (2nd level).
        let group2 = create_tag(
            &pool,
            CreateTagRequest {
                name: "Group 2".into(),
                color: None,
                icon: None,
                description: None,
                parent_id: None,
                is_group: true,
            },
        )
        .await
        .unwrap();
        assert!(update_tag(
            &pool,
            UpdateTagRequest {
                id: group.id.clone(),
                name: None,
                color: None,
                icon: None,
                description: None,
                parent_id: Some(group2.id.clone()),
                archived: None,
                is_favorite: None,
            },
        )
        .await
        .is_err());
        // A tag with children cannot become a child itself.
        assert!(update_tag(
            &pool,
            UpdateTagRequest {
                id: child.id.clone(),
                name: None,
                color: None,
                icon: None,
                description: None,
                parent_id: Some(group2.id.clone()),
                archived: None,
                is_favorite: None,
            },
        )
        .await
        .is_ok());
        assert!(update_tag(
            &pool,
            UpdateTagRequest {
                id: group.id.clone(),
                name: None,
                color: None,
                icon: None,
                description: None,
                parent_id: Some(group.id.clone()),
                archived: None,
                is_favorite: None,
            },
        )
        .await
        .is_err());
    }

    #[tokio::test]
    async fn tag_changes_are_recorded_in_resource_history() {
        let pool = test_pool().await;
        set_resource_tags_by_names(&pool, "r1", &["Algebra".into()])
            .await
            .expect("set tags");
        let entries = crate::history::get_file_history(&pool, "/a.tex", None)
            .await
            .expect("history");
        assert_eq!(entries.len(), 1);
        let summary = entries[0].summary.as_deref().unwrap_or_default();
        assert!(summary.contains("+Algebra"), "{summary}");

        set_resource_tags_by_names(&pool, "r1", &["hard".into()])
            .await
            .expect("replace tags");
        let entries = crate::history::get_file_history(&pool, "/a.tex", None)
            .await
            .expect("history");
        assert_eq!(entries.len(), 2);
        let summary = entries[0].summary.as_deref().unwrap_or_default();
        assert!(summary.contains("-Algebra"), "{summary}");
        assert!(summary.contains("+hard"), "{summary}");

        let hard = list_tags(&pool)
            .await
            .unwrap()
            .into_iter()
            .find(|tag| tag.name_key == "hard")
            .expect("hard tag");
        add_tags_to_resources(&pool, &["r2".into()], &[hard.id.clone()])
            .await
            .expect("bulk add");
        let entries = crate::history::get_file_history(&pool, "/b.tex", None)
            .await
            .expect("history");
        assert_eq!(entries.len(), 1);
        assert!(entries[0]
            .summary
            .as_deref()
            .unwrap_or_default()
            .contains("+hard"));

        remove_tags_from_resources(&pool, &["r2".into()], &[hard.id])
            .await
            .expect("bulk remove");
        let entries = crate::history::get_file_history(&pool, "/b.tex", None)
            .await
            .expect("history");
        assert_eq!(entries.len(), 2);
        assert!(entries[0]
            .summary
            .as_deref()
            .unwrap_or_default()
            .contains("-hard"));
    }

    #[tokio::test]
    async fn create_and_assign_is_idempotent_by_name() {
        let pool = test_pool().await;
        let first = create_and_assign_tag(&pool, &["r1".into()], "exam", None)
            .await
            .expect("assign");
        let second = create_and_assign_tag(&pool, &["r2".into()], " EXam ", None)
            .await
            .expect("assign again");
        assert_eq!(first.id, second.id);
        let map = get_resource_tags_bulk(&pool, Some("db"), None)
            .await
            .expect("bulk map");
        assert_eq!(map.get("r1").map(|v| v.len()), Some(1));
        assert_eq!(map.get("r2").map(|v| v.len()), Some(1));
    }
}
