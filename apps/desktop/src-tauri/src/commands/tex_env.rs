//! Where TeX distributions keep their programs, independent of the PATH Glossa was launched
//! with. A desktop launch may carry a PATH from before the distribution was installed (Windows)
//! or none of the shell's additions at all (macOS), so detection and compilation search the
//! fresh CLI search path plus each distribution's default install locations.

use super::util::cli_search_paths;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

/// A path TeX can run from on every platform: printable ASCII without spaces.
fn portable(path: &Path) -> bool {
    path.to_str()
        .is_some_and(|text| text.chars().all(|c| c.is_ascii_graphic()))
}

/// Where Glossa installs its own TinyTeX, as `<root>/TinyTeX`. On Windows this is
/// `%LOCALAPPDATA%\Glossa`, or `%ProgramData%\Glossa` when the user folder has spaces or
/// non-ASCII characters, which TeX cannot run from (TinyTeX's own installer does the same).
/// On macOS and Linux it is `~/.glossa`, beside the other tools Glossa installs.
fn managed_root_from(env: impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    let var = |name: &str| {
        env(name)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
    };
    if cfg!(windows) {
        var("LOCALAPPDATA")
            .map(|base| base.join("Glossa"))
            .filter(|root| portable(root))
            .or_else(|| var("ProgramData").map(|base| base.join("Glossa")))
    } else {
        var("HOME").map(|home| home.join(".glossa"))
    }
}

pub fn managed_tex_root() -> Option<PathBuf> {
    managed_root_from(|name| std::env::var_os(name))
}

/// `bin/<platform>` directories of Glossa's own TinyTeX, if installed.
pub fn managed_bin_dirs() -> Vec<PathBuf> {
    managed_tex_root()
        .map(|root| bin_dirs(&root.join("TinyTeX")))
        .unwrap_or_default()
}

/// `<root>/bin/<platform>` directories of a TeX Live or TinyTeX tree.
fn bin_dirs(root: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(root.join("bin")) else {
        return Vec::new();
    };
    let mut dirs: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
        .collect();
    dirs.sort();
    dirs
}

/// `<base>/<year>/bin/<platform>` directories of TeX Live installs, newest year first.
fn texlive_bin_dirs(base: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(base) else {
        return Vec::new();
    };
    let mut years: Vec<PathBuf> = entries
        .flatten()
        .filter(|entry| {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            name.len() == 4 && name.chars().all(|c| c.is_ascii_digit())
        })
        .map(|entry| entry.path())
        .collect();
    years.sort_by(|left, right| right.cmp(left));
    years.iter().flat_map(|year| bin_dirs(year)).collect()
}

/// Default install locations of TeX distributions, given an environment lookup.
fn fallback_dirs(env: impl Fn(&str) -> Option<OsString>) -> Vec<PathBuf> {
    let var = |name: &str| {
        env(name)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
    };
    let mut dirs = Vec::new();
    // TinyTeX honours TINYTEX_DIR, and installs into <dir>/TinyTeX.
    if let Some(root) = var("TINYTEX_DIR") {
        dirs.extend(bin_dirs(&root.join("TinyTeX")));
    }
    #[cfg(windows)]
    {
        // TinyTeX uses %APPDATA% unless that path has spaces or non-ASCII characters, in which
        // case it installs into %ProgramData%.
        for base in [var("APPDATA"), var("ProgramData")].into_iter().flatten() {
            dirs.extend(bin_dirs(&base.join("TinyTeX")));
        }
        let drive = var("SystemDrive").unwrap_or_else(|| PathBuf::from("C:"));
        dirs.extend(texlive_bin_dirs(&drive.join("\\texlive")));
        for base in [var("ProgramW6432"), var("ProgramFiles")]
            .into_iter()
            .flatten()
        {
            dirs.push(base.join("MiKTeX").join("miktex").join("bin").join("x64"));
        }
        if let Some(base) = var("ProgramFiles(x86)") {
            dirs.push(base.join("MiKTeX").join("miktex").join("bin"));
        }
        if let Some(base) = var("LOCALAPPDATA") {
            dirs.push(
                base.join("Programs")
                    .join("MiKTeX")
                    .join("miktex")
                    .join("bin")
                    .join("x64"),
            );
        }
    }
    #[cfg(unix)]
    {
        let home = var("HOME");
        #[cfg(target_os = "macos")]
        {
            if let Some(home) = &home {
                dirs.extend(bin_dirs(&home.join("Library").join("TinyTeX")));
            }
            dirs.push(PathBuf::from("/Library/TeX/texbin"));
        }
        #[cfg(not(target_os = "macos"))]
        {
            if let Some(home) = &home {
                dirs.extend(bin_dirs(&home.join(".TinyTeX")));
            }
        }
        dirs.extend(texlive_bin_dirs(Path::new("/usr/local/texlive")));
        // TinyTeX links its programs into ~/bin when /usr/local/bin is not writable.
        if let Some(home) = &home {
            dirs.push(home.join("bin"));
        }
    }
    dirs
}

/// Glossa's own TinyTeX first, then the fresh CLI search path and TeX install locations,
/// without duplicates.
pub fn tex_search_paths() -> Vec<PathBuf> {
    let mut paths = managed_bin_dirs();
    for dir in cli_search_paths()
        .into_iter()
        .chain(fallback_dirs(|name| std::env::var_os(name)))
    {
        if !paths.contains(&dir) {
            paths.push(dir);
        }
    }
    paths
}

/// Finds a TeX program by name in `paths`. On Windows, `.exe`, then `.bat` (tlmgr), then `.cmd`.
pub fn find_tex_program(name: &str, paths: &[PathBuf]) -> Option<PathBuf> {
    let names: Vec<String> = if cfg!(windows) {
        ["exe", "bat", "cmd"]
            .iter()
            .map(|ext| format!("{name}.{ext}"))
            .collect()
    } else {
        vec![name.to_string()]
    };
    paths.iter().find_map(|dir| {
        names
            .iter()
            .map(|file| dir.join(file))
            .find(|candidate| candidate.is_file())
    })
}

/// PATH for TeX processes: the program's own directory first, so latexmk and tlmgr run helpers
/// from the same distribution, then the TeX search path.
pub fn tex_environment_path(program: &str) -> OsString {
    let mut paths = Vec::new();
    if let Some(parent) = Path::new(program)
        .parent()
        .filter(|dir| !dir.as_os_str().is_empty())
    {
        paths.push(parent.to_path_buf());
    }
    paths.extend(tex_search_paths());
    std::env::join_paths(paths).unwrap_or_else(|_| std::env::var_os("PATH").unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn program(dir: &Path, name: &str) -> PathBuf {
        std::fs::create_dir_all(dir).unwrap();
        let file = dir.join(if cfg!(windows) {
            format!("{name}.exe")
        } else {
            name.to_string()
        });
        std::fs::write(&file, "").unwrap();
        file
    }

    #[test]
    fn finds_texlive_by_any_year_and_platform_newest_first() {
        let base = tempfile::tempdir().unwrap();
        program(&base.path().join("2024/bin/x86_64-linux"), "pdflatex");
        let newest = program(&base.path().join("2026/bin/aarch64-linux"), "pdflatex");
        std::fs::create_dir_all(base.path().join("texmf-local/bin/x86_64-linux")).unwrap();
        let dirs = texlive_bin_dirs(base.path());
        assert_eq!(dirs.len(), 2);
        assert_eq!(find_tex_program("pdflatex", &dirs), Some(newest));
        assert_eq!(find_tex_program("xelatex", &dirs), None);
    }

    #[test]
    fn honours_tinytex_dir() {
        let root = tempfile::tempdir().unwrap();
        let platform = if cfg!(windows) {
            "windows"
        } else {
            "x86_64-linux"
        };
        let latexmk = program(&root.path().join("TinyTeX/bin").join(platform), "latexmk");
        let dirs = fallback_dirs(|name| (name == "TINYTEX_DIR").then(|| root.path().into()));
        assert_eq!(find_tex_program("latexmk", &dirs), Some(latexmk));
    }

    #[cfg(windows)]
    #[test]
    fn finds_tinytex_in_program_data_for_non_ascii_user_folders() {
        let data = tempfile::tempdir().unwrap();
        let pdflatex = program(&data.path().join("TinyTeX/bin/windows"), "pdflatex");
        let tlmgr = data.path().join("TinyTeX/bin/windows/tlmgr.bat");
        std::fs::write(&tlmgr, "").unwrap();
        let dirs = fallback_dirs(|name| match name {
            "APPDATA" => Some("C:\\Users\\홍길동\\AppData\\Roaming".into()),
            "ProgramData" => Some(data.path().into()),
            _ => None,
        });
        assert_eq!(find_tex_program("pdflatex", &dirs), Some(pdflatex));
        assert_eq!(find_tex_program("tlmgr", &dirs), Some(tlmgr));
    }

    #[test]
    fn managed_root_avoids_paths_tex_cannot_use() {
        let root = |local: &str| {
            managed_root_from(|name| match name {
                "LOCALAPPDATA" => Some(local.into()),
                "ProgramData" => Some("C:\\ProgramData".into()),
                "HOME" => Some("/home/kim".into()),
                _ => None,
            })
        };
        if cfg!(windows) {
            assert_eq!(
                root("C:\\Users\\kim\\AppData\\Local"),
                Some(PathBuf::from("C:\\Users\\kim\\AppData\\Local\\Glossa"))
            );
            for unusable in [
                "C:\\Users\\김민수\\AppData\\Local",
                "C:\\Users\\Min Su\\AppData\\Local",
            ] {
                assert_eq!(
                    root(unusable),
                    Some(PathBuf::from("C:\\ProgramData\\Glossa"))
                );
            }
        } else {
            assert_eq!(root(""), Some(PathBuf::from("/home/kim/.glossa")));
        }
    }

    #[test]
    fn environment_path_starts_with_the_program_directory() {
        let dir = tempfile::tempdir().unwrap();
        let latexmk = program(dir.path(), "latexmk");
        let path = tex_environment_path(&latexmk.to_string_lossy());
        assert_eq!(
            std::env::split_paths(&path).next().as_deref(),
            Some(dir.path())
        );
        let bare = tex_environment_path("latexmk");
        assert_ne!(
            std::env::split_paths(&bare).next().as_deref(),
            Some(Path::new(""))
        );
    }
}
