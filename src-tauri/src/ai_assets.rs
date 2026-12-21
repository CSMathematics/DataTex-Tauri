use directories::ProjectDirs;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

const MAX_FILES: usize = 300;
const MAX_FILE_BYTES: u64 = 512 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAssetFile {
    pub path: String,
    pub scope: String,
    pub source_root: String,
    pub kind: String,
    pub raw: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAssetListing {
    pub files: Vec<AiAssetFile>,
    pub global_root: String,
    pub project_roots: Vec<String>,
}

fn global_assets_root() -> Option<PathBuf> {
    ProjectDirs::from("", "", "datatex").map(|dirs| dirs.config_dir().to_path_buf())
}

fn push_file(
    out: &mut Vec<AiAssetFile>,
    path: &Path,
    kind: &str,
    scope: &str,
    source_root: &Path,
) -> bool {
    if out.len() >= MAX_FILES {
        return false;
    }
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(_) => return true,
    };
    if metadata.file_type().is_symlink() || !metadata.file_type().is_file() {
        return true;
    }
    if metadata.len() > MAX_FILE_BYTES {
        return true;
    }
    let raw = match fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(_) => return true,
    };
    out.push(AiAssetFile {
        path: path.to_string_lossy().to_string(),
        scope: scope.to_string(),
        source_root: source_root.to_string_lossy().to_string(),
        kind: kind.to_string(),
        raw,
    });
    true
}

/// Scans `<base>/skills/<name>/SKILL.md` and `<base>/commands/<name>.md`.
fn scan_asset_base(out: &mut Vec<AiAssetFile>, base: &Path, scope: &str, source_root: &Path) -> bool {
    let skills_dir = base.join("skills");
    if let Ok(entries) = fs::read_dir(&skills_dir) {
        let mut dirs: Vec<PathBuf> = entries
            .flatten()
            .filter(|entry| entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false))
            .map(|entry| entry.path())
            .collect();
        dirs.sort();
        for dir in dirs {
            let skill = dir.join("SKILL.md");
            if skill.is_file() && !push_file(out, &skill, "skill", scope, source_root) {
                return false;
            }
        }
    }

    let commands_dir = base.join("commands");
    if let Ok(entries) = fs::read_dir(&commands_dir) {
        let mut files: Vec<PathBuf> = entries
            .flatten()
            .filter(|entry| {
                entry
                    .path()
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .map(|ext| ext.eq_ignore_ascii_case("md"))
                    .unwrap_or(false)
            })
            .map(|entry| entry.path())
            .collect();
        files.sort();
        for file in files {
            if !push_file(out, &file, "command", scope, source_root) {
                return false;
            }
        }
    }
    true
}

#[tauri::command]
pub fn list_ai_asset_files_cmd(project_roots: Vec<String>) -> Result<AiAssetListing, String> {
    let mut files: Vec<AiAssetFile> = Vec::new();
    let mut normalized_projects: Vec<PathBuf> = Vec::new();

    for raw_root in project_roots {
        let trimmed = raw_root.trim();
        if trimmed.is_empty() {
            continue;
        }
        let root = PathBuf::from(trimmed);
        if normalized_projects.iter().any(|existing| existing == &root) {
            continue;
        }
        normalized_projects.push(root.clone());
        let canonical = fs::canonicalize(&root).unwrap_or(root);
        if canonical.is_dir() {
            scan_asset_base(
                &mut files,
                &canonical.join(".agents"),
                "project",
                &canonical,
            );
        }
    }

    let global_root = global_assets_root();
    let global_root_string = global_root
        .as_ref()
        .map(|path| path.to_string_lossy().to_string())
        .unwrap_or_default();
    if let Some(ref root) = global_root {
        if root.is_dir() {
            scan_asset_base(&mut files, root, "global", root);
        }
    }

    Ok(AiAssetListing {
        files,
        global_root: global_root_string,
        project_roots: normalized_projects
            .iter()
            .map(|path| path.to_string_lossy().to_string())
            .collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_project_skills_and_commands() {
        let root = std::env::temp_dir().join(format!(
            "datatex-ai-assets-{}",
            uuid::Uuid::new_v4()
        ));
        let skill_dir = root.join(".agents/skills/table-builder");
        let commands_dir = root.join(".agents/commands");
        fs::create_dir_all(&skill_dir).expect("create skill dir");
        fs::create_dir_all(&commands_dir).expect("create commands dir");
        fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: table-builder\ndescription: Tables\n---\nBuild tables.",
        )
        .expect("write skill");
        fs::write(
            commands_dir.join("explain.md"),
            "---\ndescription: Explain\n---\nExplain $ARGUMENTS",
        )
        .expect("write command");

        let mut files = Vec::new();
        assert!(scan_asset_base(
            &mut files,
            &root.join(".agents"),
            "project",
            &root
        ));
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].kind, "skill");
        assert!(files[0].path.ends_with("skills/table-builder/SKILL.md"));
        assert_eq!(files[1].kind, "command");
        assert!(files[1].path.ends_with("commands/explain.md"));

        let _ = fs::remove_dir_all(&root);
    }
}
