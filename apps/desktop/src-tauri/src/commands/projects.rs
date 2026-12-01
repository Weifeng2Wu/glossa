//! Projects folder: one parent folder, chosen by the user, whose subfolders are projects.

use serde::Serialize;
use std::path::PathBuf;

/// Entries scanned and folders returned, so a huge folder cannot stall the menu.
const MAX_ENTRIES: usize = 5_000;
const MAX_PROJECTS: usize = 500;

#[derive(Debug, Serialize, PartialEq)]
pub struct ProjectFolder {
    pub name: String,
    pub path: String,
}

async fn projects_root(root: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(root);
    if !path.is_absolute() {
        return Err("PROJECTS_ROOT".into());
    }
    match tokio::fs::metadata(&path).await {
        Ok(metadata) if metadata.is_dir() => Ok(path),
        _ => Err("PROJECTS_ROOT".into()),
    }
}

/// A single folder name that is valid on every platform and not hidden.
fn valid_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or("").to_ascii_lowercase();
    !name.is_empty()
        && name.len() <= 120
        && name.trim() == name
        && !name.starts_with('.')
        && !name.ends_with('.')
        && !name.chars().any(|c| {
            c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
        })
        && !matches!(stem.as_str(), "con" | "prn" | "aux" | "nul")
        && !((stem.starts_with("com") || stem.starts_with("lpt"))
            && stem.len() == 4
            && stem.ends_with(|c: char| ('1'..='9').contains(&c)))
}

/// Lists the visible subfolders of the projects folder, sorted by name. Links are skipped.
#[tauri::command]
pub async fn projects_list(root: String) -> Result<Vec<ProjectFolder>, String> {
    let root = projects_root(&root).await?;
    let mut entries = tokio::fs::read_dir(&root)
        .await
        .map_err(|_| "PROJECTS_ROOT")?;
    let mut folders = Vec::new();
    for _ in 0..MAX_ENTRIES {
        let Some(entry) = entries.next_entry().await.map_err(|_| "PROJECTS_ROOT")? else {
            break;
        };
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') || name.starts_with('$') {
            continue;
        }
        if entry.file_type().await.is_ok_and(|kind| kind.is_dir()) {
            folders.push(ProjectFolder {
                name,
                path: entry.path().to_string_lossy().into_owned(),
            });
        }
    }
    folders.sort_by_cached_key(|folder| folder.name.to_lowercase());
    folders.truncate(MAX_PROJECTS);
    Ok(folders)
}

/// Creates an empty project folder in the projects folder and returns its path.
#[tauri::command]
pub async fn projects_create(root: String, name: String) -> Result<String, String> {
    let root = projects_root(&root).await?;
    if !valid_name(&name) {
        return Err("PROJECTS_NAME".into());
    }
    let path = root.join(&name);
    tokio::fs::create_dir(&path).await.map_err(|error| {
        if error.kind() == std::io::ErrorKind::AlreadyExists {
            "PROJECTS_EXISTS"
        } else {
            "PROJECTS_CREATE"
        }
    })?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_portable_visible_names() {
        for name in ["thesis", "ICML 2026", "研究项目", "paper-v2.final", "com10"] {
            assert!(valid_name(name), "{name}");
        }
        for name in [
            "",
            ".git",
            "a/b",
            "a\\b",
            "C:",
            "name.",
            " padded",
            "CON",
            "nul.txt",
            "COM1",
            "lpt9",
            "tab\there",
        ] {
            assert!(!valid_name(name), "{name}");
        }
    }

    #[tokio::test]
    async fn lists_visible_subfolders_and_creates_new_ones() {
        let root = tempfile::tempdir().unwrap();
        for folder in ["thesis", "Beta", ".hidden", "$RECYCLE.BIN"] {
            std::fs::create_dir(root.path().join(folder)).unwrap();
        }
        std::fs::write(root.path().join("notes.md"), "").unwrap();
        let path = root.path().to_string_lossy().into_owned();

        let names = |folders: Vec<ProjectFolder>| -> Vec<String> {
            folders.into_iter().map(|folder| folder.name).collect()
        };
        assert_eq!(
            names(projects_list(path.clone()).await.unwrap()),
            ["Beta", "thesis"]
        );

        let created = projects_create(path.clone(), "paper".into()).await.unwrap();
        assert_eq!(PathBuf::from(created), root.path().join("paper"));
        assert_eq!(
            names(projects_list(path.clone()).await.unwrap()),
            ["Beta", "paper", "thesis"]
        );
        assert_eq!(
            projects_create(path.clone(), "paper".into())
                .await
                .unwrap_err(),
            "PROJECTS_EXISTS"
        );
        assert_eq!(
            projects_create(path.clone(), "../escape".into())
                .await
                .unwrap_err(),
            "PROJECTS_NAME"
        );
        assert_eq!(
            projects_list("relative/path".into()).await.unwrap_err(),
            "PROJECTS_ROOT"
        );
        assert_eq!(
            projects_list(root.path().join("notes.md").to_string_lossy().into_owned())
                .await
                .unwrap_err(),
            "PROJECTS_ROOT"
        );
    }
}
