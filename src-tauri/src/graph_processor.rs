// Graph Data Processor Module
// Handles filtering, node mapping, link processing, and centrality calculation
// for the Visual Graph View component.

use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::{HashMap, HashSet};

use crate::database::DatabaseManager;

/// Filter options passed from the frontend
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphFilters {
    pub show_packages: bool,
    pub show_bibliographies: bool,
    pub show_images: bool,
    pub show_classes: bool,
    pub show_dtx: bool,
    pub show_ins: bool,
}

/// A node in the graph
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: String,
    pub name: String,
    pub group: String, // Collection name for coloring
    pub kind: String,  // Resource kind (document, package, etc.)
    pub collection: String,
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub solution: Option<GraphSolution>,
    pub val: f64, // Node size based on centrality
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GraphSolution {
    pub id: String,
    pub source_path: String,
    pub finalized: bool,
    pub preferred: bool,
    pub archived: bool,
}

/// A link in the graph
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GraphLinkOutput {
    pub source: String,
    pub target: String,
    #[serde(rename = "type")]
    pub link_type: String,
}

/// The complete graph data returned to the frontend
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphData {
    pub nodes: Vec<GraphNode>,
    pub links: Vec<GraphLinkOutput>,
}

// Extensions that are allowed in the graph
const ALLOWED_EXTENSIONS: &[&str] = &[".tex", ".bib", ".sty", ".cls", ".dtx", ".ins"];

// Extensions that are explicitly excluded (build artifacts, images)
const EXCLUDED_EXTENSIONS: &[&str] = &[
    ".aux",
    ".log",
    ".out",
    ".toc",
    ".synctex.gz",
    ".fls",
    ".fdb_latexmk",
    ".bbl",
    ".blg",
    ".xdv",
    ".jpg",
    ".jpeg",
    ".png",
    ".pdf",
    ".svg",
];

/// Internal resource structure from database
struct ResourceRow {
    id: String,
    path: String,
    title: Option<String>,
    kind: Option<String>,
    collection: String,
    solution: Option<GraphSolution>,
}

/// Process graph data with filtering and centrality calculation
pub async fn process_graph_data(
    manager: &DatabaseManager,
    collections: Vec<String>,
    filters: GraphFilters,
) -> Result<GraphData, String> {
    if collections.is_empty() {
        return Ok(GraphData {
            nodes: vec![],
            links: vec![],
        });
    }

    // 1. Fetch resources from specified collections
    let placeholders: Vec<String> = collections.iter().map(|_| "?".to_string()).collect();
    let query = format!(
        "SELECT r.id, r.path, COALESCE(NULLIF(s.title,''),r.title) AS title,
                COALESCE(s.kind,r.type) AS kind, r.collection, s.id AS solution_id,
                s.source_path,s.finalized,s.archived,d.preferred
         FROM resources r LEFT JOIN solution_files s ON s.path=r.path AND r.type='file'
         LEFT JOIN solution_details d ON d.solution_id=s.id
         WHERE r.collection IN ({})",
        placeholders.join(", ")
    );

    let mut query_builder = sqlx::query(&query);
    for coll in &collections {
        query_builder = query_builder.bind(coll);
    }

    let rows = query_builder
        .fetch_all(&manager.pool)
        .await
        .map_err(|e| e.to_string())?;

    let resources: Vec<ResourceRow> = rows
        .iter()
        .map(|row| ResourceRow {
            id: row.get("id"),
            path: row.get("path"),
            title: row.get("title"),
            kind: row.get("kind"),
            collection: row.get("collection"),
            solution: row
                .get::<Option<String>, _>("solution_id")
                .map(|id| GraphSolution {
                    id,
                    source_path: row.get("source_path"),
                    finalized: row.get("finalized"),
                    preferred: row.get("preferred"),
                    archived: row.get("archived"),
                }),
        })
        .collect();

    // 2. Fetch all dependencies (links)
    let all_links = manager.get_all_dependencies().await?;

    // 3. Filter resources by extension (allowed list)
    let active_resources: Vec<&ResourceRow> = resources
        .iter()
        .filter(|r| {
            let lower_path = r.path.to_lowercase();

            // Check allowed extensions first
            if ALLOWED_EXTENSIONS
                .iter()
                .any(|ext| lower_path.ends_with(ext))
            {
                return true;
            }

            // Exclude known artifacts/images
            if EXCLUDED_EXTENSIONS
                .iter()
                .any(|ext| lower_path.ends_with(ext))
            {
                return false;
            }

            false
        })
        .collect();

    // 4. Apply UI filter toggles
    let filtered_resources: Vec<&ResourceRow> = active_resources
        .into_iter()
        .filter(|r| {
            let kind = r.kind.as_deref().unwrap_or("document");
            let lower_path = r.path.to_lowercase();

            // Always show .tex files
            if lower_path.ends_with(".tex") {
                return true;
            }

            // Apply filter toggles
            if kind == "package" && !filters.show_packages {
                return false;
            }
            if kind == "bibliography" && !filters.show_bibliographies {
                return false;
            }
            if kind == "image" && !filters.show_images {
                return false;
            }
            if kind == "class" && !filters.show_classes {
                return false;
            }
            if kind == "dtx" && !filters.show_dtx {
                return false;
            }
            if kind == "ins" && !filters.show_ins {
                return false;
            }

            true
        })
        .collect();

    // 5. Build node ID set for link filtering
    let node_ids: HashSet<&String> = filtered_resources.iter().map(|r| &r.id).collect();

    // 6. Filter links to only include those with both endpoints in our node set
    let filtered_links: Vec<GraphLinkOutput> = all_links
        .into_iter()
        .filter(|(source, target, _)| node_ids.contains(source) && node_ids.contains(target))
        .map(|(source, target, link_type)| GraphLinkOutput {
            source,
            target,
            link_type,
        })
        .collect();

    // 7. Calculate centrality (connection count per node)
    let mut connection_count: HashMap<&String, usize> = HashMap::new();
    for link in &filtered_links {
        *connection_count.entry(&link.source).or_insert(0) += 1;
        *connection_count.entry(&link.target).or_insert(0) += 1;
    }

    // 8. Build final nodes with centrality-based sizing
    let nodes: Vec<GraphNode> = filtered_resources
        .iter()
        .map(|r| {
            let kind = r.kind.as_deref().unwrap_or("document").to_string();
            let name = r.title.clone().unwrap_or_else(|| {
                r.path
                    .rsplit(['/', '\\'])
                    .next()
                    .unwrap_or(&r.id)
                    .to_string()
            });

            let count = connection_count.get(&r.id).copied().unwrap_or(0);
            // Cap size: val = min(10, 1 + count * 0.5)
            let val = (1.0 + count as f64 * 0.5).min(10.0);

            GraphNode {
                id: r.id.clone(),
                name,
                group: r.collection.clone(),
                kind,
                collection: r.collection.clone(),
                path: r.path.clone(),
                solution: r.solution.clone(),
                val,
            }
        })
        .collect();

    Ok(GraphData {
        nodes,
        links: filtered_links,
    })
}

/// Tauri command to get processed graph data
#[tauri::command]
pub async fn get_graph_data_cmd(
    state: tauri::State<'_, crate::AppState>,
    collections: Vec<String>,
    filters: GraphFilters,
) -> Result<GraphData, String> {
    let guard = state.db_manager.lock().await;
    let manager = guard.as_ref().ok_or("Database not initialized")?;

    process_graph_data(manager, collections, filters).await
}
