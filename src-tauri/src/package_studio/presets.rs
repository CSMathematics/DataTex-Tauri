use crate::package_studio::builders;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{Pool, Row, Sqlite};
use std::collections::BTreeSet;
use uuid::Uuid;

pub const PACKAGE_PRESET_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PackagePresetScope {
    App,
    Collection,
    Project,
    Document,
}

impl PackagePresetScope {
    fn as_str(self) -> &'static str {
        match self {
            Self::App => "app",
            Self::Collection => "collection",
            Self::Project => "project",
            Self::Document => "document",
        }
    }

    fn from_storage(value: &str) -> Result<Self, String> {
        match value {
            "app" => Ok(Self::App),
            "collection" => Ok(Self::Collection),
            "project" => Ok(Self::Project),
            "document" => Ok(Self::Document),
            other => Err(format!("Unknown Package Studio preset scope '{other}'")),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PackagePreset {
    pub schema_version: u32,
    pub id: String,
    pub builder_id: String,
    pub builder_version: u32,
    pub name: String,
    pub description: Option<String>,
    pub scope: PackagePresetScope,
    pub scope_key: String,
    pub tags: Vec<String>,
    pub payload: Value,
    pub required_packages: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SavePackagePresetRequest {
    pub id: Option<String>,
    pub builder_id: String,
    pub name: String,
    pub description: Option<String>,
    pub scope: PackagePresetScope,
    pub scope_key: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    pub payload: Value,
    #[serde(default)]
    pub required_packages: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PackagePresetQuery {
    pub builder_id: Option<String>,
    pub scope: Option<PackagePresetScope>,
    pub scope_key: Option<String>,
    pub search: Option<String>,
}

pub async fn list_presets(
    pool: &Pool<Sqlite>,
    query: PackagePresetQuery,
) -> Result<Vec<PackagePreset>, String> {
    let builder_id = normalize_filter(query.builder_id);
    let scope = query.scope.map(|scope| scope.as_str().to_string());
    let scope_key = query.scope_key.map(|key| key.trim().to_string());
    let search = normalize_filter(query.search).map(|value| format!("%{}%", value.to_lowercase()));

    let rows = sqlx::query(
        "SELECT id, schema_version, builder_id, builder_version, name, description,
                scope, scope_key, tags_json, payload_json, required_packages_json,
                created_at, updated_at
         FROM package_studio_presets
         WHERE (? IS NULL OR builder_id = ?)
           AND (? IS NULL OR scope = ?)
           AND (? IS NULL OR scope_key = ?)
           AND (? IS NULL
                OR lower(name) LIKE ?
                OR lower(COALESCE(description, '')) LIKE ?
                OR lower(tags_json) LIKE ?)
         ORDER BY lower(name), updated_at DESC",
    )
    .bind(builder_id.as_deref())
    .bind(builder_id.as_deref())
    .bind(scope.as_deref())
    .bind(scope.as_deref())
    .bind(scope_key.as_deref())
    .bind(scope_key.as_deref())
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(search.as_deref())
    .fetch_all(pool)
    .await
    .map_err(|error| format!("Failed to list Package Studio presets: {error}"))?;

    rows.into_iter().map(row_to_preset).collect()
}

pub async fn save_preset(
    pool: &Pool<Sqlite>,
    request: SavePackagePresetRequest,
) -> Result<PackagePreset, String> {
    let builder = builders::list_builders()
        .into_iter()
        .find(|builder| builder.id == request.builder_id)
        .ok_or_else(|| format!("Unknown Package Studio builder '{}'", request.builder_id))?;
    if !builder.capabilities.supports_presets {
        return Err(format!(
            "Builder '{}' does not support reusable presets",
            request.builder_id
        ));
    }

    let name = request.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 100 {
        return Err("Preset name must contain between 1 and 100 characters".to_string());
    }
    let description = request
        .description
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    if description
        .as_ref()
        .is_some_and(|value| value.chars().count() > 1_000)
    {
        return Err("Preset description cannot exceed 1000 characters".to_string());
    }
    if !request.payload.is_object() {
        return Err("Preset payload must be a JSON object".to_string());
    }

    let scope_key = normalize_scope_key(request.scope, request.scope_key)?;
    let tags = normalize_values(request.tags, 40, "tag")?;
    let required_packages = normalize_values(request.required_packages, 100, "package ID")?;
    let id = request
        .id
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let tags_json = serde_json::to_string(&tags)
        .map_err(|error| format!("Failed to serialize preset tags: {error}"))?;
    let payload_json = serde_json::to_string(&request.payload)
        .map_err(|error| format!("Failed to serialize preset payload: {error}"))?;
    let required_packages_json = serde_json::to_string(&required_packages)
        .map_err(|error| format!("Failed to serialize preset requirements: {error}"))?;

    sqlx::query(
        "INSERT INTO package_studio_presets (
             id, schema_version, builder_id, builder_version, name, description,
             scope, scope_key, tags_json, payload_json, required_packages_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
             schema_version = excluded.schema_version,
             builder_id = excluded.builder_id,
             builder_version = excluded.builder_version,
             name = excluded.name,
             description = excluded.description,
             scope = excluded.scope,
             scope_key = excluded.scope_key,
             tags_json = excluded.tags_json,
             payload_json = excluded.payload_json,
             required_packages_json = excluded.required_packages_json",
    )
    .bind(&id)
    .bind(PACKAGE_PRESET_SCHEMA_VERSION as i64)
    .bind(&builder.id)
    .bind(builder.schema_version as i64)
    .bind(&name)
    .bind(description.as_deref())
    .bind(request.scope.as_str())
    .bind(&scope_key)
    .bind(tags_json)
    .bind(payload_json)
    .bind(required_packages_json)
    .execute(pool)
    .await
    .map_err(|error| {
        if error.to_string().contains("UNIQUE constraint failed") {
            format!("A preset named '{name}' already exists for this builder and scope")
        } else {
            format!("Failed to save Package Studio preset: {error}")
        }
    })?;

    get_preset(pool, &id).await
}

pub async fn delete_preset(pool: &Pool<Sqlite>, id: &str) -> Result<(), String> {
    let result = sqlx::query("DELETE FROM package_studio_presets WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await
        .map_err(|error| format!("Failed to delete Package Studio preset: {error}"))?;
    if result.rows_affected() == 0 {
        return Err(format!("Package Studio preset '{id}' was not found"));
    }
    Ok(())
}

async fn get_preset(pool: &Pool<Sqlite>, id: &str) -> Result<PackagePreset, String> {
    let row = sqlx::query(
        "SELECT id, schema_version, builder_id, builder_version, name, description,
                scope, scope_key, tags_json, payload_json, required_packages_json,
                created_at, updated_at
         FROM package_studio_presets WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(pool)
    .await
    .map_err(|error| format!("Failed to load Package Studio preset: {error}"))?
    .ok_or_else(|| format!("Package Studio preset '{id}' was not found"))?;
    row_to_preset(row)
}

fn row_to_preset(row: sqlx::sqlite::SqliteRow) -> Result<PackagePreset, String> {
    let schema_version = u32::try_from(row.get::<i64, _>("schema_version"))
        .map_err(|_| "Preset schema version is invalid".to_string())?;
    let builder_version = u32::try_from(row.get::<i64, _>("builder_version"))
        .map_err(|_| "Preset builder version is invalid".to_string())?;
    let tags_json: String = row.get("tags_json");
    let payload_json: String = row.get("payload_json");
    let required_packages_json: String = row.get("required_packages_json");

    Ok(PackagePreset {
        schema_version,
        id: row.get("id"),
        builder_id: row.get("builder_id"),
        builder_version,
        name: row.get("name"),
        description: row.get("description"),
        scope: PackagePresetScope::from_storage(row.get::<String, _>("scope").as_str())?,
        scope_key: row.get("scope_key"),
        tags: serde_json::from_str(&tags_json)
            .map_err(|error| format!("Stored preset tags are invalid: {error}"))?,
        payload: serde_json::from_str(&payload_json)
            .map_err(|error| format!("Stored preset payload is invalid: {error}"))?,
        required_packages: serde_json::from_str(&required_packages_json)
            .map_err(|error| format!("Stored preset requirements are invalid: {error}"))?,
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
    })
}

fn normalize_filter(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn normalize_scope_key(
    scope: PackagePresetScope,
    scope_key: Option<String>,
) -> Result<String, String> {
    let key = scope_key.unwrap_or_default().trim().to_string();
    if scope == PackagePresetScope::App {
        return Ok(String::new());
    }
    if key.is_empty() {
        return Err(format!(
            "A scope key is required for {} presets",
            scope.as_str()
        ));
    }
    Ok(key)
}

fn normalize_values(
    values: Vec<String>,
    max_length: usize,
    label: &str,
) -> Result<Vec<String>, String> {
    let mut normalized = BTreeSet::new();
    for value in values {
        let value = value.trim();
        if value.is_empty() {
            continue;
        }
        if value.chars().count() > max_length {
            return Err(format!(
                "Preset {label} cannot exceed {max_length} characters"
            ));
        }
        normalized.insert(value.to_string());
    }
    Ok(normalized.into_iter().collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::DatabaseManager;
    use serde_json::json;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn pool() -> Pool<Sqlite> {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("preset test database");
        DatabaseManager::init_schema(&pool)
            .await
            .expect("Package Studio preset schema");
        pool
    }

    fn geometry_request(name: &str, scope: PackagePresetScope) -> SavePackagePresetRequest {
        SavePackagePresetRequest {
            id: None,
            builder_id: "geometry".to_string(),
            name: name.to_string(),
            description: Some("A reusable layout".to_string()),
            scope,
            scope_key: None,
            tags: vec!["print".to_string(), "a4".to_string(), "print".to_string()],
            payload: json!({"paperSize": "a4paper", "top": 2.5}),
            required_packages: vec!["geometry".to_string(), "geometry".to_string()],
        }
    }

    #[tokio::test]
    async fn saves_lists_searches_and_updates_versioned_presets() {
        let pool = pool().await;
        let saved = save_preset(
            &pool,
            geometry_request("Print layout", PackagePresetScope::App),
        )
        .await
        .expect("save preset");

        assert_eq!(saved.schema_version, PACKAGE_PRESET_SCHEMA_VERSION);
        assert_eq!(saved.builder_version, 1);
        assert_eq!(saved.scope_key, "");
        assert_eq!(saved.tags, vec!["a4", "print"]);
        assert_eq!(saved.required_packages, vec!["geometry"]);

        let listed = list_presets(
            &pool,
            PackagePresetQuery {
                builder_id: Some("geometry".to_string()),
                search: Some("print".to_string()),
                ..Default::default()
            },
        )
        .await
        .expect("list presets");
        assert_eq!(listed, vec![saved.clone()]);

        let mut update = geometry_request("Screen layout", PackagePresetScope::App);
        update.id = Some(saved.id.clone());
        update.payload = json!({"paperSize": "a5paper"});
        let updated = save_preset(&pool, update).await.expect("update preset");
        assert_eq!(updated.id, saved.id);
        assert_eq!(updated.name, "Screen layout");
        assert_eq!(updated.payload["paperSize"], "a5paper");

        delete_preset(&pool, &updated.id)
            .await
            .expect("delete preset");
        assert!(list_presets(&pool, PackagePresetQuery::default())
            .await
            .expect("empty list")
            .is_empty());
    }

    #[tokio::test]
    async fn validates_scope_payload_builder_and_unique_name() {
        let pool = pool().await;

        let scoped = geometry_request("Project layout", PackagePresetScope::Project);
        assert!(save_preset(&pool, scoped)
            .await
            .expect_err("scope key must be required")
            .contains("scope key"));

        let mut invalid_payload = geometry_request("Bad payload", PackagePresetScope::App);
        invalid_payload.payload = json!(["not", "an", "object"]);
        assert!(save_preset(&pool, invalid_payload)
            .await
            .expect_err("object payload")
            .contains("JSON object"));

        let mut unsupported = geometry_request("Graphics", PackagePresetScope::App);
        unsupported.builder_id = "graphics-studio".to_string();
        assert!(save_preset(&pool, unsupported)
            .await
            .expect_err("unsupported builder")
            .contains("does not support"));

        save_preset(
            &pool,
            geometry_request("Duplicate", PackagePresetScope::App),
        )
        .await
        .expect("first preset");
        assert!(save_preset(
            &pool,
            geometry_request("Duplicate", PackagePresetScope::App),
        )
        .await
        .expect_err("duplicate name")
        .contains("already exists"));
    }
}
