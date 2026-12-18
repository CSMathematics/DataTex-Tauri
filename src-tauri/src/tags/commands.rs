use crate::tags::service;
use crate::tags::types::{
    CreateTagRequest, MergeTagsRequest, ReorderTagItem, Tag, TagFilterRequest, UpdateTagRequest,
};
use crate::AppState;
use std::collections::HashMap;
use tauri::State;

async fn pool(state: &State<'_, AppState>) -> Result<sqlx::SqlitePool, String> {
    let guard = state.db_manager.lock().await;
    Ok(guard
        .as_ref()
        .ok_or("Database not initialized")?
        .pool
        .clone())
}

#[tauri::command]
pub async fn list_tags_cmd(state: State<'_, AppState>) -> Result<Vec<Tag>, String> {
    let pool = pool(&state).await?;
    service::list_tags(&pool).await
}

#[tauri::command]
pub async fn create_tag_cmd(
    request: CreateTagRequest,
    state: State<'_, AppState>,
) -> Result<Tag, String> {
    let pool = pool(&state).await?;
    service::create_tag(&pool, request).await
}

#[tauri::command]
pub async fn update_tag_cmd(
    request: UpdateTagRequest,
    state: State<'_, AppState>,
) -> Result<Tag, String> {
    let pool = pool(&state).await?;
    service::update_tag(&pool, request).await
}

#[tauri::command]
pub async fn delete_tag_cmd(id: String, state: State<'_, AppState>) -> Result<i64, String> {
    let pool = pool(&state).await?;
    service::delete_tag(&pool, &id).await
}

#[tauri::command]
pub async fn merge_tags_cmd(
    request: MergeTagsRequest,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    let pool = pool(&state).await?;
    service::merge_tags(&pool, &request.source_ids, &request.target_id).await
}

#[tauri::command]
pub async fn reorder_tags_cmd(
    items: Vec<ReorderTagItem>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let pool = pool(&state).await?;
    let tuples: Vec<(String, i64, Option<String>)> = items
        .into_iter()
        .map(|item| (item.id, item.sort_order, item.parent_id))
        .collect();
    service::reorder_tags(&pool, &tuples).await
}

#[tauri::command]
pub async fn set_tag_favorite_cmd(
    id: String,
    favorite: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let pool = pool(&state).await?;
    service::set_tag_favorite(&pool, &id, favorite).await
}

#[tauri::command]
pub async fn get_resource_tags_bulk_cmd(
    collection: Option<String>,
    resource_ids: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<HashMap<String, Vec<Tag>>, String> {
    let pool = pool(&state).await?;
    service::get_resource_tags_bulk(&pool, collection.as_deref(), resource_ids.as_deref()).await
}

#[tauri::command]
pub async fn set_resource_tags_cmd(
    resource_id: String,
    tag_ids: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let pool = pool(&state).await?;
    service::set_resource_tags_by_tags(&pool, &resource_id, &tag_ids).await
}

#[tauri::command]
pub async fn set_resource_tags_by_names_cmd(
    resource_id: String,
    names: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let pool = pool(&state).await?;
    service::set_resource_tags_by_names(&pool, &resource_id, &names).await
}

#[tauri::command]
pub async fn add_tags_to_resources_cmd(
    resource_ids: Vec<String>,
    tag_ids: Vec<String>,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    let pool = pool(&state).await?;
    service::add_tags_to_resources(&pool, &resource_ids, &tag_ids).await
}

#[tauri::command]
pub async fn remove_tags_from_resources_cmd(
    resource_ids: Vec<String>,
    tag_ids: Vec<String>,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    let pool = pool(&state).await?;
    service::remove_tags_from_resources(&pool, &resource_ids, &tag_ids).await
}

#[tauri::command]
pub async fn create_and_assign_tag_cmd(
    resource_ids: Vec<String>,
    name: String,
    color: Option<String>,
    state: State<'_, AppState>,
) -> Result<Tag, String> {
    let pool = pool(&state).await?;
    service::create_and_assign_tag(&pool, &resource_ids, &name, color).await
}

#[tauri::command]
pub async fn query_resource_ids_by_tags_cmd(
    request: TagFilterRequest,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let pool = pool(&state).await?;
    service::query_resource_ids_by_tags(
        &pool,
        &request.all_of,
        &request.any_of,
        &request.none_of,
        &request.types,
    )
    .await
}
