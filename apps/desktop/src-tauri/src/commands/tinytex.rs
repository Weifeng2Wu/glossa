//! TinyTeX managed by Glossa: a pinned official TinyTeX-1 release, checked against the SHA-256
//! GitHub publishes for it, and installed into a folder Glossa owns (see
//! `tex_env::managed_tex_root`). Compiler detection looks there first, so a managed install
//! never depends on PATH, and the user's PATH and shell profiles are left untouched.

use super::latex::{InstallProgress, InstallResult};
use super::tex_env::{find_tex_program, managed_bin_dirs, managed_tex_root, tex_environment_path};
use super::util::command;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

const VERSION: &str = "2026.12";
/// TinyTeX-1 bundles for each platform with their published SHA-256. The macOS bundle is
/// universal; the Windows bundle is a self-extracting archive that also runs on ARM64.
const BUNDLES: [(&str, &str); 4] = [
    (
        "darwin",
        "5ef214c3e1fc5de02f8300c766e480a11c1853e51062a80800eeb931cf88a632",
    ),
    (
        "linux-x86_64",
        "9de970c52b87b7287eca8158e27d9d857e21e5a8ac1cc9fa35efa20e894a1ca4",
    ),
    (
        "linux-arm64",
        "90f049d49e2cbfe27ac1abe616f1b58e4fefd9d7e2204ce78a51ed1fc74fe795",
    ),
    (
        "windows",
        "2fe98de937fbc12b3a39094b19165dfa4f8b03aced4d2152ecc35ccb4a7e4656",
    ),
];
const BUNDLE_LIMIT: u64 = 256 * 1024 * 1024;
const DOWNLOAD_HOSTS: [&str; 3] = [
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
];

/// The bundle file name and checksum for this platform, or `None` without an official build.
fn bundle() -> Option<(String, &'static str)> {
    let platform = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", _) => "darwin",
        ("linux", "x86_64") => "linux-x86_64",
        ("linux", "aarch64") => "linux-arm64",
        ("windows", "x86_64" | "aarch64") => "windows",
        _ => return None,
    };
    let extension = if platform == "windows" {
        "exe"
    } else {
        "tar.xz"
    };
    BUNDLES
        .iter()
        .find(|(name, _)| *name == platform)
        .map(|(name, checksum)| {
            (
                format!("TinyTeX-1-{name}-v{VERSION}.{extension}"),
                *checksum,
            )
        })
}

fn trusted_download(url: &url::Url) -> bool {
    url.scheme() == "https"
        && url
            .host_str()
            .is_some_and(|host| DOWNLOAD_HOSTS.contains(&host))
}

fn hex(digest: &[u8]) -> String {
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn report(app: &AppHandle, stage: &str, message: impl Into<String>, progress: Option<f32>) {
    let _ = app.emit(
        "latex-install-progress",
        InstallProgress {
            stage: stage.to_string(),
            message: message.into(),
            progress,
        },
    );
}

/// Streams the bundle to `target`, hashing as it goes. Fails unless the SHA-256 matches.
async fn download(
    app: &AppHandle,
    name: &str,
    checksum: &str,
    target: &Path,
) -> Result<(), String> {
    let url = url::Url::parse(&format!(
        "https://github.com/rstudio/tinytex-releases/releases/download/v{VERSION}/{name}"
    ))
    .map_err(|error| error.to_string())?;
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(120))
        .user_agent(concat!("Glossa/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 5 && trusted_download(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("Download left the trusted hosts.")
            }
        }))
        .build()
        .map_err(|_| "TINYTEX_DOWNLOAD".to_string())?;
    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|_| "TINYTEX_DOWNLOAD".to_string())?;
    if !response.status().is_success() {
        return Err("TINYTEX_DOWNLOAD".into());
    }
    let total = response.content_length().filter(|size| *size > 0);
    let mut file = tokio::fs::File::create(target)
        .await
        .map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    let mut reported = 0;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "TINYTEX_DOWNLOAD".to_string())?
    {
        received += chunk.len() as u64;
        if received > BUNDLE_LIMIT {
            return Err("TINYTEX_DOWNLOAD".into());
        }
        hasher.update(&chunk);
        file.write_all(&chunk)
            .await
            .map_err(|error| error.to_string())?;
        if let Some(total) = total {
            let percent = (received * 100 / total).min(100);
            if percent >= reported + 2 {
                reported = percent;
                report(
                    app,
                    "downloading",
                    format!("Downloading TinyTeX {VERSION}… {percent}%"),
                    Some(0.05 + 0.7 * percent as f32 / 100.0),
                );
            }
        }
    }
    file.flush().await.map_err(|error| error.to_string())?;
    if hex(&hasher.finalize()) != checksum {
        return Err("TINYTEX_CHECKSUM".into());
    }
    Ok(())
}

/// The TinyTeX tree inside an extracted bundle: `TinyTeX` (macOS, Windows) or `.TinyTeX` (Linux).
fn extracted_tree(staging: &Path) -> Option<PathBuf> {
    ["TinyTeX", ".TinyTeX"]
        .iter()
        .map(|name| staging.join(name))
        .find(|tree| tree.join("bin").is_dir())
}

async fn extract(bundle: &Path, staging: &Path) -> Result<PathBuf, String> {
    let status = if cfg!(windows) {
        // A 7-Zip self-extracting archive; `-y` unpacks `TinyTeX\` into the working directory.
        command(bundle)
            .arg("-y")
            .current_dir(staging)
            .status()
            .await
    } else {
        // The system tar reads .tar.xz (macOS natively, Linux with xz installed).
        command("tar")
            .arg("-xf")
            .arg(bundle)
            .arg("-C")
            .arg(staging)
            .status()
            .await
    }
    .map_err(|_| "TINYTEX_EXTRACT".to_string())?;
    if !status.success() {
        return Err("TINYTEX_EXTRACT".into());
    }
    extracted_tree(staging).ok_or_else(|| "TINYTEX_EXTRACT".into())
}

/// Swaps the new tree into `<root>/TinyTeX`, removing any earlier managed install.
async fn replace_tree(tree: &Path, root: &Path) -> Result<(), String> {
    let target = root.join("TinyTeX");
    if tokio::fs::metadata(&target).await.is_ok() {
        let previous = root.join(format!(".previous-{}", uuid::Uuid::new_v4()));
        tokio::fs::rename(&target, &previous)
            .await
            .map_err(|error| error.to_string())?;
        let _ = tokio::fs::remove_dir_all(&previous).await;
    }
    tokio::fs::rename(tree, &target)
        .await
        .map_err(|error| error.to_string())
}

/// Downloads, verifies and installs Glossa's own TinyTeX.
pub async fn install(app: &AppHandle) -> Result<InstallResult, String> {
    let failure = |message: &str| InstallResult {
        success: false,
        message: message.to_string(),
        needs_restart: false,
    };
    let Some((name, checksum)) = bundle() else {
        return Ok(failure(
            "TinyTeX has no prebuilt release for this platform. Install TeX Live from https://tug.org/texlive/.",
        ));
    };
    let root = managed_tex_root().ok_or("TINYTEX_LOCATION")?;
    tokio::fs::create_dir_all(&root)
        .await
        .map_err(|error| error.to_string())?;
    // Staging sits beside the target so the final move is a rename on the same volume.
    let staging = tempfile::Builder::new()
        .prefix(".install-")
        .tempdir_in(&root)
        .map_err(|error| error.to_string())?;
    let archive = staging.path().join(&name);

    report(
        app,
        "downloading",
        format!("Downloading TinyTeX {VERSION}…"),
        Some(0.05),
    );
    match download(app, &name, checksum, &archive).await {
        Ok(()) => {}
        Err(code) if code == "TINYTEX_CHECKSUM" => {
            return Ok(failure(
                "The TinyTeX download failed its integrity check. Try again.",
            ))
        }
        Err(_) => {
            return Ok(failure(
                "Could not download TinyTeX. Check your internet connection and try again.",
            ))
        }
    }

    report(app, "installing", "Unpacking TinyTeX…", Some(0.8));
    let Ok(tree) = extract(&archive, staging.path()).await else {
        let hint = if cfg!(target_os = "linux") {
            " On Linux, unpacking needs the xz tool (xz-utils)."
        } else {
            ""
        };
        return Ok(failure(&format!("Could not unpack TinyTeX.{hint}")));
    };
    replace_tree(&tree, &root).await?;
    drop(staging);

    report(app, "installing", "Configuring TinyTeX…", Some(0.92));
    // As TinyTeX's own installer does: set up XeTeX's font configuration. Not fatal.
    if let Some(tlmgr) = find_tex_program("tlmgr", &managed_bin_dirs()) {
        let tlmgr = tlmgr.to_string_lossy().into_owned();
        let _ = command(&tlmgr)
            .args(["postaction", "install", "script", "xetex"])
            .env("PATH", tex_environment_path(&tlmgr))
            .output()
            .await;
    }

    if find_tex_program("pdflatex", &managed_bin_dirs()).is_none() {
        return Ok(failure(
            "TinyTeX was unpacked, but its LaTeX programs were not found.",
        ));
    }
    report(app, "complete", "TinyTeX installed.", Some(1.0));
    Ok(InstallResult {
        success: true,
        message: format!("TinyTeX {VERSION} is installed for Glossa and ready to compile."),
        needs_restart: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_supported_platform_has_a_pinned_bundle() {
        for (_, checksum) in BUNDLES {
            assert_eq!(checksum.len(), 64);
            assert!(checksum.chars().all(|c| c.is_ascii_hexdigit()));
        }
        let (name, _) = bundle().expect("the build platform has a TinyTeX bundle");
        assert!(name.starts_with("TinyTeX-1-") && name.contains(VERSION));
        assert!(name.ends_with(if cfg!(windows) { ".exe" } else { ".tar.xz" }));
    }

    #[test]
    fn downloads_stay_on_github() {
        assert!(trusted_download(
            &url::Url::parse("https://github.com/rstudio/tinytex-releases").unwrap()
        ));
        assert!(!trusted_download(
            &url::Url::parse("http://github.com/x").unwrap()
        ));
        assert!(!trusted_download(
            &url::Url::parse("https://yihui.org/tinytex/").unwrap()
        ));
    }

    #[tokio::test]
    async fn swaps_in_the_extracted_tree_on_both_layouts() {
        let root = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(root.path().join("TinyTeX/bin/old")).unwrap();
        for layout in ["TinyTeX", ".TinyTeX"] {
            let staging = tempfile::tempdir_in(root.path()).unwrap();
            std::fs::create_dir_all(staging.path().join(layout).join("bin/x86_64-linux")).unwrap();
            let tree = extracted_tree(staging.path()).unwrap();
            replace_tree(&tree, root.path()).await.unwrap();
            assert!(root.path().join("TinyTeX/bin/x86_64-linux").is_dir());
            assert!(!root.path().join("TinyTeX/bin/old").exists());
            std::fs::create_dir_all(root.path().join("TinyTeX/bin/old")).unwrap();
        }
        let leftovers: Vec<_> = std::fs::read_dir(root.path())
            .unwrap()
            .flatten()
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".previous-")
            })
            .collect();
        assert!(leftovers.is_empty());
    }
}
