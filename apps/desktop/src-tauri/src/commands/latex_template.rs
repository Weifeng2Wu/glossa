use super::fs::ProjectState;
use super::library::{project_relative, safe_name};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use walkdir::WalkDir;

const TEMPLATES_DIRECTORY: &str = "templates";
const FILE_LIMIT: usize = 500;
const SIZE_LIMIT: u64 = 64 * 1024 * 1024;
const DEPTH_LIMIT: usize = 6;

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedTemplate {
    /// Project-relative folder holding the kit.
    pub directory: String,
    /// Project-relative `.tex` files in the kit, the candidates for a template.
    pub templates: Vec<String>,
}

fn is_tex(path: &Path) -> bool {
    path.extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("tex"))
}

/// Hidden entries and macOS archive debris are not part of a kit.
fn is_skipped(name: &std::ffi::OsStr) -> bool {
    let name = name.to_string_lossy();
    name.starts_with('.') || name == "__MACOSX"
}

/// The regular files of a kit, relative to it; symlinks are never followed.
fn kit_files(source: &Path) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    let mut total = 0u64;
    let walker = WalkDir::new(source)
        .max_depth(DEPTH_LIMIT)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| entry.depth() == 0 || !is_skipped(entry.file_name()));
    for entry in walker {
        let entry = entry.map_err(|error| error.to_string())?;
        if !entry.file_type().is_file() {
            continue;
        }
        total += entry.metadata().map_err(|error| error.to_string())?.len();
        if files.len() >= FILE_LIMIT || total > SIZE_LIMIT {
            return Err("TEMPLATE_TOO_LARGE".into());
        }
        let relative = entry
            .path()
            .strip_prefix(source)
            .map_err(|error| error.to_string())?;
        files.push(relative.to_path_buf());
    }
    if !files.iter().any(|file| is_tex(file)) {
        return Err("TEMPLATE_NO_TEX".into());
    }
    Ok(files)
}

fn tex_files(root: &Path, directory: &Path, files: &[PathBuf]) -> Vec<String> {
    let mut templates: Vec<String> = files
        .iter()
        .filter(|file| is_tex(file))
        .filter_map(|file| {
            directory
                .join(file)
                .strip_prefix(root)
                .ok()
                .map(project_relative)
        })
        .collect();
    templates.sort();
    templates
}

/// Copies a venue's unzipped LaTeX kit into `templates/<name>/`. A folder already in the
/// project is used where it is.
fn import_template(
    project: &str,
    expected_project: &str,
    source: &str,
) -> Result<ImportedTemplate, String> {
    let root = std::fs::canonicalize(project).map_err(|error| error.to_string())?;
    if root != std::fs::canonicalize(expected_project).map_err(|error| error.to_string())? {
        return Err("TEMPLATE_PROJECT_CHANGED".into());
    }
    let source =
        std::fs::canonicalize(source).map_err(|_| "TEMPLATE_INVALID_SOURCE".to_string())?;
    if !source.is_dir() {
        return Err("TEMPLATE_INVALID_SOURCE".into());
    }
    let files = kit_files(&source)?;
    if let Ok(relative) = source.strip_prefix(&root) {
        return Ok(ImportedTemplate {
            directory: project_relative(relative),
            templates: tex_files(&root, &source, &files),
        });
    }

    let parent = root.join(TEMPLATES_DIRECTORY);
    match std::fs::symlink_metadata(&parent) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => {
            return Err("TEMPLATE_UNSAFE_DIRECTORY".into());
        }
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            std::fs::create_dir(&parent).map_err(|error| error.to_string())?;
        }
        Err(error) => return Err(error.to_string()),
    }
    let name = safe_name(
        &source
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
        "template",
    );
    for index in 0..1000 {
        let folder = if index == 0 {
            name.clone()
        } else {
            format!("{name}-{index}")
        };
        let directory = parent.join(&folder);
        match std::fs::create_dir(&directory) {
            Ok(()) => {
                let copied = files.iter().try_for_each(|file| {
                    let target = directory.join(file);
                    if let Some(folder) = target.parent() {
                        std::fs::create_dir_all(folder)?;
                    }
                    std::fs::copy(source.join(file), target).map(|_| ())
                });
                if let Err(error) = copied {
                    let _ = std::fs::remove_dir_all(&directory);
                    return Err(error.to_string());
                }
                return Ok(ImportedTemplate {
                    directory: format!("{TEMPLATES_DIRECTORY}/{folder}"),
                    templates: tex_files(&root, &directory, &files),
                });
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.to_string()),
        }
    }
    Err("TEMPLATE_NAME_UNAVAILABLE".into())
}

#[tauri::command]
pub async fn latex_import_template(
    state: tauri::State<'_, Mutex<ProjectState>>,
    source_path: String,
    expected_project: String,
) -> Result<ImportedTemplate, String> {
    let project = state
        .lock()
        .map_err(|error| error.to_string())?
        .project_path
        .clone()
        .ok_or_else(|| "No project open".to_string())?;
    tokio::task::spawn_blocking(move || import_template(&project, &expected_project, &source_path))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(path: &Path, content: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    }

    #[test]
    fn copies_a_kit_into_templates() {
        let project = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let kit = outside.path().join("AAAI 2026 kit");
        write(
            &kit.join("anonymous-submission.tex"),
            "\\documentclass{article}",
        );
        write(&kit.join("aaai2026.sty"), "% style");
        write(&kit.join("figures/fig.pdf"), "%PDF-");
        write(&kit.join(".DS_Store"), "");
        write(&kit.join("__MACOSX/junk.tex"), "");
        let root = project.path().to_string_lossy().to_string();

        let first = import_template(&root, &root, &kit.to_string_lossy()).unwrap();
        assert_eq!(first.directory, "templates/AAAI-2026-kit");
        assert_eq!(
            first.templates,
            vec!["templates/AAAI-2026-kit/anonymous-submission.tex"]
        );
        let copied = project.path().join("templates/AAAI-2026-kit");
        assert!(copied.join("aaai2026.sty").is_file());
        assert!(copied.join("figures/fig.pdf").is_file());
        assert!(!copied.join(".DS_Store").exists());
        assert!(!copied.join("__MACOSX").exists());

        let second = import_template(&root, &root, &kit.to_string_lossy()).unwrap();
        assert_eq!(second.directory, "templates/AAAI-2026-kit-1");
    }

    #[test]
    fn uses_a_kit_already_in_the_project() {
        let project = tempfile::tempdir().unwrap();
        write(&project.path().join("kits/iclr/iclr.tex"), "x");
        let root = project.path().to_string_lossy().to_string();
        let kit = project.path().join("kits/iclr");
        let imported = import_template(&root, &root, &kit.to_string_lossy()).unwrap();
        assert_eq!(
            imported,
            ImportedTemplate {
                directory: "kits/iclr".into(),
                templates: vec!["kits/iclr/iclr.tex".into()],
            }
        );
        assert!(!project.path().join(TEMPLATES_DIRECTORY).exists());
    }

    #[test]
    fn rejects_folders_without_tex_and_a_changed_project() {
        let project = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let kit = tempfile::tempdir().unwrap();
        write(&kit.path().join("readme.txt"), "x");
        let root = project.path().to_string_lossy().to_string();
        let source = kit.path().to_string_lossy().to_string();
        assert_eq!(
            import_template(&root, &root, &source).unwrap_err(),
            "TEMPLATE_NO_TEX"
        );
        assert_eq!(
            import_template(&root, &other.path().to_string_lossy(), &source).unwrap_err(),
            "TEMPLATE_PROJECT_CHANGED"
        );
        assert_eq!(
            import_template(
                &root,
                &root,
                &kit.path().join("readme.txt").to_string_lossy()
            )
            .unwrap_err(),
            "TEMPLATE_INVALID_SOURCE"
        );
    }
}
