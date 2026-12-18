use serde::{Deserialize, Serialize};

/// Fixed palette used for automatic coloring and the Tag Studio swatches.
pub const TAG_PALETTE: &[&str] = &[
    "#e8590c", "#d6336c", "#7950f2", "#4263eb", "#1c7ed6", "#0ca678", "#74b816", "#f08c00",
    "#f76707", "#ae3ec9", "#1098ad", "#e03131",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: String,
    pub name: String,
    pub name_key: String,
    pub color: Option<String>,
    pub icon: Option<String>,
    pub description: Option<String>,
    pub parent_id: Option<String>,
    pub is_group: bool,
    pub sort_order: i64,
    pub is_favorite: bool,
    pub archived: bool,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub total: i64,
    pub files: i64,
    pub documents: i64,
    pub tables: i64,
    pub figures: i64,
    pub commands: i64,
    pub packages: i64,
    pub classes: i64,
    pub preambles: i64,
    pub bibliography: i64,
    pub bib_entries: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTagRequest {
    pub name: String,
    pub color: Option<String>,
    pub icon: Option<String>,
    pub description: Option<String>,
    pub parent_id: Option<String>,
    #[serde(default)]
    pub is_group: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTagRequest {
    pub id: String,
    pub name: Option<String>,
    pub color: Option<String>,
    pub icon: Option<String>,
    pub description: Option<String>,
    /// Empty string clears the parent group.
    pub parent_id: Option<String>,
    pub archived: Option<bool>,
    pub is_favorite: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeTagsRequest {
    pub source_ids: Vec<String>,
    pub target_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderTagItem {
    pub id: String,
    pub sort_order: i64,
    pub parent_id: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagFilterRequest {
    pub all_of: Vec<String>,
    pub any_of: Vec<String>,
    pub none_of: Vec<String>,
    pub types: Vec<String>,
}
