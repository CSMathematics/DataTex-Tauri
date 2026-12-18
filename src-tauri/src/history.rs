//! Local File History Module
//!
//! Provides automatic versioning of files with snapshot, diff, and restore capabilities.

use sha2::{Digest, Sha256};
use similar::{ChangeTag, TextDiff};
use sqlx::{Pool, Row, Sqlite};
use uuid::Uuid;

/// Represents a single history entry for a file
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub file_path: String,
    pub content_hash: String,
    pub created_at: String,
    pub summary: Option<String>,
    pub is_manual_snapshot: bool,
}

/// Represents the result of a diff operation
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct DiffResult {
    pub old_content: String,
    pub new_content: String,
    pub changes: Vec<DiffChange>,
    pub stats: DiffStats,
}

/// Represents a single change in a diff
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct DiffChange {
    pub tag: String, // "equal", "delete", "insert"
    pub old_start: Option<usize>,
    pub old_end: Option<usize>,
    pub new_start: Option<usize>,
    pub new_end: Option<usize>,
    pub content: String,
}

/// Statistics for a diff
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct DiffStats {
    pub additions: usize,
    pub deletions: usize,
    pub unchanged: usize,
}

/// Upper bound for a history listing, so a caller cannot ask for the whole
/// table by accident.
const MAX_HISTORY_LIMIT: i32 = 500;

/// Calculate SHA256 hash of content
pub fn hash_content(content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(content.as_bytes());
    format!("{:x}", hasher.finalize())
}

/// Returned by [`save_snapshot`] when the content matches the newest snapshot.
pub const NO_CHANGE: &str = "no_change";

fn validate_file_path(file_path: &str) -> Result<(), String> {
    // An empty or whitespace-only identifier would group every anonymous
    // snapshot under one fake "file" and show it in the History panel.
    if file_path.trim().is_empty() {
        return Err("History snapshots require a non-empty file path".to_string());
    }
    Ok(())
}

fn validate_snapshot_id(snapshot_id: &str) -> Result<(), String> {
    if snapshot_id.trim().is_empty() {
        return Err("History snapshot id must not be empty".to_string());
    }
    Ok(())
}

/// Save a snapshot of file content to history
pub async fn save_snapshot(
    pool: &Pool<Sqlite>,
    file_path: &str,
    content: &str,
    summary: Option<&str>,
    is_manual: bool,
) -> Result<String, String> {
    let mut conn = pool.acquire().await.map_err(|e| e.to_string())?;
    save_snapshot_on(&mut conn, file_path, content, summary, is_manual, false).await
}

/// Workflow transitions are meaningful even if the TeX is unchanged. Record
/// them in the same transaction as the solution so failed writes leave no trace.
pub(crate) async fn save_snapshot_on(
    conn: &mut sqlx::SqliteConnection,
    file_path: &str,
    content: &str,
    summary: Option<&str>,
    is_manual: bool,
    workflow_event: bool,
) -> Result<String, String> {
    validate_file_path(file_path)?;
    let content_hash = hash_content(content);

    // Manual snapshots are always kept, even when the content is unchanged:
    // they act as named restore points.
    if !is_manual && !workflow_event {
        // Check if the last snapshot has the same hash (avoid duplicate snapshots)
        let last_hash: Option<String> = sqlx::query_scalar(
            "SELECT content_hash FROM file_history WHERE file_path = ? ORDER BY created_at DESC, rowid DESC LIMIT 1"
        )
        .bind(file_path)
        .fetch_optional(&mut *conn)
        .await
        .map_err(|e| e.to_string())?;

        if last_hash.as_deref() == Some(content_hash.as_str()) {
            return Ok(NO_CHANGE.to_string());
        }
    }

    let id = Uuid::new_v4().to_string();

    insert_snapshot(
        conn,
        &id,
        file_path,
        content,
        &content_hash,
        summary,
        is_manual,
    )
    .await?;

    Ok(id)
}

async fn insert_snapshot<'a>(
    pool: impl sqlx::Executor<'a, Database = Sqlite>,
    id: &str,
    file_path: &str,
    content: &str,
    content_hash: &str,
    summary: Option<&str>,
    is_manual: bool,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO file_history (id, file_path, content, content_hash, summary, is_manual_snapshot) VALUES (?, ?, ?, ?, ?, ?)"
    )
    .bind(id)
    .bind(file_path)
    .bind(content)
    .bind(content_hash)
    .bind(summary)
    .bind(if is_manual { 1 } else { 0 })
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Human-readable summary for a tag assignment change.
pub fn tag_change_summary(added: &[String], removed: &[String]) -> String {
    let mut parts = Vec::new();
    if !added.is_empty() {
        parts.push(format!("+{}", added.join(", ")));
    }
    if !removed.is_empty() {
        parts.push(format!("-{}", removed.join(", ")));
    }
    format!("Tags changed: {}", parts.join(" "))
}

/// Record a tag change in the document history. The snapshot keeps the current
/// file content (or the newest known content for files not saved yet), so the
/// entry appears in the History panel with a readable summary and does not
/// look like a document edit.
pub async fn record_tag_change(
    pool: &Pool<Sqlite>,
    file_path: &str,
    added: &[String],
    removed: &[String],
) -> Result<String, String> {
    validate_file_path(file_path)?;
    if added.is_empty() && removed.is_empty() {
        return Ok(NO_CHANGE.to_string());
    }

    let content = match tokio::fs::read_to_string(file_path).await {
        Ok(content) => content,
        Err(_) => {
            let latest: Option<String> = sqlx::query_scalar(
                "SELECT content FROM file_history WHERE file_path = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
            )
            .bind(file_path)
            .fetch_optional(pool)
            .await
            .map_err(|e| e.to_string())?;
            latest.unwrap_or_default()
        }
    };
    let content_hash = hash_content(&content);
    let summary = tag_change_summary(added, removed);
    let id = Uuid::new_v4().to_string();
    insert_snapshot(
        pool,
        &id,
        file_path,
        &content,
        &content_hash,
        Some(&summary),
        false,
    )
    .await?;
    Ok(id)
}

/// Get history entries for a file (without content for performance)
pub async fn get_file_history(
    pool: &Pool<Sqlite>,
    file_path: &str,
    limit: Option<i32>,
) -> Result<Vec<HistoryEntry>, String> {
    validate_file_path(file_path)?;
    // `limit <= 0` would make SQLite skip the LIMIT clause entirely and return
    // every snapshot for the file.
    let limit = limit.unwrap_or(50).clamp(1, MAX_HISTORY_LIMIT);

    let rows = sqlx::query(
        "SELECT id, file_path, content_hash, created_at, summary, is_manual_snapshot
         FROM file_history
         WHERE file_path = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?",
    )
    .bind(file_path)
    .bind(limit)
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    let entries = rows
        .iter()
        .map(|row| HistoryEntry {
            id: row.get("id"),
            file_path: row.get("file_path"),
            content_hash: row.get("content_hash"),
            created_at: row.get("created_at"),
            summary: row.get("summary"),
            is_manual_snapshot: row.get::<i32, _>("is_manual_snapshot") == 1,
        })
        .collect();

    Ok(entries)
}

/// Get the content of a specific snapshot
pub async fn get_snapshot_content(
    pool: &Pool<Sqlite>,
    snapshot_id: &str,
) -> Result<String, String> {
    validate_snapshot_id(snapshot_id)?;
    let content: String = sqlx::query_scalar("SELECT content FROM file_history WHERE id = ?")
        .bind(snapshot_id)
        .fetch_one(pool)
        .await
        .map_err(|e| e.to_string())?;

    Ok(content)
}

/// Restore a file to a specific snapshot (returns the content)
pub async fn get_restore_content(
    pool: &Pool<Sqlite>,
    snapshot_id: &str,
) -> Result<(String, String), String> {
    validate_snapshot_id(snapshot_id)?;
    let row = sqlx::query("SELECT file_path, content FROM file_history WHERE id = ?")
        .bind(snapshot_id)
        .fetch_one(pool)
        .await
        .map_err(|e| e.to_string())?;

    let file_path: String = row.get("file_path");
    let content: String = row.get("content");

    Ok((file_path, content))
}

/// Generate diff between two snapshots or between snapshot and current content
pub fn generate_diff(old_content: &str, new_content: &str) -> DiffResult {
    let diff = TextDiff::from_lines(old_content, new_content);

    let mut changes = Vec::new();
    let mut additions = 0;
    let mut deletions = 0;
    let mut unchanged = 0;

    for change in diff.iter_all_changes() {
        let tag = match change.tag() {
            ChangeTag::Equal => {
                unchanged += 1;
                "equal"
            }
            ChangeTag::Delete => {
                deletions += 1;
                "delete"
            }
            ChangeTag::Insert => {
                additions += 1;
                "insert"
            }
        };

        changes.push(DiffChange {
            tag: tag.to_string(),
            old_start: change.old_index(),
            old_end: change.old_index().map(|i| i + 1),
            new_start: change.new_index(),
            new_end: change.new_index().map(|i| i + 1),
            content: change.value().to_string(),
        });
    }

    DiffResult {
        old_content: old_content.to_string(),
        new_content: new_content.to_string(),
        changes,
        stats: DiffStats {
            additions,
            deletions,
            unchanged,
        },
    }
}

/// Generate diff between two snapshots
pub async fn diff_snapshots(
    pool: &Pool<Sqlite>,
    old_id: &str,
    new_id: &str,
) -> Result<DiffResult, String> {
    let old_content = get_snapshot_content(pool, old_id).await?;
    let new_content = get_snapshot_content(pool, new_id).await?;

    Ok(generate_diff(&old_content, &new_content))
}

/// Diff between a snapshot and current content
pub fn diff_with_current(snapshot_content: &str, current_content: &str) -> DiffResult {
    generate_diff(snapshot_content, current_content)
}

/// Delete a specific snapshot
pub async fn delete_snapshot(pool: &Pool<Sqlite>, snapshot_id: &str) -> Result<(), String> {
    validate_snapshot_id(snapshot_id)?;
    let result = sqlx::query("DELETE FROM file_history WHERE id = ?")
        .bind(snapshot_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    if result.rows_affected() == 0 {
        return Err("Snapshot not found".to_string());
    }

    Ok(())
}

/// Cleanup old snapshots (keep last N or from last N days)
pub async fn cleanup_old_snapshots(
    pool: &Pool<Sqlite>,
    file_path: &str,
    keep_count: i32,
) -> Result<usize, String> {
    validate_file_path(file_path)?;
    // Keep the most recent `keep_count` snapshots and, independently, every
    // manual snapshot. The previous version counted manual rows in the
    // "most recent" subquery, so a file with many manual snapshots could lose
    // automatic ones that were newer than the kept manual ones.
    let keep_count = keep_count.max(1);
    let result = sqlx::query(
        "DELETE FROM file_history
         WHERE file_path = ?
         AND is_manual_snapshot = 0
         AND id NOT IN (
             SELECT id FROM file_history
             WHERE file_path = ?
               AND is_manual_snapshot = 0
             ORDER BY created_at DESC, rowid DESC
             LIMIT ?
         )",
    )
    .bind(file_path)
    .bind(file_path)
    .bind(keep_count)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(result.rows_affected() as usize)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn history_pool() -> Pool<Sqlite> {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("in-memory SQLite pool");
        sqlx::query(include_str!("../migrations/024_local_file_history.sql"))
            .execute(&pool)
            .await
            .expect("create file_history");
        pool
    }

    #[tokio::test]
    async fn tag_changes_are_recorded_with_a_summary() {
        let pool = history_pool().await;
        save_snapshot(&pool, "a.tex", "one", None, false)
            .await
            .expect("content snapshot");
        let first = record_tag_change(&pool, "a.tex", &["Algebra".into()], &["hard".into()])
            .await
            .expect("tag snapshot");
        let second = record_tag_change(&pool, "a.tex", &[], &["Algebra".into()])
            .await
            .expect("second tag snapshot");
        assert_ne!(first, second);

        let entries = get_file_history(&pool, "a.tex", None)
            .await
            .expect("history");
        assert_eq!(entries.len(), 3);
        let first_summary = entries[1].summary.as_deref().unwrap_or_default();
        assert!(first_summary.contains("+Algebra"), "{first_summary}");
        assert!(first_summary.contains("-hard"), "{first_summary}");
        assert_eq!(
            entries[0].summary.as_deref(),
            Some("Tags changed: -Algebra")
        );
        assert_eq!(
            get_snapshot_content(&pool, &first).await.expect("content"),
            "one"
        );
        assert_eq!(
            record_tag_change(&pool, "a.tex", &[], &[])
                .await
                .expect("no change"),
            NO_CHANGE
        );
    }

    #[tokio::test]
    async fn automatic_snapshots_are_deduplicated() {
        let pool = history_pool().await;
        let first = save_snapshot(&pool, "a.tex", "one", None, false)
            .await
            .expect("first snapshot");
        assert_ne!(first, NO_CHANGE);
        let second = save_snapshot(&pool, "a.tex", "one", None, false)
            .await
            .expect("duplicate snapshot");
        assert_eq!(second, NO_CHANGE);
        let entries = get_file_history(&pool, "a.tex", None)
            .await
            .expect("history");
        assert_eq!(entries.len(), 1);
    }

    #[tokio::test]
    async fn manual_snapshots_are_kept_even_without_changes() {
        let pool = history_pool().await;
        save_snapshot(&pool, "a.tex", "one", None, false)
            .await
            .expect("automatic snapshot");
        let manual = save_snapshot(&pool, "a.tex", "one", Some("Named"), true)
            .await
            .expect("manual snapshot");
        assert_ne!(manual, NO_CHANGE);
        let entries = get_file_history(&pool, "a.tex", None)
            .await
            .expect("history");
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].summary.as_deref(), Some("Named"));
    }

    #[tokio::test]
    async fn history_listing_is_ordered_and_serializes_camel_case() {
        let pool = history_pool().await;
        let older = save_snapshot(&pool, "a.tex", "one", None, false)
            .await
            .expect("older snapshot");
        let newer = save_snapshot(&pool, "a.tex", "two", None, false)
            .await
            .expect("newer snapshot");

        let entries = get_file_history(&pool, "a.tex", Some(10))
            .await
            .expect("history");
        assert_eq!(entries[0].id, newer);
        assert_eq!(entries[1].id, older);

        // The frontend reads camelCase keys (HistoryPanel / historyService).
        let json = serde_json::to_value(&entries[0]).expect("serialize entry");
        assert!(
            json.get("filePath").is_some(),
            "expected camelCase filePath"
        );
        assert!(json.get("contentHash").is_some());
        assert!(json.get("isManualSnapshot").is_some());
        assert!(json.get("createdAt").is_some());
        assert!(json.get("file_path").is_none());
    }

    #[tokio::test]
    async fn non_positive_limit_is_clamped_to_one_row() {
        let pool = history_pool().await;
        save_snapshot(&pool, "a.tex", "one", None, false)
            .await
            .expect("first");
        save_snapshot(&pool, "a.tex", "two", None, false)
            .await
            .expect("second");
        // SQLite drops `LIMIT -1`/"0" semantics, so a naive binding would
        // return the whole table.
        let entries = get_file_history(&pool, "a.tex", Some(0))
            .await
            .expect("history");
        assert_eq!(entries.len(), 1);
    }

    #[tokio::test]
    async fn empty_file_path_is_rejected() {
        let pool = history_pool().await;
        assert!(save_snapshot(&pool, "  ", "x", None, false).await.is_err());
        assert!(get_file_history(&pool, "", None).await.is_err());
        assert!(cleanup_old_snapshots(&pool, "", 5).await.is_err());
    }

    #[tokio::test]
    async fn cleanup_keeps_manual_snapshots_and_recent_automatic_ones() {
        let pool = history_pool().await;
        save_snapshot(&pool, "a.tex", "auto-1", None, false)
            .await
            .expect("auto 1");
        save_snapshot(&pool, "a.tex", "manual", Some("Named"), true)
            .await
            .expect("manual");
        save_snapshot(&pool, "a.tex", "auto-2", None, false)
            .await
            .expect("auto 2");
        save_snapshot(&pool, "a.tex", "auto-3", None, false)
            .await
            .expect("auto 3");
        // Newest row is manual, so a stale implementation that counts manual
        // rows towards the keep-N window also drops "auto-3".
        save_snapshot(&pool, "a.tex", "manual-newest", Some("Newest"), true)
            .await
            .expect("newest manual");

        let deleted = cleanup_old_snapshots(&pool, "a.tex", 2)
            .await
            .expect("cleanup");
        assert_eq!(deleted, 1, "only the single oldest automatic row goes");

        let entries = get_file_history(&pool, "a.tex", None)
            .await
            .expect("history");
        let mut contents = Vec::new();
        for entry in &entries {
            contents.push(
                get_snapshot_content(&pool, &entry.id)
                    .await
                    .expect("snapshot"),
            );
        }
        contents.sort();
        assert_eq!(
            contents,
            vec!["auto-2", "auto-3", "manual", "manual-newest"],
            "both manual rows and the two newest automatic rows must survive"
        );
    }

    #[tokio::test]
    async fn deleting_a_missing_snapshot_reports_an_error() {
        let pool = history_pool().await;
        let error = delete_snapshot(&pool, "does-not-exist")
            .await
            .expect_err("missing snapshot");
        assert!(error.contains("not found"), "unexpected error: {error}");
    }

    #[tokio::test]
    async fn restore_returns_the_snapshot_file_path_and_content() {
        let pool = history_pool().await;
        let id = save_snapshot(&pool, "docs/a.tex", "hello", None, true)
            .await
            .expect("snapshot");
        let (path, content) = get_restore_content(&pool, &id).await.expect("restore");
        assert_eq!(path, "docs/a.tex");
        assert_eq!(content, "hello");
    }
}
