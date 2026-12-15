use super::tex_env::{find_tex_program, tex_environment_path, tex_search_paths};
#[cfg(any(target_os = "windows", target_os = "macos"))]
use super::util::cli_command;
use super::util::command;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncSeekExt, BufReader};
use tokio::process::Child;
use tokio::sync::Mutex;

const MAX_AUTO_INSTALL_ROUNDS: usize = 8;
const MAX_MIKTEX_RETRIES: usize = 2;
/// Engine passes a full build may add after the first one: two after a bibliography run, plus
/// reruns the log asks for (labels, outlines), as latexmk would.
const MAX_FULL_BUILD_RERUNS: usize = 4;
const FULL_BUILD_ENGINES: [&str; 3] = ["pdflatex", "xelatex", "lualatex"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LaTeXDistribution {
    pub name: String,
    pub id: String,
    pub description: String,
    pub install_command: Option<String>,
    pub download_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallProgress {
    pub stage: String,
    pub message: String,
    pub progress: Option<f32>, // 0.0 to 1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallResult {
    pub success: bool,
    pub message: String,
    pub needs_restart: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompilerInfo {
    pub name: String,
    pub path: Option<String>,
    pub available: bool,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LaTeXCompilersStatus {
    pub pdflatex: CompilerInfo,
    pub xelatex: CompilerInfo,
    pub lualatex: CompilerInfo,
    pub latexmk: CompilerInfo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompilationResult {
    pub success: bool,
    pub exit_code: Option<i32>,
    pub pdf_path: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompileOutputEvent {
    pub line: String,
    pub is_error: bool,
    pub is_warning: bool,
}

pub struct LaTeXCompilationState {
    pub current_process: Arc<Mutex<Option<Child>>>,
}

impl Default for LaTeXCompilationState {
    fn default() -> Self {
        Self {
            current_process: Arc::new(Mutex::new(None)),
        }
    }
}

async fn find_compiler(name: &str) -> CompilerInfo {
    let program = name.to_string();
    let found = tokio::task::spawn_blocking(move || find_tex_program(&program, &tex_search_paths()))
        .await
        .ok()
        .flatten();
    let Some(path) = found else {
        return CompilerInfo {
            name: name.to_string(),
            path: None,
            available: false,
            version: None,
        };
    };
    let path = path.to_string_lossy().into_owned();
    let version = get_compiler_version(name, &path).await;
    CompilerInfo {
        name: name.to_string(),
        path: Some(path),
        available: true,
        version,
    }
}

async fn get_compiler_version(name: &str, path: &str) -> Option<String> {
    let output = command(path).arg("--version").output().await.ok()?;

    if output.status.success() {
        let version_output = String::from_utf8_lossy(&output.stdout);
        // Extract first line which usually contains version info
        let first_line = version_output.lines().next()?;
        // Try to extract just the version number
        if name == "latexmk" {
            // latexmk outputs "Latexmk, John Collins, ..."
            Some(first_line.to_string())
        } else {
            // pdflatex, xelatex, lualatex output "pdfTeX 3.14159265-2.6-1.40.25 (TeX Live 2024)"
            Some(first_line.to_string())
        }
    } else {
        None
    }
}

#[tauri::command]
pub async fn latex_detect_compilers() -> Result<LaTeXCompilersStatus, String> {
    let (pdflatex, xelatex, lualatex, latexmk) = tokio::join!(
        find_compiler("pdflatex"),
        find_compiler("xelatex"),
        find_compiler("lualatex"),
        find_compiler("latexmk"),
    );

    Ok(LaTeXCompilersStatus {
        pdflatex,
        xelatex,
        lualatex,
        latexmk,
    })
}

#[cfg(any(target_os = "windows", target_os = "macos", test))]
fn has_any_compiler(status: &LaTeXCompilersStatus) -> bool {
    status.pdflatex.available
        || status.xelatex.available
        || status.lualatex.available
        || status.latexmk.available
}

#[cfg(any(target_os = "windows", target_os = "macos"))]
async fn is_compiler_detectable_after_install() -> bool {
    match latex_detect_compilers().await {
        Ok(status) => has_any_compiler(&status),
        Err(_) => false,
    }
}

/// Search path for TeX inputs: project root, the main file's folder, every imported kit, then
/// any user setting; the trailing separator keeps the distribution's defaults.
fn tex_inputs(directory: &str, main_file: &str) -> String {
    let separator = if cfg!(windows) { ';' } else { ':' };
    let slashes = |path: &std::path::Path| path.to_string_lossy().replace('\\', "/");
    let root = std::path::Path::new(directory);
    let mut entries = vec![".".to_string()];
    if let Some(parent) = root.join(main_file).parent() {
        entries.push(slashes(parent));
    }
    entries.push(format!("{}//", slashes(&root.join("templates"))));
    if let Some(existing) = std::env::var_os("TEXINPUTS").filter(|value| !value.is_empty()) {
        entries.push(
            existing
                .to_string_lossy()
                .trim_end_matches(separator)
                .to_string(),
        );
    }
    let mut inputs = entries.join(&separator.to_string());
    inputs.push(separator);
    inputs
}

/// Resolves the compiler executable path so MiKTeX / sibling `tlmgr` detection works even when
/// the frontend passes a bare program name such as `"pdflatex"`.
fn resolve_compiler_path(compiler: &str, custom_path: Option<&str>) -> String {
    if let Some(path) = custom_path.filter(|value| !value.trim().is_empty()) {
        return path.to_string();
    }
    find_tex_program(compiler, &tex_search_paths())
        .map(|path| path.to_string_lossy().into_owned())
        .unwrap_or_else(|| compiler.to_string())
}

/// Returns true when the resolved compiler belongs to a MiKTeX installation.
fn is_miktex_compiler(compiler_path: &Path) -> bool {
    if compiler_path
        .to_string_lossy()
        .to_ascii_lowercase()
        .contains("miktex")
    {
        return true;
    }
    let Some(bin_dir) = compiler_path.parent().filter(|dir| !dir.as_os_str().is_empty()) else {
        return false;
    };
    ["initexmf.exe", "initexmf", "mpm.exe", "mpm"]
        .iter()
        .any(|marker| bin_dir.join(marker).is_file())
}

/// Finds `tlmgr` in the exact same `bin` directory as the compiler being invoked, so auto-install
/// always installs packages into the distribution that is actually compiling the document.
fn find_sibling_tlmgr(compiler_path: &Path) -> Option<PathBuf> {
    let bin_dir = compiler_path
        .parent()
        .filter(|dir| !dir.as_os_str().is_empty())?;
    find_tex_program("tlmgr", &[bin_dir.to_path_buf()])
}

/// Builds compiler CLI arguments, enabling MiKTeX's non-interactive on-the-fly package installer
/// when compiling with MiKTeX so missing packages install silently without blocking on a dialog.
fn build_compile_args(
    compiler: &str,
    user_args: &[String],
    main_file: &str,
    is_miktex: bool,
) -> Vec<String> {
    let mut cmd_args = Vec::new();

    // latexmk requires -pdf (or -xelatex / -lualatex) to output PDF instead of DVI/PS
    if compiler == "latexmk" {
        let has_pdf_engine = user_args
            .iter()
            .any(|a| a.starts_with("-pdf") || a == "-xelatex" || a == "-lualatex");
        if !has_pdf_engine {
            cmd_args.push("-pdf".to_string());
        }
    }

    cmd_args.push("-interaction=nonstopmode".to_string());
    cmd_args.push("-file-line-error".to_string());
    cmd_args.push("-synctex=1".to_string());

    if is_miktex {
        let user_controls_installer = user_args.iter().any(|a| {
            matches!(
                a.as_str(),
                "--enable-installer"
                    | "-enable-installer"
                    | "--disable-installer"
                    | "-disable-installer"
            )
        });
        if !user_controls_installer {
            if compiler == "latexmk" {
                let has_engine_override = user_args.iter().any(|a| {
                    a.starts_with("-pdflatex=")
                        || a.starts_with("-xelatex=")
                        || a.starts_with("-lualatex=")
                });
                if !has_engine_override {
                    if user_args.iter().any(|a| a == "-xelatex") {
                        cmd_args.push("-xelatex=xelatex --enable-installer %O %S".to_string());
                    } else if user_args.iter().any(|a| a == "-lualatex") {
                        cmd_args.push("-lualatex=lualatex --enable-installer %O %S".to_string());
                    } else {
                        cmd_args.push("-pdflatex=pdflatex --enable-installer %O %S".to_string());
                    }
                }
            } else {
                cmd_args.push("--enable-installer".to_string());
            }
        }
    }

    // Add user-provided arguments
    cmd_args.extend(user_args.iter().cloned());

    // Add the main file
    cmd_args.push(main_file.to_string());

    cmd_args
}

fn is_installable_tex_file(name: &str) -> bool {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || trimmed.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return false;
    }
    let Some((_, ext)) = trimmed.rsplit_once('.') else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "sty"
            | "cls"
            | "def"
            | "clo"
            | "cfg"
            | "fd"
            | "ldf"
            | "bbx"
            | "cbx"
            | "lbx"
            | "bst"
            | "tfm"
            | "mf"
            | "enc"
            | "map"
            | "tex"
            | "pfb"
            | "otf"
            | "ttf"
            | "ist"
    )
}

fn extract_quoted_after(text: &str, marker: &str) -> Option<String> {
    let rest = text.split_once(marker)?.1;
    let rest = rest.strip_prefix('`').or_else(|| rest.strip_prefix('\''))?;
    let end = rest.find('\'')?;
    Some(rest[..end].trim().to_string())
}

/// Extracts missing TeX/LaTeX filenames reported in compiler output or `.log` content.
fn extract_missing_tex_files(output: &str) -> Vec<String> {
    let raw_lines: Vec<&str> = output.lines().collect();
    let mut logical_lines: Vec<String> = Vec::with_capacity(raw_lines.len());
    let mut idx = 0;
    while idx < raw_lines.len() {
        let mut line = raw_lines[idx].to_string();
        // TeX wraps log lines at 79 columns; join the continuation when a file-not-found line
        // was split mid-filename before its closing quote.
        if (line.contains("LaTeX Error: File ") || line.contains("I can't find file "))
            && !line.contains(" not found.")
            && !line.contains("'.")
            && idx + 1 < raw_lines.len()
        {
            line.push_str(raw_lines[idx + 1]);
            idx += 1;
        }
        logical_lines.push(line);
        idx += 1;
    }

    let mut seen = HashSet::new();
    let mut missing = Vec::new();
    let mut push_candidate = |candidate: String| {
        if is_installable_tex_file(&candidate) {
            let key = candidate.to_ascii_lowercase();
            if seen.insert(key) {
                missing.push(candidate);
            }
        }
    };

    for line in &logical_lines {
        if let Some(file) = extract_quoted_after(line, "LaTeX Error: File ") {
            push_candidate(file);
        }
        if let Some(file) = extract_quoted_after(line, "I can't find file ") {
            push_candidate(file);
        }
        if let Some(style) = extract_quoted_after(line, "Package biblatex Error: Style ") {
            if !style.contains('.') {
                push_candidate(format!("{style}.bbx"));
                push_candidate(format!("{style}.cbx"));
            } else {
                push_candidate(style);
            }
        }
        if line.contains("Metric (TFM) file not found") {
            if let Some((_, after_eq)) = line.split_once('=') {
                let tfm = after_eq.trim().split_whitespace().next().unwrap_or("");
                if !tfm.is_empty() {
                    let tfm_file = if tfm.ends_with(".tfm") {
                        tfm.to_string()
                    } else {
                        format!("{tfm}.tfm")
                    };
                    push_candidate(tfm_file);
                }
            }
        }
        if let Some((_, rest)) = line.split_once("kpathsea: Running mktexmf ") {
            let name = rest.trim().split_whitespace().next().unwrap_or("");
            if !name.is_empty() {
                let mf_file = if name.ends_with(".mf") {
                    name.to_string()
                } else {
                    format!("{name}.mf")
                };
                push_candidate(mf_file);
            }
        }
        if let Some((_, rest)) = line.split_once("kpathsea: Running mktextfm ") {
            let name = rest.trim().split_whitespace().next().unwrap_or("");
            if !name.is_empty() {
                let tfm_file = if name.ends_with(".tfm") {
                    name.to_string()
                } else {
                    format!("{name}.tfm")
                };
                push_candidate(tfm_file);
            }
        }
    }

    missing
}

/// Parses `tlmgr search --global --file` output and returns the best matching TeX Live package
/// containing `missing_file`.
fn parse_tlmgr_search_package(output: &str, missing_file: &str) -> Option<String> {
    let suffix = format!("/{}", missing_file.to_ascii_lowercase());
    let stem = missing_file
        .rsplit_once('.')
        .map(|(base, _)| base.to_ascii_lowercase())
        .unwrap_or_else(|| missing_file.to_ascii_lowercase());

    let mut current_pkg: Option<String> = None;
    let mut matches: Vec<String> = Vec::new();

    for line in output.lines() {
        let trimmed_end = line.trim_end();
        if trimmed_end.is_empty() {
            continue;
        }
        if !line.starts_with(' ') && !line.starts_with('\t') {
            if let Some(pkg) = trimmed_end.strip_suffix(':') {
                let valid = !pkg.is_empty()
                    && !matches!(pkg, "tlmgr" | "tlmgr.pl")
                    && pkg
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
                current_pkg = valid.then(|| pkg.to_string());
            } else {
                current_pkg = None;
            }
        } else if let Some(ref pkg) = current_pkg {
            let file_path = trimmed_end.trim().to_ascii_lowercase();
            if file_path.ends_with(&suffix) && !matches.contains(pkg) {
                matches.push(pkg.clone());
            }
        }
    }

    matches
        .iter()
        .find(|pkg| pkg.to_ascii_lowercase() == stem)
        .cloned()
        .or_else(|| matches.into_iter().next())
}

/// Extracts package names that MiKTeX installed on-the-fly from compiler output or MiKTeX's
/// `<compiler>.log` (lines such as `INFO  pdflatex - installing package enumitem triggered by ...`).
fn extract_miktex_installed_packages(log_chunk: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut packages = Vec::new();
    for line in log_chunk.lines() {
        let Some((_, rest)) = line.split_once("installing package ") else {
            continue;
        };
        let pkg = rest.trim().split_whitespace().next().unwrap_or("");
        if !pkg.is_empty()
            && pkg
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
            && seen.insert(pkg.to_ascii_lowercase())
        {
            packages.push(pkg.to_string());
        }
    }
    packages
}

#[cfg(target_os = "windows")]
fn miktex_compiler_log_path(compiler: &str) -> Option<PathBuf> {
    let local_app_data = std::env::var_os("LOCALAPPDATA").filter(|v| !v.is_empty())?;
    Some(
        PathBuf::from(local_app_data)
            .join("MiKTeX")
            .join("miktex")
            .join("log")
            .join(format!("{compiler}.log")),
    )
}

#[cfg(not(target_os = "windows"))]
fn miktex_compiler_log_path(_compiler: &str) -> Option<PathBuf> {
    None
}

async fn read_file_from_offset(path: &Path, offset: u64) -> Option<String> {
    let mut file = tokio::fs::File::open(path).await.ok()?;
    let len = file.metadata().await.ok()?.len();
    let start = if len >= offset { offset } else { 0 };
    file.seek(std::io::SeekFrom::Start(start)).await.ok()?;
    let mut buf = Vec::new();
    file.read_to_end(&mut buf).await.ok()?;
    Some(String::from_utf8_lossy(&buf).into_owned())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum BibliographyTool {
    Bibtex,
    Biber,
}

impl BibliographyTool {
    fn program(self) -> &'static str {
        match self {
            Self::Bibtex => "bibtex",
            Self::Biber => "biber",
        }
    }
}

/// Which bibliography program a finished pass asks for. Classic BibTeX (and biblatex with
/// `backend=bibtex`) leaves `\bibdata` in the `.aux`; biblatex with Biber writes a `.bcf`.
/// `fresh_bcf` must only be true for a `.bcf` written by this pass, so a stale one left by an
/// earlier biblatex build does not start Biber.
fn bibliography_tool(aux: Option<&str>, fresh_bcf: bool) -> Option<BibliographyTool> {
    if aux.is_some_and(|aux| aux.contains("\\bibdata{")) {
        Some(BibliographyTool::Bibtex)
    } else if fresh_bcf {
        Some(BibliographyTool::Biber)
    } else {
        None
    }
}

/// True when a LaTeX log says another pass would change the output.
fn log_requests_rerun(log: &str) -> bool {
    [
        "Rerun to get",
        "Label(s) may have changed",
        "Please (re)run Biber",
        "Please rerun LaTeX",
    ]
    .iter()
    .any(|marker| log.contains(marker))
}

/// After a successful first pass, runs BibTeX or Biber when the document has a bibliography and
/// reruns the engine until citations and cross-references settle. Returns the exit code of the
/// last engine pass.
#[allow(clippy::too_many_arguments)]
async fn finish_full_build(
    app: &AppHandle,
    state: &LaTeXCompilationState,
    directory: &str,
    compiler: &str,
    compiler_path: &str,
    cmd_args: &[String],
    inputs: &str,
    output_stem: &str,
    is_miktex: bool,
    first_pass_started: std::time::SystemTime,
) -> Result<Option<i32>, String> {
    // Not `with_extension`: a main file such as `paper.v2.tex` has dots in its stem.
    let output = |extension: &str| Path::new(directory).join(format!("{output_stem}.{extension}"));
    let aux = tokio::fs::read_to_string(output("aux")).await.ok();
    // Allow for file systems that store modification times in whole seconds.
    let since = first_pass_started - std::time::Duration::from_secs(2);
    let fresh_bcf = tokio::fs::metadata(output("bcf"))
        .await
        .and_then(|metadata| metadata.modified())
        .is_ok_and(|modified| modified >= since);
    let tool = bibliography_tool(aux.as_deref(), fresh_bcf);

    if let Some(tool) = tool {
        let name = tool.program();
        let program = Path::new(compiler_path)
            .parent()
            .filter(|dir| !dir.as_os_str().is_empty())
            .and_then(|dir| find_tex_program(name, &[dir.to_path_buf()]))
            .map(|path| path.to_string_lossy().into_owned())
            .unwrap_or_else(|| resolve_compiler_path(name, None));
        let mut args = Vec::new();
        if is_miktex && tool == BibliographyTool::Bibtex {
            args.push("--enable-installer".to_string());
        }
        args.push(output_stem.to_string());
        emit_compile_line(
            app,
            format!("[Glossa] Running {name} for the bibliography..."),
            false,
            false,
        );
        match run_compile_pass(app, state, directory, &program, &args, inputs).await {
            Ok((Some(0), _)) => {}
            Ok(_) => emit_compile_line(
                app,
                format!("[Glossa] {name} reported problems; see the output above."),
                false,
                true,
            ),
            Err(err) if err == "Process was terminated" => return Err(err),
            Err(err) => emit_compile_line(
                app,
                format!("[Glossa] Could not run {name}: {err}"),
                false,
                true,
            ),
        }
    }

    let log_path = output("log");
    let mut required: usize = if tool.is_some() { 2 } else { 0 };
    let mut exit_code = Some(0);
    for rerun in 1..=MAX_FULL_BUILD_RERUNS {
        if required == 0 {
            let log = tokio::fs::read_to_string(&log_path)
                .await
                .unwrap_or_default();
            if !log_requests_rerun(&log) {
                return Ok(exit_code);
            }
        }
        required = required.saturating_sub(1);
        emit_compile_line(
            app,
            format!(
                "[Glossa] Rerunning {compiler} to resolve citations and references ({rerun})..."
            ),
            false,
            false,
        );
        let (code, _) =
            run_compile_pass(app, state, directory, compiler_path, cmd_args, inputs).await?;
        exit_code = code;
        if code != Some(0) {
            return Ok(code);
        }
    }
    Ok(exit_code)
}

fn emit_compile_line(app: &AppHandle, line: impl Into<String>, is_error: bool, is_warning: bool) {
    let _ = app.emit(
        "latex-compile-output",
        &CompileOutputEvent {
            line: line.into(),
            is_error,
            is_warning,
        },
    );
}

async fn run_compile_pass(
    app: &AppHandle,
    state: &LaTeXCompilationState,
    directory: &str,
    compiler_path: &str,
    cmd_args: &[String],
    inputs: &str,
) -> Result<(Option<i32>, String), String> {
    let mut cmd = command(compiler_path);
    cmd.current_dir(directory)
        .args(cmd_args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    // latexmk and friends start other TeX programs by name; give them the full TeX search path.
    cmd.env("PATH", tex_environment_path(compiler_path));

    // TeX only searches the working directory (the project root) for local files; a venue kit's
    // `.sty`/`.bst` sits beside its `.tex` or under `templates/`, so search those too.
    cmd.env("TEXINPUTS", inputs)
        .env("BSTINPUTS", inputs)
        .env("BIBINPUTS", inputs);

    let child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start compiler: {}", e))?;

    {
        let mut process_guard = state.current_process.lock().await;
        *process_guard = Some(child);
    }

    let stdout;
    let stderr;
    {
        let mut process_guard = state.current_process.lock().await;
        if let Some(ref mut child) = *process_guard {
            stdout = child.stdout.take();
            stderr = child.stderr.take();
        } else {
            return Err("Process was terminated".to_string());
        }
    }

    let app_clone = app.clone();
    let stdout_handle = if let Some(stdout) = stdout {
        let app = app_clone.clone();
        Some(tokio::spawn(async move {
            let mut captured = Vec::new();
            let reader = BufReader::new(stdout);
            let mut lines = reader.lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let is_error = line.contains("!")
                    || line.contains("Error")
                    || line.contains("error")
                    || line.starts_with("l.");
                let is_warning = line.contains("Warning")
                    || line.contains("warning")
                    || line.contains("Overfull")
                    || line.contains("Underfull");

                captured.push(line.clone());
                emit_compile_line(&app, line, is_error, is_warning);
            }
            captured
        }))
    } else {
        None
    };

    let stderr_handle = if let Some(stderr) = stderr {
        let app = app_clone;
        Some(tokio::spawn(async move {
            let mut captured = Vec::new();
            let reader = BufReader::new(stderr);
            let mut lines = reader.lines();
            while let Ok(Some(line)) = lines.next_line().await {
                captured.push(line.clone());
                emit_compile_line(&app, line, true, false);
            }
            captured
        }))
    } else {
        None
    };

    let mut captured_lines = Vec::new();
    if let Some(handle) = stdout_handle {
        if let Ok(lines) = handle.await {
            captured_lines.extend(lines);
        }
    }
    if let Some(handle) = stderr_handle {
        if let Ok(lines) = handle.await {
            captured_lines.extend(lines);
        }
    }

    let exit_code;
    {
        let mut process_guard = state.current_process.lock().await;
        if let Some(mut child) = process_guard.take() {
            match child.wait().await {
                Ok(status) => {
                    exit_code = status.code();
                }
                Err(e) => {
                    return Err(format!("Failed to wait for compiler: {}", e));
                }
            }
        } else {
            return Err("Process was terminated".to_string());
        }
    }

    Ok((exit_code, captured_lines.join("\n")))
}

async fn run_tlmgr_cancellable(
    state: &LaTeXCompilationState,
    tlmgr_bin: &str,
    args: &[&str],
) -> Result<(Option<i32>, String), String> {
    let mut cmd = command(tlmgr_bin);
    cmd.args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("PATH", tex_environment_path(tlmgr_bin));

    let child = cmd
        .spawn()
        .map_err(|e| format!("Failed to run tlmgr: {}", e))?;

    {
        let mut process_guard = state.current_process.lock().await;
        *process_guard = Some(child);
    }

    let stdout;
    let stderr;
    {
        let mut process_guard = state.current_process.lock().await;
        if let Some(ref mut child) = *process_guard {
            stdout = child.stdout.take();
            stderr = child.stderr.take();
        } else {
            return Err("Process was terminated".to_string());
        }
    }

    let stdout_handle = stdout.map(|out| {
        tokio::spawn(async move {
            let mut collected = String::new();
            let mut lines = BufReader::new(out).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                collected.push_str(&line);
                collected.push('\n');
            }
            collected
        })
    });
    let stderr_handle = stderr.map(|err| {
        tokio::spawn(async move {
            let mut collected = String::new();
            let mut lines = BufReader::new(err).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                collected.push_str(&line);
                collected.push('\n');
            }
            collected
        })
    });

    let mut combined = String::new();
    if let Some(handle) = stdout_handle {
        if let Ok(text) = handle.await {
            combined.push_str(&text);
        }
    }
    if let Some(handle) = stderr_handle {
        if let Ok(text) = handle.await {
            combined.push_str(&text);
        }
    }

    let exit_code;
    {
        let mut process_guard = state.current_process.lock().await;
        if let Some(mut child) = process_guard.take() {
            match child.wait().await {
                Ok(status) => exit_code = status.code(),
                Err(e) => return Err(format!("Failed to wait for tlmgr: {}", e)),
            }
        } else {
            return Err("Process was terminated".to_string());
        }
    }

    Ok((exit_code, combined))
}

async fn install_package_with_tlmgr_cancellable(
    state: &LaTeXCompilationState,
    tlmgr_bin: &str,
    package: &str,
) -> Result<(), String> {
    let args = ["install", package];
    let (mut code, mut output) = run_tlmgr_cancellable(state, tlmgr_bin, &args).await?;
    if code != Some(0) && output.to_lowercase().contains("tlmgr itself needs to be updated") {
        let (update_code, update_output) =
            run_tlmgr_cancellable(state, tlmgr_bin, &["update", "--self"]).await?;
        if update_code != Some(0) {
            return Err(format!("tlmgr update --self failed: {}", update_output.trim()));
        }
        (code, output) = run_tlmgr_cancellable(state, tlmgr_bin, &args).await?;
    }
    if code != Some(0) {
        return Err(format!("tlmgr install {package} failed: {}", output.trim()));
    }
    Ok(())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn latex_compile(
    app: AppHandle,
    state: State<'_, LaTeXCompilationState>,
    directory: String,
    compiler: String,
    main_file: String,
    args: Vec<String>,
    custom_path: Option<String>,
    full_build: Option<bool>,
) -> Result<CompilationResult, String> {
    // Automatic compilation asks for a complete document: bibliography and reruns after the
    // first engine pass. latexmk does this itself; an explicitly chosen engine runs once.
    let full_build = full_build.unwrap_or(false) && FULL_BUILD_ENGINES.contains(&compiler.as_str());
    // Stop any existing compilation
    {
        let mut process_guard = state.current_process.lock().await;
        if let Some(mut child) = process_guard.take() {
            let _ = child.kill().await;
        }
    }

    // Resolve the compiler executable so we can detect MiKTeX and locate a sibling tlmgr.
    let compiler_for_resolve = compiler.clone();
    let custom_for_resolve = custom_path.clone();
    let (compiler_path, is_miktex, sibling_tlmgr) = tokio::task::spawn_blocking(move || {
        let resolved = resolve_compiler_path(&compiler_for_resolve, custom_for_resolve.as_deref());
        let resolved_path = Path::new(&resolved);
        let miktex = is_miktex_compiler(resolved_path);
        let tlmgr = if miktex {
            None
        } else {
            find_sibling_tlmgr(resolved_path).map(|path| path.to_string_lossy().into_owned())
        };
        (resolved, miktex, tlmgr)
    })
    .await
    .map_err(|e| format!("Failed to resolve compiler: {}", e))?;

    let cmd_args = build_compile_args(&compiler, &args, &main_file, is_miktex);
    let inputs = tex_inputs(&directory, &main_file);

    let pdf_name = main_file.strip_suffix(".tex").unwrap_or(&main_file);
    let pdf_path = format!("{}/{}.pdf", directory, pdf_name);
    let log_path = Path::new(&directory).join(format!("{pdf_name}.log"));

    let mut attempted_files: HashSet<String> = HashSet::new();
    let mut attempted_packages: HashSet<String> = HashSet::new();
    let mut last_exit_code: Option<i32> = None;
    let miktex_log = if is_miktex {
        miktex_compiler_log_path(&compiler)
    } else {
        None
    };

    for round in 0..=MAX_AUTO_INSTALL_ROUNDS {
        let miktex_log_offset = match miktex_log {
            Some(ref path) => tokio::fs::metadata(path).await.map(|m| m.len()).unwrap_or(0),
            None => 0,
        };

        let pass_started = std::time::SystemTime::now();
        let (exit_code, output) =
            run_compile_pass(&app, &state, &directory, &compiler_path, &cmd_args, &inputs).await?;
        last_exit_code = exit_code;

        let pdf_exists = tokio::fs::try_exists(&pdf_path).await.unwrap_or(false);
        if exit_code == Some(0) && pdf_exists {
            let exit_code = if full_build {
                finish_full_build(
                    &app,
                    &state,
                    &directory,
                    &compiler,
                    &compiler_path,
                    &cmd_args,
                    &inputs,
                    pdf_name,
                    is_miktex,
                    pass_started,
                )
                .await?
            } else {
                exit_code
            };
            let success = exit_code == Some(0);
            return Ok(CompilationResult {
                success,
                exit_code,
                pdf_path: Some(pdf_path),
                error: (!success)
                    .then(|| format!("Compilation failed with exit code {:?}", exit_code)),
            });
        }

        // When MiKTeX installs packages/fontmaps on-the-fly during a pass, that first pass can
        // still exit non-zero even though all missing packages are now installed; retry cleanly.
        if is_miktex {
            if round >= MAX_MIKTEX_RETRIES {
                break;
            }
            let mut installed = extract_miktex_installed_packages(&output);
            if installed.is_empty() {
                if let Some(ref path) = miktex_log {
                    if let Some(appended) = read_file_from_offset(path, miktex_log_offset).await {
                        installed = extract_miktex_installed_packages(&appended);
                    }
                }
            }
            if installed.is_empty() {
                break;
            }
            emit_compile_line(
                &app,
                format!(
                    "[Glossa] MiKTeX installed missing packages ({}). Retrying compilation...",
                    installed.join(", ")
                ),
                false,
                false,
            );
            continue;
        }

        // Only auto-install via tlmgr for non-MiKTeX distributions with a sibling tlmgr.
        let Some(ref tlmgr_bin) = sibling_tlmgr else {
            break;
        };
        if round == MAX_AUTO_INSTALL_ROUNDS {
            break;
        }

        let mut missing_files = extract_missing_tex_files(&output);
        if missing_files.is_empty() {
            if let Ok(log_content) = tokio::fs::read_to_string(&log_path).await {
                missing_files = extract_missing_tex_files(&log_content);
            }
        }

        let new_missing: Vec<String> = missing_files
            .into_iter()
            .filter(|file| attempted_files.insert(file.to_ascii_lowercase()))
            .collect();
        if new_missing.is_empty() {
            break;
        }

        let mut installed_any = false;
        for missing_file in new_missing {
            emit_compile_line(
                &app,
                format!(
                    "[Glossa] Missing TeX file detected: {missing_file} — searching package via tlmgr..."
                ),
                false,
                false,
            );
            let pattern = format!("/{}$", missing_file.replace('.', "\\."));
            let (search_code, search_output) = match run_tlmgr_cancellable(
                &state,
                tlmgr_bin,
                &["search", "--global", "--file", &pattern],
            )
            .await
            {
                Ok(res) => res,
                Err(err) if err == "Process was terminated" => return Err(err),
                Err(err) => {
                    emit_compile_line(
                        &app,
                        format!("[Glossa] Could not search package for {missing_file}: {err}"),
                        false,
                        true,
                    );
                    break;
                }
            };
            if search_code != Some(0) {
                emit_compile_line(
                    &app,
                    format!("[Glossa] tlmgr search failed for {missing_file}."),
                    false,
                    true,
                );
                break;
            }
            let Some(package) = parse_tlmgr_search_package(&search_output, &missing_file) else {
                emit_compile_line(
                    &app,
                    format!("[Glossa] No TeX Live package found for {missing_file}."),
                    false,
                    true,
                );
                continue;
            };
            if !attempted_packages.insert(package.to_ascii_lowercase()) {
                continue;
            }
            emit_compile_line(
                &app,
                format!("[Glossa] Installing missing TeX package: {package}..."),
                false,
                false,
            );
            match install_package_with_tlmgr_cancellable(&state, tlmgr_bin, &package).await {
                Ok(()) => {
                    installed_any = true;
                    emit_compile_line(
                        &app,
                        format!("[Glossa] Installed {package}."),
                        false,
                        false,
                    );
                }
                Err(err) if err == "Process was terminated" => return Err(err),
                Err(err) => {
                    emit_compile_line(
                        &app,
                        format!("[Glossa] Auto-install of {package} failed: {err}"),
                        true,
                        false,
                    );
                    break;
                }
            }
        }

        if installed_any {
            emit_compile_line(&app, "[Glossa] Retrying compilation...", false, false);
        } else {
            break;
        }
    }

    let pdf_exists = tokio::fs::try_exists(&pdf_path).await.unwrap_or(false);
    Ok(CompilationResult {
        success: false,
        exit_code: last_exit_code,
        pdf_path: if pdf_exists { Some(pdf_path) } else { None },
        error: if !pdf_exists {
            Some("PDF was not generated".to_string())
        } else {
            Some(format!("Compilation failed with exit code {:?}", last_exit_code))
        },
    })
}

#[tauri::command]
pub async fn latex_stop_compilation(state: State<'_, LaTeXCompilationState>) -> Result<(), String> {
    let mut process_guard = state.current_process.lock().await;
    if let Some(mut child) = process_guard.take() {
        child
            .kill()
            .await
            .map_err(|e| format!("Failed to stop compilation: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub async fn latex_clean_aux_files(directory: String, main_file: String) -> Result<(), String> {
    let base_name = main_file.strip_suffix(".tex").unwrap_or(&main_file);

    let aux_extensions = [
        ".aux",
        ".log",
        ".out",
        ".toc",
        ".lof",
        ".lot",
        ".fls",
        ".fdb_latexmk",
        ".bbl",
        ".blg",
        ".nav",
        ".snm",
        ".vrb",
    ];

    for ext in &aux_extensions {
        let file_path = format!("{}/{}{}", directory, base_name, ext);
        if std::path::Path::new(&file_path).exists() {
            let _ = std::fs::remove_file(&file_path);
        }
    }

    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SynctexResult {
    pub file: String,
    pub line: u32,
    pub column: u32,
}

#[tauri::command]
pub async fn latex_synctex_edit(
    pdf_path: String,
    page: u32,
    x: f64,
    y: f64,
) -> Result<SynctexResult, String> {
    // Find the synctex binary using the same logic as compiler detection
    let synctex_info = find_compiler("synctex").await;
    let synctex_bin = if synctex_info.available {
        synctex_info.path.unwrap_or_else(|| "synctex".to_string())
    } else {
        return Err("SYNCTEX_NOT_INSTALLED: SyncTeX binary was not found. Install a TeX distribution (TeX Live, MiKTeX, or TinyTeX) to enable PDF-to-source navigation.".to_string());
    };

    let input_spec = format!("{}:{}:{}:{}", page, x, y, pdf_path);
    let mut cmd = command(&synctex_bin);
    cmd.arg("edit").arg("-o").arg(&input_spec);

    cmd.env("PATH", tex_environment_path(&synctex_bin));

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to run synctex: {} (bin={})", e, synctex_bin))?;

    let decode_bytes = |bytes: &[u8]| -> String {
        // Try UTF-8 first
        if let Ok(s) = String::from_utf8(bytes.to_vec()) {
            s
        } else {
            // On Windows with CJK locale, command output is often GBK-encoded
            #[cfg(target_os = "windows")]
            {
                let (decoded, _, _) = encoding_rs::GBK.decode(bytes);
                decoded.into_owned()
            }
            #[cfg(not(target_os = "windows"))]
            {
                String::from_utf8_lossy(bytes).into_owned()
            }
        }
    };

    if !output.status.success() {
        let stderr = decode_bytes(&output.stderr);
        return Err(format!("synctex edit failed: {}", stderr));
    }

    let stdout = decode_bytes(&output.stdout);

    // Parse the output to extract Input, Line, Column
    let mut file = String::new();
    let mut line: u32 = 0;
    let mut column: u32 = 0;

    for output_line in stdout.lines() {
        if let Some(val) = output_line.strip_prefix("Input:") {
            file = val.trim().to_string();
        } else if let Some(val) = output_line.strip_prefix("Line:") {
            line = val.trim().parse().unwrap_or(0);
        } else if let Some(val) = output_line.strip_prefix("Column:") {
            column = val.trim().parse().unwrap_or(0);
        }
    }

    if file.is_empty() || line == 0 {
        return Err("Could not find source location for this position".to_string());
    }

    Ok(SynctexResult { file, line, column })
}

/// Quick-install synctex via tlmgr (when a TeX distribution already exists).
/// Returns Ok(true) if tlmgr was found and install succeeded,
/// Ok(false) if tlmgr is not available (no TeX distribution).
#[tauri::command]
pub async fn latex_install_synctex() -> Result<bool, String> {
    if find_compiler("synctex").await.available {
        return Ok(true);
    }
    let tlmgr_info = find_compiler("tlmgr").await;
    if !tlmgr_info.available {
        // No tlmgr → no TeX distribution, caller should fall back to full install
        return Ok(false);
    }

    let tlmgr_bin = tlmgr_info.path.unwrap_or_else(|| "tlmgr".to_string());
    install_synctex_with_tlmgr(&tlmgr_bin).await?;
    if !find_compiler("synctex").await.available {
        return Err("SyncTeX installation finished, but the binary could not be found. Check your TeX distribution's bin directory.".to_string());
    }
    Ok(true)
}

async fn run_tlmgr(tlmgr_bin: &str, args: &[&str]) -> Result<std::process::Output, String> {
    let mut cmd = command(tlmgr_bin);
    cmd.args(args);

    // Use helper executables from the same distribution, including user-local TinyTeX.
    cmd.env("PATH", tex_environment_path(tlmgr_bin));

    cmd.output()
        .await
        .map_err(|e| format!("Failed to run tlmgr: {}", e))
}

fn tlmgr_output(output: &std::process::Output) -> String {
    format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    )
    .trim()
    .to_string()
}

async fn install_synctex_with_tlmgr(tlmgr_bin: &str) -> Result<(), String> {
    let args = ["install", "--reinstall", "synctex"];
    let mut output = run_tlmgr(tlmgr_bin, &args).await?;
    if !output.status.success()
        && tlmgr_output(&output)
            .to_lowercase()
            .contains("tlmgr itself needs to be updated")
    {
        let update = run_tlmgr(tlmgr_bin, &["update", "--self"]).await?;
        if !update.status.success() {
            return Err(format!("tlmgr update --self failed: {}", tlmgr_output(&update)));
        }
        // Retry once after updating the manager, without updating unrelated packages.
        output = run_tlmgr(tlmgr_bin, &args).await?;
    }
    if !output.status.success() {
        return Err(format!("tlmgr install synctex failed: {}", tlmgr_output(&output)));
    }
    Ok(())
}

/// Get recommended LaTeX distributions for the current platform
#[tauri::command]
pub async fn latex_get_distributions() -> Result<Vec<LaTeXDistribution>, String> {
    let mut distributions = Vec::new();

    #[cfg(target_os = "windows")]
    {
        distributions.push(LaTeXDistribution {
            name: "TinyTeX".to_string(),
            id: "tinytex".to_string(),
            description: "Recommended. Installed by Glossa into its own folder (~70 MB download); your PATH is not changed. Add packages later with tlmgr.".to_string(),
            install_command: Some("tinytex-install".to_string()), // Special marker for our installer
            download_url: Some("https://yihui.org/tinytex/".to_string()),
        });
        distributions.push(LaTeXDistribution {
            name: "MiKTeX".to_string(),
            id: "miktex".to_string(),
            description: "Popular Windows distribution with on-demand package installation."
                .to_string(),
            install_command: Some("winget install MiKTeX.MiKTeX".to_string()),
            download_url: Some("https://miktex.org/download".to_string()),
        });
        distributions.push(LaTeXDistribution {
            name: "TeX Live".to_string(),
            id: "texlive".to_string(),
            description: "Full-featured distribution, larger download size (~4GB).".to_string(),
            install_command: None,
            download_url: Some("https://tug.org/texlive/acquire-netinstall.html".to_string()),
        });
    }

    #[cfg(target_os = "macos")]
    {
        distributions.push(LaTeXDistribution {
            name: "TinyTeX".to_string(),
            id: "tinytex".to_string(),
            description: "Recommended. Installed by Glossa into its own folder (~70 MB download); your PATH is not changed. Add packages later with tlmgr.".to_string(),
            install_command: Some("tinytex-install".to_string()), // Special marker for our installer
            download_url: Some("https://yihui.org/tinytex/".to_string()),
        });
        distributions.push(LaTeXDistribution {
            name: "BasicTeX".to_string(),
            id: "basictex".to_string(),
            description:
                "Smaller installation (~100MB). May need to install additional packages via tlmgr."
                    .to_string(),
            install_command: Some("brew install --cask basictex".to_string()),
            download_url: Some("https://tug.org/mactex/morepackages.html".to_string()),
        });
        distributions.push(LaTeXDistribution {
            name: "MacTeX".to_string(),
            id: "mactex".to_string(),
            description: "Full TeX Live distribution with Mac-specific tools (~5GB).".to_string(),
            install_command: Some("brew install --cask mactex".to_string()),
            download_url: Some("https://tug.org/mactex/".to_string()),
        });
    }

    #[cfg(target_os = "linux")]
    {
        distributions.push(LaTeXDistribution {
            name: "TinyTeX".to_string(),
            id: "tinytex".to_string(),
            description: "Recommended. Installed by Glossa into its own folder (~70 MB download); your PATH is not changed. Add packages later with tlmgr.".to_string(),
            install_command: Some("tinytex-install".to_string()), // Special marker for our installer
            download_url: Some("https://yihui.org/tinytex/".to_string()),
        });
        distributions.push(LaTeXDistribution {
            name: "TeX Live (Full)".to_string(),
            id: "texlive-full".to_string(),
            description: "Complete TeX Live installation with all packages (~5GB).".to_string(),
            install_command: Some(get_linux_install_command("texlive-full")),
            download_url: Some("https://tug.org/texlive/".to_string()),
        });
        distributions.push(LaTeXDistribution {
            name: "TeX Live (Basic + CJK)".to_string(),
            id: "texlive-cjk".to_string(),
            description: "Basic installation with CJK (Chinese/Japanese/Korean) support."
                .to_string(),
            install_command: Some(get_linux_install_command("texlive-cjk")),
            download_url: None,
        });
    }

    Ok(distributions)
}

#[cfg(target_os = "linux")]
fn get_linux_install_command(package: &str) -> String {
    // Try to detect the package manager
    if std::path::Path::new("/usr/bin/apt").exists() {
        // Debian/Ubuntu
        match package {
            "texlive-full" => "sudo apt install -y texlive-full".to_string(),
            "texlive-cjk" => "sudo apt install -y texlive-base texlive-xetex texlive-lang-chinese texlive-lang-japanese texlive-lang-korean".to_string(),
            _ => format!("sudo apt install -y {}", package),
        }
    } else if std::path::Path::new("/usr/bin/dnf").exists() {
        // Fedora/RHEL
        match package {
            "texlive-full" => "sudo dnf install -y texlive-scheme-full".to_string(),
            "texlive-cjk" => {
                "sudo dnf install -y texlive-scheme-basic texlive-xetex texlive-ctex".to_string()
            }
            _ => format!("sudo dnf install -y {}", package),
        }
    } else if std::path::Path::new("/usr/bin/pacman").exists() {
        // Arch Linux
        match package {
            "texlive-full" => "sudo pacman -S --noconfirm texlive".to_string(),
            "texlive-cjk" => "sudo pacman -S --noconfirm texlive-basic texlive-xetex texlive-langchinese texlive-langjapanese texlive-langkorean".to_string(),
            _ => format!("sudo pacman -S --noconfirm {}", package),
        }
    } else {
        "# Please install TeX Live manually from https://tug.org/texlive/".to_string()
    }
}

/// Install LaTeX distribution
#[tauri::command]
pub async fn latex_install(
    app: AppHandle,
    distribution_id: String,
) -> Result<InstallResult, String> {
    // Emit initial progress
    let _ = app.emit(
        "latex-install-progress",
        InstallProgress {
            stage: "starting".to_string(),
            message: "Preparing installation...".to_string(),
            progress: Some(0.0),
        },
    );

    // TinyTeX is installed by Glossa itself, the same way on every platform.
    if distribution_id == "tinytex" {
        return super::tinytex::install(&app).await;
    }

    #[cfg(target_os = "windows")]
    {
        return install_windows(&app, &distribution_id).await;
    }

    #[cfg(target_os = "macos")]
    {
        return install_macos(&app, &distribution_id).await;
    }

    #[cfg(target_os = "linux")]
    {
        return install_linux(&app, &distribution_id).await;
    }

    #[allow(unreachable_code)]
    Err("Unsupported platform".to_string())
}

#[cfg(target_os = "windows")]
async fn install_windows(app: &AppHandle, distribution_id: &str) -> Result<InstallResult, String> {
    match distribution_id {
        "miktex" => install_miktex_windows(app).await,
        _ => Ok(InstallResult {
            success: false,
            message:
                "Please download and install this distribution manually from the official website."
                    .to_string(),
            needs_restart: false,
        }),
    }
}

#[cfg(target_os = "windows")]
async fn install_miktex_windows(app: &AppHandle) -> Result<InstallResult, String> {
    // Check if winget is available
    let _ = app.emit(
        "latex-install-progress",
        InstallProgress {
            stage: "checking".to_string(),
            message: "Checking for winget...".to_string(),
            progress: Some(0.1),
        },
    );

    let winget_check = cli_command("winget").arg("--version").output().await;

    if winget_check.is_err() || !winget_check.unwrap().status.success() {
        return Ok(InstallResult {
            success: false,
            message: "winget is not available. Please install MiKTeX manually from https://miktex.org/download".to_string(),
            needs_restart: false,
        });
    }

    // Install MiKTeX via winget
    let _ = app.emit(
        "latex-install-progress",
        InstallProgress {
            stage: "installing".to_string(),
            message: "Installing MiKTeX via winget... This may take several minutes.".to_string(),
            progress: Some(0.2),
        },
    );

    let mut child = cli_command("winget")
        .args([
            "install",
            "MiKTeX.MiKTeX",
            "--accept-package-agreements",
            "--accept-source-agreements",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to start winget: {}", e))?;

    // Stream output
    if let Some(stdout) = child.stdout.take() {
        let app_clone = app.clone();
        tokio::spawn(async move {
            let reader = BufReader::new(stdout);
            let mut lines = reader.lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let _ = app_clone.emit(
                    "latex-install-progress",
                    InstallProgress {
                        stage: "installing".to_string(),
                        message: line,
                        progress: None,
                    },
                );
            }
        });
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Installation failed: {}", e))?;

    if status.success() {
        // Configure fresh MiKTeX installs for silent on-the-fly package installation (best-effort).
        if let Some(initexmf) = tokio::task::spawn_blocking(|| {
            find_tex_program("initexmf", &tex_search_paths())
        })
        .await
        .ok()
        .flatten()
        {
            let _ = command(&initexmf)
                .args(["--set-config-value", "[MPM]AutoInstall=1"])
                .output()
                .await;
        }

        let detected = is_compiler_detectable_after_install().await;
        let _ = app.emit(
            "latex-install-progress",
            InstallProgress {
                stage: "complete".to_string(),
                message: "MiKTeX installed successfully!".to_string(),
                progress: Some(1.0),
            },
        );

        Ok(InstallResult {
            success: true,
            message: if detected {
                "MiKTeX installed successfully and compiler detection is ready.".to_string()
            } else {
                "MiKTeX installed successfully. Please restart the application to detect the new installation."
                    .to_string()
            },
            needs_restart: !detected,
        })
    } else {
        Ok(InstallResult {
            success: false,
            message: "Installation failed. Please try installing MiKTeX manually from https://miktex.org/download".to_string(),
            needs_restart: false,
        })
    }
}

#[cfg(target_os = "macos")]
async fn install_macos(app: &AppHandle, distribution_id: &str) -> Result<InstallResult, String> {
    match distribution_id {
        "mactex" | "basictex" => install_brew_cask(app, distribution_id).await,
        _ => Ok(InstallResult {
            success: false,
            message: "Unknown distribution".to_string(),
            needs_restart: false,
        }),
    }
}

#[cfg(target_os = "macos")]
async fn install_brew_cask(
    app: &AppHandle,
    distribution_id: &str,
) -> Result<InstallResult, String> {
    // Check if Homebrew is available
    let _ = app.emit(
        "latex-install-progress",
        InstallProgress {
            stage: "checking".to_string(),
            message: "Checking for Homebrew...".to_string(),
            progress: Some(0.1),
        },
    );

    let brew_check = cli_command("brew").arg("--version").output().await;

    if brew_check.is_err() || !brew_check.unwrap().status.success() {
        return Ok(InstallResult {
            success: false,
            message: "Homebrew is not installed. Please install Homebrew first (https://brew.sh) or download manually.".to_string(),
            needs_restart: false,
        });
    }

    let cask = match distribution_id {
        "mactex" => "mactex",
        "basictex" => "basictex",
        _ => {
            return Ok(InstallResult {
                success: false,
                message: "Unknown distribution".to_string(),
                needs_restart: false,
            });
        }
    };

    let _ = app.emit(
        "latex-install-progress",
        InstallProgress {
            stage: "installing".to_string(),
            message: format!("Installing {} via Homebrew... This may take a while.", cask),
            progress: Some(0.2),
        },
    );

    let mut child = cli_command("brew")
        .args(["install", "--cask", cask])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to start brew: {}", e))?;

    // Stream output
    if let Some(stdout) = child.stdout.take() {
        let app_clone = app.clone();
        tokio::spawn(async move {
            let reader = BufReader::new(stdout);
            let mut lines = reader.lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let _ = app_clone.emit(
                    "latex-install-progress",
                    InstallProgress {
                        stage: "installing".to_string(),
                        message: line,
                        progress: None,
                    },
                );
            }
        });
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Installation failed: {}", e))?;

    if status.success() {
        let detected = is_compiler_detectable_after_install().await;
        let _ = app.emit(
            "latex-install-progress",
            InstallProgress {
                stage: "complete".to_string(),
                message: format!("{} installed successfully!", cask),
                progress: Some(1.0),
            },
        );

        Ok(InstallResult {
            success: true,
            message: if detected {
                format!(
                    "{} installed successfully and compiler detection is ready.",
                    cask
                )
            } else {
                format!(
                    "{} installed successfully. Please restart the application to detect the new installation.",
                    cask
                )
            },
            needs_restart: !detected,
        })
    } else {
        Ok(InstallResult {
            success: false,
            message: format!(
                "Installation failed. Please try installing {} manually.",
                cask
            ),
            needs_restart: false,
        })
    }
}

#[cfg(target_os = "linux")]
async fn install_linux(app: &AppHandle, distribution_id: &str) -> Result<InstallResult, String> {
    let install_cmd = get_linux_install_command(distribution_id);

    if install_cmd.starts_with('#') {
        return Ok(InstallResult {
            success: false,
            message: "Could not detect package manager. Please install TeX Live manually."
                .to_string(),
            needs_restart: false,
        });
    }

    let _ = app.emit(
        "latex-install-progress",
        InstallProgress {
            stage: "installing".to_string(),
            message: format!("Running: {}", install_cmd),
            progress: Some(0.1),
        },
    );

    // For Linux, we need to show the user the command since it requires sudo
    // We can't run sudo directly from the app without a proper privilege escalation mechanism
    Ok(InstallResult {
        success: false,
        message: format!(
            "Please run the following command in your terminal to install LaTeX:\n\n{}\n\nAfter installation, restart the application.",
            install_cmd
        ),
        needs_restart: true,
    })
}

/// Open the download URL for manual installation
#[tauri::command]
pub async fn latex_open_download_page(app: AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| format!("Failed to open URL: {}", e))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MainFileDetectionResult {
    /// The detected main file, if any
    pub main_file: Option<String>,
    /// All .tex files found in the directory
    pub tex_files: Vec<String>,
    /// Detection method used
    pub detection_method: String,
    /// Whether user input is needed (multiple candidates, none found)
    pub needs_user_input: bool,
    /// Message explaining the detection result
    pub message: String,
}

/// Detect the main LaTeX file in a directory
#[tauri::command]
pub async fn latex_detect_main_file(
    directory: String,
    configured_main_file: Option<String>,
) -> Result<MainFileDetectionResult, String> {
    use std::path::Path;
    use walkdir::WalkDir;

    let dir_path = Path::new(&directory);
    if !dir_path.exists() {
        return Err("Directory does not exist".to_string());
    }

    // Step 1: Check if configured main file exists
    if let Some(ref main_file) = configured_main_file {
        let main_path = dir_path.join(main_file);
        if main_path.exists() {
            return Ok(MainFileDetectionResult {
                main_file: Some(main_file.clone()),
                tex_files: vec![main_file.clone()],
                detection_method: "configured".to_string(),
                needs_user_input: false,
                message: format!("Using configured main file: {}", main_file),
            });
        }
    }

    // Step 2: Find all .tex files (non-recursive for now, just top level)
    let mut tex_files: Vec<String> = Vec::new();
    for entry in WalkDir::new(&directory)
        .max_depth(1)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let path = entry.path();
        if path.is_file() {
            if let Some(ext) = path.extension() {
                if ext == "tex" {
                    if let Some(name) = path.file_name() {
                        tex_files.push(name.to_string_lossy().to_string());
                    }
                }
            }
        }
    }

    // Step 3: If only one .tex file, use it
    if tex_files.len() == 1 {
        let main_file = tex_files[0].clone();
        return Ok(MainFileDetectionResult {
            main_file: Some(main_file.clone()),
            tex_files,
            detection_method: "single_file".to_string(),
            needs_user_input: false,
            message: format!("Only one .tex file found: {}", main_file),
        });
    }

    // Step 4: If no .tex files found
    if tex_files.is_empty() {
        return Ok(MainFileDetectionResult {
            main_file: None,
            tex_files: vec![],
            detection_method: "none".to_string(),
            needs_user_input: true,
            message: "No .tex files found in the project directory".to_string(),
        });
    }

    // Step 5: Multiple .tex files - try to detect main file by content
    let mut candidates: Vec<(String, i32)> = Vec::new();

    for tex_file in &tex_files {
        let file_path = dir_path.join(tex_file);
        if let Ok(content) = std::fs::read_to_string(&file_path) {
            let mut score = 0;

            // Check for \documentclass - strong indicator of main file
            if content.contains("\\documentclass") {
                score += 10;
            }

            // Check for \begin{document}
            if content.contains("\\begin{document}") {
                score += 5;
            }

            // Common main file names get bonus points
            let lower_name = tex_file.to_lowercase();
            if lower_name == "main.tex" {
                score += 8;
            } else if lower_name == "paper.tex"
                || lower_name == "article.tex"
                || lower_name == "thesis.tex"
                || lower_name == "dissertation.tex"
            {
                score += 5;
            } else if lower_name == "report.tex" || lower_name == "document.tex" {
                score += 3;
            }

            // Files that are typically included (not main files) get negative score
            if lower_name.starts_with("chapter") || lower_name.starts_with("section") {
                score -= 3;
            }
            if lower_name == "preamble.tex"
                || lower_name == "packages.tex"
                || lower_name == "macros.tex"
            {
                score -= 5;
            }
            if lower_name == "abstract.tex"
                || lower_name == "appendix.tex"
                || lower_name == "bibliography.tex"
            {
                score -= 3;
            }

            if score > 0 {
                candidates.push((tex_file.clone(), score));
            }
        }
    }

    // Sort by score descending
    candidates.sort_by_key(|candidate| std::cmp::Reverse(candidate.1));

    // If we have a clear winner (significantly higher score)
    if !candidates.is_empty() {
        let best = &candidates[0];
        let second_best_score = candidates.get(1).map(|c| c.1).unwrap_or(0);

        // If the best candidate has a significantly higher score
        if best.1 >= 10 && best.1 > second_best_score + 3 {
            return Ok(MainFileDetectionResult {
                main_file: Some(best.0.clone()),
                tex_files,
                detection_method: "auto_detected".to_string(),
                needs_user_input: false,
                message: format!(
                    "Auto-detected main file: {} (contains \\documentclass)",
                    best.0
                ),
            });
        }
    }

    // Step 6: Can't determine automatically - need user input
    // Sort tex_files to put likely candidates first
    let mut sorted_files = tex_files.clone();
    sorted_files.sort_by(|a, b| {
        let score_a = candidates
            .iter()
            .find(|c| &c.0 == a)
            .map(|c| c.1)
            .unwrap_or(0);
        let score_b = candidates
            .iter()
            .find(|c| &c.0 == b)
            .map(|c| c.1)
            .unwrap_or(0);
        score_b.cmp(&score_a)
    });

    Ok(MainFileDetectionResult {
        main_file: None,
        tex_files: sorted_files,
        detection_method: "ambiguous".to_string(),
        needs_user_input: true,
        message: format!(
            "Multiple .tex files found ({}). Please select the main file.",
            tex_files.len()
        ),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bibliography_tool_follows_aux_and_bcf() {
        let bibtex_aux =
            "\\relax\n\\citation{vaswani2017attention}\n\\bibstyle{plainnat}\n\\bibdata{refs}\n";
        assert_eq!(
            bibliography_tool(Some(bibtex_aux), false),
            Some(BibliographyTool::Bibtex)
        );
        // biblatex with backend=bibtex writes both; BibTeX is what it asks for.
        assert_eq!(
            bibliography_tool(Some(bibtex_aux), true),
            Some(BibliographyTool::Bibtex)
        );
        assert_eq!(
            bibliography_tool(Some("\\relax\n\\abx@aux@cite{0}{key}\n"), true),
            Some(BibliographyTool::Biber)
        );
        // A stale .bcf from an earlier build, or no bibliography at all.
        assert_eq!(
            bibliography_tool(Some("\\relax\n\\newlabel{x}{{1}{1}}\n"), false),
            None
        );
        assert_eq!(bibliography_tool(None, false), None);
    }

    #[test]
    fn rerun_requests_are_read_from_the_log() {
        assert!(log_requests_rerun(
            "LaTeX Warning: Label(s) may have changed. Rerun to get cross-references right."
        ));
        assert!(log_requests_rerun(
            "Package rerunfilecheck Warning: File `main.out' has changed.\n(rerunfilecheck) Rerun to get outlines right"
        ));
        assert!(log_requests_rerun(
            "Package biblatex Warning: Please (re)run Biber on the file:"
        ));
        assert!(log_requests_rerun(
            "Package biblatex Warning: Please rerun LaTeX."
        ));
        assert!(!log_requests_rerun(
            "Output written on main.pdf (3 pages, 210000 bytes).\nLaTeX Warning: There were undefined references."
        ));
    }

    #[test]
    fn full_build_applies_to_engines_only() {
        assert!(FULL_BUILD_ENGINES.contains(&"pdflatex"));
        assert!(FULL_BUILD_ENGINES.contains(&"lualatex"));
        assert!(!FULL_BUILD_ENGINES.contains(&"latexmk"));
    }

    #[cfg(unix)]
    async fn mock_synctex_install(script: &str) -> (Result<(), String>, String) {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let executable = dir.path().join("tlmgr");
        std::fs::write(
            &executable,
            format!("#!/bin/sh\nprintf '%s\\n' \"$*\" >> \"$0.calls\"\n{}\n", script),
        )
        .unwrap();
        std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(0o755)).unwrap();
        let result = install_synctex_with_tlmgr(executable.to_str().unwrap()).await;
        let calls = std::fs::read_to_string(dir.path().join("tlmgr.calls")).unwrap();
        (result, calls)
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn synctex_install_updates_outdated_manager_and_retries_once() {
        for stream in ["", " >&2"] {
            let script = format!(
                r#"if [ "$1" = "update" ]; then : > "$0.updated"; exit 0; fi
if [ ! -f "$0.updated" ]; then
  printf 'tlmgr itself needs to be updated.\n'{}
  exit 1
fi
exit 0"#,
                stream
            );
            let (result, calls) = mock_synctex_install(&script).await;
            assert!(result.is_ok(), "{:?}", result);
            assert_eq!(calls, "install --reinstall synctex\nupdate --self\ninstall --reinstall synctex\n");
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn synctex_install_does_not_update_on_success_or_unrelated_failure() {
        let (result, calls) = mock_synctex_install("exit 0").await;
        assert!(result.is_ok());
        assert_eq!(calls, "install --reinstall synctex\n");
        let (result, calls) = mock_synctex_install("echo 'Network unavailable'; exit 1").await;
        assert!(result.unwrap_err().contains("Network unavailable"));
        assert_eq!(calls, "install --reinstall synctex\n");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn synctex_install_stops_when_update_or_retry_fails() {
        let (result, calls) = mock_synctex_install(
            r#"if [ "$1" = "update" ]; then echo 'Permission denied' >&2; exit 1; fi
echo 'tlmgr itself needs to be updated.'; exit 1"#,
        ).await;
        let error = result.unwrap_err();
        assert!(error.contains("tlmgr update --self failed"));
        assert!(error.contains("Permission denied"));
        assert_eq!(calls, "install --reinstall synctex\nupdate --self\n");

        let (result, calls) = mock_synctex_install(
            r#"if [ "$1" = "update" ]; then exit 0; fi
echo 'tlmgr itself needs to be updated.'; exit 1"#,
        ).await;
        assert!(result.unwrap_err().contains("tlmgr install synctex failed"));
        assert_eq!(calls, "install --reinstall synctex\nupdate --self\ninstall --reinstall synctex\n");
    }

    #[test]
    fn has_any_compiler_all_unavailable() {
        let status = LaTeXCompilersStatus {
            pdflatex: CompilerInfo {
                name: "pdflatex".into(),
                path: None,
                available: false,
                version: None,
            },
            xelatex: CompilerInfo {
                name: "xelatex".into(),
                path: None,
                available: false,
                version: None,
            },
            lualatex: CompilerInfo {
                name: "lualatex".into(),
                path: None,
                available: false,
                version: None,
            },
            latexmk: CompilerInfo {
                name: "latexmk".into(),
                path: None,
                available: false,
                version: None,
            },
        };
        assert!(!has_any_compiler(&status));
    }

    #[test]
    fn has_any_compiler_one_available() {
        let status = LaTeXCompilersStatus {
            pdflatex: CompilerInfo {
                name: "pdflatex".into(),
                path: Some("/usr/bin/pdflatex".into()),
                available: true,
                version: Some("3.14".into()),
            },
            xelatex: CompilerInfo {
                name: "xelatex".into(),
                path: None,
                available: false,
                version: None,
            },
            lualatex: CompilerInfo {
                name: "lualatex".into(),
                path: None,
                available: false,
                version: None,
            },
            latexmk: CompilerInfo {
                name: "latexmk".into(),
                path: None,
                available: false,
                version: None,
            },
        };
        assert!(has_any_compiler(&status));
    }

    #[test]
    fn compiler_info_serialization_roundtrip() {
        let info = CompilerInfo {
            name: "pdflatex".into(),
            path: Some("/usr/bin/pdflatex".into()),
            available: true,
            version: Some("3.14".into()),
        };
        let json = serde_json::to_string(&info).unwrap();
        let deserialized: CompilerInfo = serde_json::from_str(&json).unwrap();
        assert_eq!(deserialized.name, info.name);
        assert_eq!(deserialized.path, info.path);
        assert_eq!(deserialized.available, info.available);
        assert_eq!(deserialized.version, info.version);
    }

    #[test]
    fn compilation_result_serialization_roundtrip() {
        let result = CompilationResult {
            success: true,
            exit_code: Some(0),
            pdf_path: Some("/tmp/main.pdf".into()),
            error: None,
        };
        let json = serde_json::to_string(&result).unwrap();
        let deserialized: CompilationResult = serde_json::from_str(&json).unwrap();
        assert_eq!(deserialized.success, result.success);
        assert_eq!(deserialized.exit_code, result.exit_code);
        assert_eq!(deserialized.pdf_path, result.pdf_path);
        assert_eq!(deserialized.error, result.error);
    }

    #[test]
    fn detects_miktex_by_path_or_sibling_marker() {
        assert!(is_miktex_compiler(Path::new(
            r"C:\Users\alice\AppData\Local\Programs\MiKTeX\miktex\bin\x64\pdflatex.exe"
        )));
        assert!(!is_miktex_compiler(Path::new(
            r"C:\Users\alice\AppData\Local\Glossa\TinyTeX\bin\windows\pdflatex.exe"
        )));

        let custom_dir = tempfile::tempdir().unwrap();
        let compiler = custom_dir.path().join("pdflatex.exe");
        std::fs::write(&compiler, "").unwrap();
        assert!(!is_miktex_compiler(&compiler));
        std::fs::write(custom_dir.path().join("initexmf.exe"), "").unwrap();
        assert!(is_miktex_compiler(&compiler));
    }

    #[test]
    fn build_compile_args_enables_installer_only_for_miktex() {
        let miktex_args = build_compile_args("pdflatex", &[], "main.tex", true);
        assert!(miktex_args.contains(&"--enable-installer".to_string()));
        assert_eq!(miktex_args.last().map(String::as_str), Some("main.tex"));

        let texlive_args = build_compile_args("pdflatex", &[], "main.tex", false);
        assert!(!texlive_args.contains(&"--enable-installer".to_string()));

        let respected = build_compile_args(
            "pdflatex",
            &["--disable-installer".to_string()],
            "main.tex",
            true,
        );
        assert!(!respected.contains(&"--enable-installer".to_string()));

        let latexmk_pdf = build_compile_args("latexmk", &["-pdf".to_string()], "main.tex", true);
        assert!(latexmk_pdf.contains(&"-pdflatex=pdflatex --enable-installer %O %S".to_string()));

        let latexmk_xe = build_compile_args("latexmk", &["-xelatex".to_string()], "main.tex", true);
        assert!(latexmk_xe.contains(&"-xelatex=xelatex --enable-installer %O %S".to_string()));
    }

    #[test]
    fn extracts_missing_tex_files_and_skips_local_paths() {
        let log = r#"
! LaTeX Error: File `etexcmds.sty' not found.
! LaTeX Error: File `very-long-package-
name.cls' not found.
! I can't find file `chapters/intro.tex'.
! LaTeX Error: File `figures/plot.png' not found.
! Font T1/cmr/m/n/10=ecrm1000 at 10.0pt not loadable: Metric (TFM) file not found.
! Package biblatex Error: Style 'ieee' not found.
"#;
        let files = extract_missing_tex_files(log);
        assert_eq!(
            files,
            vec![
                "etexcmds.sty",
                "very-long-package-name.cls",
                "ecrm1000.tfm",
                "ieee.bbx",
                "ieee.cbx",
            ]
        );
    }

    #[test]
    fn parses_tlmgr_search_package_preferring_exact_stem() {
        let output = "\
tlmgr: package repository https://mirror.ctan.org/systems/texlive/tlnet (verified)\n\
otherpkg:\n\
\ttexmf-dist/tex/latex/otherpkg/not-etexcmds.sty\n\
wrapper:\n\
\ttexmf-dist/tex/latex/wrapper/etexcmds.sty\n\
etexcmds:\n\
\ttexmf-dist/tex/generic/etexcmds/etexcmds.sty\n";
        assert_eq!(
            parse_tlmgr_search_package(output, "etexcmds.sty"),
            Some("etexcmds".to_string())
        );

        let partial_only = "\
otherpkg:\n\
\ttexmf-dist/tex/latex/otherpkg/not-etexcmds.sty\n";
        assert_eq!(parse_tlmgr_search_package(partial_only, "etexcmds.sty"), None);
    }

    #[test]
    fn finds_sibling_tlmgr_in_compiler_directory() {
        let dir = tempfile::tempdir().unwrap();
        let compiler = dir.path().join(if cfg!(windows) {
            "pdflatex.exe"
        } else {
            "pdflatex"
        });
        std::fs::write(&compiler, "").unwrap();
        assert_eq!(find_sibling_tlmgr(&compiler), None);

        let tlmgr = dir.path().join(if cfg!(windows) {
            "tlmgr.bat"
        } else {
            "tlmgr"
        });
        std::fs::write(&tlmgr, "").unwrap();
        assert_eq!(find_sibling_tlmgr(&compiler), Some(tlmgr));
    }

    #[test]
    fn extracts_miktex_installed_packages_from_log_chunk() {
        let chunk = "\
2026-12-15 02:38:03,727+0900 INFO  pdflatex - installing package rerunfilecheck triggered by tex/latex/rerunfilecheck\\rerunfilecheck.sty\n\
2026-12-15 02:38:04,181+0900 INFO  pdflatex.packagemanager - installing package rerunfilecheck\n\
2026-12-15 02:38:06,672+0900 INFO  pdflatex - installing package multirow triggered by tex/latex/multirow\\multirow.sty\n\
2026-12-15 02:38:08,088+0900 INFO  pdflatex - installing package enumitem triggered by tex/latex/enumitem\\enumitem.sty\n";
        assert_eq!(
            extract_miktex_installed_packages(chunk),
            vec!["rerunfilecheck", "multirow", "enumitem"]
        );
        assert!(extract_miktex_installed_packages("normal compile error").is_empty());
    }
}
