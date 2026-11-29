use super::latex::{CompilationResult, CompileOutputEvent, LaTeXCompilationState};
use super::util::{cli_command, command};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, BufReader};

/// The Typst release the app downloads, with the SHA-256 GitHub publishes for each archive.
const VERSION: &str = "0.15.1";
const ARCHIVES: [(&str, &str); 5] = [
    ("aarch64-apple-darwin.tar.xz", "48f62ed034aa3a7978309579ac6ca00045e2ef0da73114e8af27cfd8e74dc05a"),
    ("x86_64-apple-darwin.tar.xz", "7f9fdd9584866245de9a79e0add8f9236fae6f40a8a45e2c4771ccc14db4e0fa"),
    ("x86_64-pc-windows-msvc.zip", "19ce3551153c2fe7ee9fa2f95208310c8f4d3209fedb699e0333faf8913f6736"),
    ("aarch64-pc-windows-msvc.zip", "4ab28e1b71ec3184d38d580ab797f499b6770d952b6b19167be5cea5c2662e14"),
    ("x86_64-unknown-linux-musl.tar.xz", "a6d077d0a95eed5a2eba715b2dae06be954f624ccbf85758a03f389ded33118c"),
];
const ARCHIVE_LIMIT: usize = 64 * 1024 * 1024;
const DOWNLOAD_HOSTS: [&str; 3] = [
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypstStatus {
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    /// Installed by the app rather than found on the system.
    pub managed: bool,
}

fn binary_name() -> &'static str {
    if cfg!(windows) { "typst.exe" } else { "typst" }
}

/// The archive for this platform, or `None` where no official build exists.
fn archive() -> Option<(&'static str, &'static str)> {
    let triple = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "aarch64-apple-darwin",
        ("macos", "x86_64") => "x86_64-apple-darwin",
        ("windows", "x86_64") => "x86_64-pc-windows-msvc",
        ("windows", "aarch64") => "aarch64-pc-windows-msvc",
        ("linux", "x86_64") => "x86_64-unknown-linux-musl",
        _ => return None,
    };
    ARCHIVES.iter().copied().find(|(name, _)| name.starts_with(triple))
}

fn managed_directory(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|_| "TYPST_RUNTIME".to_string())?
        .join("typst")
        .join(VERSION))
}

async fn version_of(program: &Path) -> Option<String> {
    let mut cmd = if program.is_absolute() { command(program) } else { cli_command(program) };
    let output = cmd.arg("--version").output().await.ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    text.split_whitespace().nth(1).map(str::to_string)
}

/// The Typst to run: the app's own copy when installed, else one on the system.
async fn resolve(app: &AppHandle) -> TypstStatus {
    if let Ok(directory) = managed_directory(app) {
        let path = directory.join(binary_name());
        if let Some(version) = version_of(&path).await {
            return TypstStatus {
                available: true,
                path: Some(path.to_string_lossy().into_owned()),
                version: Some(version),
                managed: true,
            };
        }
    }
    match version_of(Path::new("typst")).await {
        Some(version) => TypstStatus {
            available: true,
            path: Some("typst".into()),
            version: Some(version),
            managed: false,
        },
        None => TypstStatus { available: false, path: None, version: None, managed: false },
    }
}

#[tauri::command]
pub async fn typst_detect(app: AppHandle) -> Result<TypstStatus, String> {
    Ok(resolve(&app).await)
}

fn trusted_download(url: &url::Url) -> bool {
    url.scheme() == "https" && url.host_str().is_some_and(|host| DOWNLOAD_HOSTS.contains(&host))
}

fn verify(bytes: &[u8], expected: &str) -> Result<(), String> {
    let digest = Sha256::digest(bytes);
    let actual: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
    if actual == expected { Ok(()) } else { Err("TYPST_CHECKSUM".into()) }
}

/// Finds the `typst` executable inside an extracted release.
fn find_binary(root: &Path) -> Option<PathBuf> {
    walkdir::WalkDir::new(root)
        .max_depth(3)
        .into_iter()
        .filter_map(Result::ok)
        .find(|entry| entry.file_type().is_file() && entry.file_name() == binary_name())
        .map(|entry| entry.into_path())
}

/// Downloads the pinned official Typst release, checks its SHA-256 and installs it in the
/// app's data directory. Nothing outside that directory changes.
#[tauri::command]
pub async fn typst_install(app: AppHandle) -> Result<TypstStatus, String> {
    let (name, checksum) = archive().ok_or("TYPST_UNSUPPORTED_PLATFORM")?;
    let url = url::Url::parse(&format!(
        "https://github.com/typst/typst/releases/download/v{VERSION}/typst-{name}"
    ))
    .map_err(|error| error.to_string())?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .user_agent(concat!("Glossa/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 5 && trusted_download(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("Download left the trusted hosts.")
            }
        }))
        .build()
        .map_err(|_| "TYPST_DOWNLOAD".to_string())?;
    let mut response = client.get(url).send().await.map_err(|_| "TYPST_DOWNLOAD".to_string())?;
    if !response.status().is_success() {
        return Err("TYPST_DOWNLOAD".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "TYPST_DOWNLOAD".to_string())? {
        if bytes.len() + chunk.len() > ARCHIVE_LIMIT {
            return Err("TYPST_DOWNLOAD".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    verify(&bytes, checksum)?;

    let directory = managed_directory(&app)?;
    tokio::fs::create_dir_all(&directory).await.map_err(|error| error.to_string())?;
    let staging = tempfile::tempdir_in(&directory).map_err(|error| error.to_string())?;
    let archive_path = staging.path().join(name);
    tokio::fs::write(&archive_path, &bytes).await.map_err(|error| error.to_string())?;
    // The system `tar` reads both .tar.xz and (on Windows 10+) .zip.
    let status = command("tar")
        .arg("-xf")
        .arg(&archive_path)
        .arg("-C")
        .arg(staging.path())
        .status()
        .await
        .map_err(|_| "TYPST_EXTRACT".to_string())?;
    if !status.success() {
        return Err("TYPST_EXTRACT".into());
    }
    let extracted = find_binary(staging.path()).ok_or("TYPST_EXTRACT")?;
    let target = directory.join(binary_name());
    let _ = tokio::fs::remove_file(&target).await;
    tokio::fs::rename(&extracted, &target).await.map_err(|error| error.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tokio::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o755))
            .await
            .map_err(|error| error.to_string())?;
    }
    let installed = resolve(&app).await;
    if installed.available { Ok(installed) } else { Err("TYPST_EXTRACT".into()) }
}

/// The PDF Typst writes for `main.typ`, beside it.
fn pdf_path(directory: &str, main_file: &str) -> PathBuf {
    let stem = main_file.strip_suffix(".typ").unwrap_or(main_file);
    Path::new(directory).join(format!("{stem}.pdf"))
}

/// Compiles a Typst document to PDF, streaming diagnostics like the LaTeX compiler does.
#[tauri::command]
pub async fn typst_compile(
    app: AppHandle,
    state: State<'_, LaTeXCompilationState>,
    directory: String,
    main_file: String,
) -> Result<CompilationResult, String> {
    let main = Path::new(&main_file);
    if !main_file.ends_with(".typ")
        || main.is_absolute()
        || main.components().any(|part| !matches!(part, std::path::Component::Normal(_)))
    {
        return Err("Expected a project-relative .typ file.".into());
    }
    let program = resolve(&app).await.path.ok_or("TYPST_NOT_FOUND")?;
    {
        let mut current = state.current_process.lock().await;
        if let Some(mut child) = current.take() {
            let _ = child.kill().await;
        }
    }
    let mut cmd = if Path::new(&program).is_absolute() { command(&program) } else { cli_command(&program) };
    let mut child = cmd
        .current_dir(&directory)
        .args(["compile", "--root", ".", "--diagnostic-format", "short"])
        .arg(&main_file)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Failed to start Typst: {error}"))?;
    let streams = [
        child.stdout.take().map(|out| Box::new(out) as Box<dyn tokio::io::AsyncRead + Unpin + Send>),
        child.stderr.take().map(|err| Box::new(err) as Box<dyn tokio::io::AsyncRead + Unpin + Send>),
    ];
    *state.current_process.lock().await = Some(child);
    let handles: Vec<_> = streams
        .into_iter()
        .flatten()
        .map(|stream| {
            let app = app.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stream).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let lower = line.to_lowercase();
                    let event = CompileOutputEvent {
                        is_error: lower.contains("error"),
                        is_warning: lower.contains("warning"),
                        line,
                    };
                    let _ = app.emit("latex-compile-output", &event);
                }
            })
        })
        .collect();
    for handle in handles {
        let _ = handle.await;
    }
    let exit_code = match state.current_process.lock().await.take() {
        Some(mut child) => child.wait().await.map_err(|error| error.to_string())?.code(),
        None => return Err("Process was terminated".into()),
    };
    let pdf = pdf_path(&directory, &main_file);
    let exists = pdf.exists();
    let success = exit_code == Some(0) && exists;
    Ok(CompilationResult {
        success,
        exit_code,
        pdf_path: exists.then(|| pdf.to_string_lossy().into_owned()),
        error: (!success).then(|| format!("Typst failed with exit code {exit_code:?}")),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_supported_platform_has_a_pinned_archive() {
        for (name, checksum) in ARCHIVES {
            assert!(name.ends_with(".zip") || name.ends_with(".tar.xz"));
            assert_eq!(checksum.len(), 64);
        }
        if cfg!(any(windows, target_os = "macos")) || cfg!(all(target_os = "linux", target_arch = "x86_64")) {
            assert!(archive().is_some());
        }
    }

    #[test]
    fn downloads_stay_on_github_and_are_verified() {
        assert!(trusted_download(&url::Url::parse("https://github.com/typst/typst").unwrap()));
        assert!(!trusted_download(&url::Url::parse("http://github.com/x").unwrap()));
        assert!(!trusted_download(&url::Url::parse("https://evil.example/x").unwrap()));
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
        assert!(verify(b"", empty).is_ok());
        assert_eq!(verify(b"x", empty).unwrap_err(), "TYPST_CHECKSUM");
    }

    #[test]
    fn pdf_sits_beside_the_source() {
        assert_eq!(pdf_path("/p", "paper/main.typ"), Path::new("/p").join("paper/main.pdf"));
    }
}
