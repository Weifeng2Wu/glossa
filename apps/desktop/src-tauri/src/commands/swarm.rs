//! Agent swarm runs: a shared board served to worker agents over loopback, and one
//! full lab copy (manuscripts, code and data) of the project per worker.
//!
//! The board has a single writer (this module). Worker agents reach it through the
//! `swarm-board-mcp.mjs` stdio MCP shim, which connects to `127.0.0.1` with a
//! per-worker token, so a worker can only post as itself.

use super::fs::ProjectState;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};

const SHIM: &str = include_str!("../../../../../packages/academic-agent/src/swarm-board-mcp.mjs");
const MAX_MESSAGES: usize = 2000;
/// Covers coarse timestamps (FAT and exFAT round to two seconds).
const RACY_TIMESTAMP_WINDOW: Duration = Duration::from_secs(3);
const MAX_BOARD_BYTES: usize = 4 * 1024 * 1024;
const MAX_TEXT: usize = 8 * 1024;
const MAX_REFS: usize = 16;
const MAX_LINE: u64 = 64 * 1024;
const MAX_COPY_FILE: u64 = 200 * 1024 * 1024;
const MAX_COPY_FILES: usize = 50_000;
const MIN_COPY_LIMIT_MB: u64 = 512;
const MAX_COPY_LIMIT_MB: u64 = 20 * 1024;
const MAX_TEXT_FILE: u64 = 1024 * 1024;
const MAX_CHANGE_CONTENT: usize = 16 * 1024 * 1024;
const MAX_WORKERS_PER_RUN: usize = 32;
const CLAIM_TTL_MS: u64 = 10 * 60 * 1000;
const STALE_RUN: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const SKIPPED_DIRECTORIES: [&str; 7] = [
    "node_modules",
    "target",
    "out",
    "dist",
    "venv",
    "__pycache__",
    "$RECYCLE.BIN",
];
const WORKER_KINDS: [&str; 5] = ["progress", "finding", "question", "answer", "result"];
const HOST_KINDS: [&str; 10] = [
    "plan", "claim", "release", "progress", "finding", "question", "answer", "result", "verdict",
    "system",
];

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BoardRef {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    section: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    citekey: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardMessage {
    seq: u64,
    ts: u64,
    run_id: String,
    author: String,
    kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    task_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    refs: Vec<BoardRef>,
    text: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimInfo {
    key: String,
    holder: String,
    expires_at: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimResult {
    ok: bool,
    key: String,
    holder: String,
    expires_at: u64,
}

#[derive(Clone, Debug)]
struct FileEntry {
    size: u64,
    modified: Option<SystemTime>,
    sha: String,
}

struct WorkerCopy {
    dir: PathBuf,
    token: String,
    manifest: BTreeMap<String, FileEntry>,
    /// Initial text of manuscript files, the base of the three-way merge.
    documents: BTreeMap<String, String>,
}

struct Board {
    messages: Vec<BoardMessage>,
    bytes: usize,
    next_seq: u64,
    claims: HashMap<String, ClaimInfo>,
}

impl Board {
    fn new() -> Self {
        Self {
            messages: Vec::new(),
            bytes: 0,
            next_seq: 1,
            claims: HashMap::new(),
        }
    }

    fn push(
        &mut self,
        run_id: &str,
        author: &str,
        kind: &str,
        text: &str,
        task_id: Option<String>,
        refs: Vec<BoardRef>,
    ) -> Result<BoardMessage, String> {
        let text = clip(text.trim(), MAX_TEXT);
        if text.is_empty() {
            return Err("Board messages must not be empty.".into());
        }
        let full = self.messages.len() >= MAX_MESSAGES || self.bytes + text.len() > MAX_BOARD_BYTES;
        if full && !matches!(kind, "result" | "verdict" | "system") {
            return Err("The swarm board is full; only results and verdicts are accepted.".into());
        }
        let message = BoardMessage {
            seq: self.next_seq,
            ts: now_ms(),
            run_id: run_id.to_string(),
            author: author.to_string(),
            kind: kind.to_string(),
            task_id: task_id
                .map(|id| clip(id.trim(), 64))
                .filter(|id| !id.is_empty()),
            refs: refs.into_iter().take(MAX_REFS).map(clean_ref).collect(),
            text,
        };
        self.next_seq += 1;
        self.bytes += message.text.len();
        self.messages.push(message.clone());
        Ok(message)
    }

    fn read(&self, since: u64, kinds: Option<&[String]>, limit: usize) -> Vec<BoardMessage> {
        let matching = self
            .messages
            .iter()
            .filter(|message| message.seq > since)
            .filter(|message| kinds.is_none_or(|kinds| kinds.iter().any(|kind| kind == &message.kind)))
            .collect::<Vec<_>>();
        let skip = matching.len().saturating_sub(limit);
        matching.into_iter().skip(skip).cloned().collect()
    }

    fn claim(&mut self, key: &str, holder: &str, now: u64) -> ClaimResult {
        self.claims.retain(|_, claim| claim.expires_at > now);
        if let Some(existing) = self.claims.get(key) {
            if existing.holder != holder {
                return ClaimResult {
                    ok: false,
                    key: key.to_string(),
                    holder: existing.holder.clone(),
                    expires_at: existing.expires_at,
                };
            }
        }
        let claim = ClaimInfo {
            key: key.to_string(),
            holder: holder.to_string(),
            expires_at: now + CLAIM_TTL_MS,
        };
        self.claims.insert(key.to_string(), claim.clone());
        ClaimResult {
            ok: true,
            key: claim.key,
            holder: claim.holder,
            expires_at: claim.expires_at,
        }
    }

    fn release(&mut self, key: &str, holder: &str) -> bool {
        if self.claims.get(key).is_some_and(|claim| claim.holder == holder) {
            self.claims.remove(key);
            return true;
        }
        false
    }

    fn active_claims(&self, now: u64) -> Vec<ClaimInfo> {
        let mut claims = self
            .claims
            .values()
            .filter(|claim| claim.expires_at > now)
            .cloned()
            .collect::<Vec<_>>();
        claims.sort_by(|left, right| left.key.cmp(&right.key));
        claims
    }
}

struct SwarmRun {
    run_id: String,
    project: PathBuf,
    root: PathBuf,
    open: bool,
    port: u16,
    copy_limit: u64,
    board: Board,
    workers: HashMap<String, WorkerCopy>,
    shutdown: Option<tokio::sync::oneshot::Sender<()>>,
}

#[derive(Default)]
pub struct SwarmState(tokio::sync::Mutex<Option<SwarmRun>>);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default()
}

fn clip(value: &str, limit: usize) -> String {
    if value.len() <= limit {
        return value.to_string();
    }
    let mut end = limit;
    while !value.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", &value[..end])
}

fn clean_ref(reference: BoardRef) -> BoardRef {
    let field = |value: Option<String>| {
        value
            .map(|text| clip(text.trim(), 512))
            .filter(|text| !text.is_empty() && !text.chars().any(char::is_control))
    };
    BoardRef {
        path: field(reference.path),
        section: field(reference.section),
        citekey: field(reference.citekey),
    }
}

fn valid_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_'))
}

fn token_matches(left: &str, right: &str) -> bool {
    let (left, right) = (left.as_bytes(), right.as_bytes());
    if left.len() != right.len() {
        return false;
    }
    left.iter()
        .zip(right)
        .fold(0u8, |difference, (a, b)| difference | (a ^ b))
        == 0
}

/// Builds a claim key from a task id, a path or a path and section.
fn claim_key(params: &Value) -> Result<String, String> {
    let text = |name: &str| {
        params
            .get(name)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
    };
    if let Some(task) = text("taskId") {
        return Ok(format!("task:{}", clip(task, 64)));
    }
    let path = text("path").ok_or("A claim needs a taskId or a path.")?;
    relative_path(path)?;
    Ok(match text("section") {
        Some(section) => format!("section:{path}#{}", clip(section, 200)),
        None => format!("path:{path}"),
    })
}

/// A project-relative path with no hidden or parent segments.
fn relative_path(value: &str) -> Result<PathBuf, String> {
    if value.is_empty()
        || value.len() > 1024
        || value.contains('\\')
        || value.contains(':')
        || value.chars().any(char::is_control)
        || value
            .split('/')
            .any(|part| part.is_empty() || part.starts_with('.') || SKIPPED_DIRECTORIES.contains(&part))
    {
        return Err("Only project-relative, non-hidden paths are allowed.".into());
    }
    let path = Path::new(value);
    if path
        .components()
        .any(|component| !matches!(component, Component::Normal(_)))
    {
        return Err("Only project-relative, non-hidden paths are allowed.".into());
    }
    Ok(path.to_path_buf())
}

async fn safe_target(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let relative = relative_path(relative)?;
    let mut target = root.to_path_buf();
    for component in relative.components() {
        target.push(component);
        match tokio::fs::symlink_metadata(&target).await {
            Ok(info) if info.file_type().is_symlink() => {
                return Err("Linked paths are not allowed.".into());
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
    }
    Ok(target)
}

fn skipped(name: &str) -> bool {
    name.starts_with('.') || SKIPPED_DIRECTORIES.contains(&name)
}

async fn hash_file(path: &Path) -> Result<String, String> {
    let mut file = tokio::fs::File::open(path)
        .await
        .map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .await
            .map_err(|error| error.to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

async fn copy_with_hash(source: &Path, target: &Path) -> Result<String, String> {
    let mut input = tokio::fs::File::open(source)
        .await
        .map_err(|error| error.to_string())?;
    let mut output = tokio::fs::File::create(target)
        .await
        .map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 256 * 1024];
    loop {
        let read = input
            .read(&mut buffer)
            .await
            .map_err(|error| error.to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
        output
            .write_all(&buffer[..read])
            .await
            .map_err(|error| error.to_string())?;
    }
    output.flush().await.map_err(|error| error.to_string())?;
    Ok(format!("{:x}", hasher.finalize()))
}

/// Text of a file when it is UTF-8, has no NUL and is at most 1 MiB.
async fn small_text(path: &Path) -> Option<String> {
    let info = tokio::fs::symlink_metadata(path).await.ok()?;
    if !info.is_file() || info.len() > MAX_TEXT_FILE {
        return None;
    }
    let bytes = tokio::fs::read(path).await.ok()?;
    if bytes.contains(&0) {
        return None;
    }
    String::from_utf8(bytes).ok()
}

/// Lists regular files under `root` that a lab copy includes, as relative paths.
async fn list_files(root: &Path) -> Result<Vec<(String, PathBuf, std::fs::Metadata)>, String> {
    let mut files = Vec::new();
    let mut folders = vec![root.to_path_buf()];
    while let Some(folder) = folders.pop() {
        let mut entries = tokio::fs::read_dir(&folder)
            .await
            .map_err(|error| error.to_string())?;
        while let Some(entry) = entries
            .next_entry()
            .await
            .map_err(|error| error.to_string())?
        {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if skipped(&name) {
                continue;
            }
            let kind = entry.file_type().await.map_err(|error| error.to_string())?;
            if kind.is_symlink() {
                continue;
            }
            if kind.is_dir() {
                folders.push(entry.path());
            } else if kind.is_file() {
                let relative = entry
                    .path()
                    .strip_prefix(root)
                    .map_err(|error| error.to_string())?
                    .to_string_lossy()
                    .replace('\\', "/");
                if relative_path(&relative).is_err() {
                    continue;
                }
                let metadata = entry.metadata().await.map_err(|error| error.to_string())?;
                files.push((relative, entry.path(), metadata));
                if files.len() > MAX_COPY_FILES {
                    return Err(format!(
                        "The project has more than {MAX_COPY_FILES} files; the lab copy cannot be made."
                    ));
                }
            }
        }
    }
    files.sort_by(|left, right| left.0.cmp(&right.0));
    Ok(files)
}

async fn copy_project(
    project: &Path,
    target: &Path,
    limit: u64,
) -> Result<(BTreeMap<String, FileEntry>, BTreeMap<String, String>), String> {
    let files = list_files(project).await?;
    let mut total = 0u64;
    for (relative, _, metadata) in &files {
        if metadata.len() > MAX_COPY_FILE {
            return Err(format!(
                "{relative} is larger than 200 MiB and cannot be copied into the lab copy."
            ));
        }
        total += metadata.len();
        if total > limit {
            return Err(format!(
                "The project is larger than the lab copy limit ({} MiB). Raise it in Settings → Agent → Swarm.",
                limit / (1024 * 1024)
            ));
        }
    }
    tokio::fs::create_dir_all(target)
        .await
        .map_err(|error| error.to_string())?;
    let mut manifest = BTreeMap::new();
    let mut documents = BTreeMap::new();
    for (relative, source, _) in files {
        let destination = target.join(&relative);
        if let Some(parent) = destination.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|error| error.to_string())?;
        }
        let sha = copy_with_hash(&source, &destination).await?;
        let copied = tokio::fs::metadata(&destination)
            .await
            .map_err(|error| error.to_string())?;
        if super::agent_review::is_document(Path::new(&relative)) {
            if let Some(text) = small_text(&destination).await {
                documents.insert(relative.clone(), text);
            }
        }
        manifest.insert(
            relative,
            FileEntry {
                size: copied.len(),
                modified: copied.modified().ok(),
                sha,
            },
        );
    }
    // A file written again within the filesystem's timestamp resolution keeps its
    // modification time, so an edit right after the copy would look unchanged.
    // Entries that close to the end of the copy are always compared by hash.
    let finished = SystemTime::now();
    for entry in manifest.values_mut() {
        let settled = entry.modified.is_some_and(|modified| {
            finished
                .duration_since(modified)
                .is_ok_and(|age| age > RACY_TIMESTAMP_WINDOW)
        });
        if !settled {
            entry.modified = None;
        }
    }
    Ok((manifest, documents))
}

async fn remove_directory(path: &Path) {
    if tokio::fs::symlink_metadata(path)
        .await
        .is_ok_and(|info| info.is_dir() && !info.file_type().is_symlink())
    {
        let _ = tokio::fs::remove_dir_all(path).await;
    }
}

/// Removes earlier runs of this project and any run older than a week.
async fn sweep_runs(base: &Path, project_root: &Path) {
    remove_directory(project_root).await;
    let Ok(mut projects) = tokio::fs::read_dir(base).await else {
        return;
    };
    while let Ok(Some(project)) = projects.next_entry().await {
        if !project.file_type().await.is_ok_and(|kind| kind.is_dir()) {
            continue;
        }
        let Ok(mut runs) = tokio::fs::read_dir(project.path()).await else {
            continue;
        };
        while let Ok(Some(run)) = runs.next_entry().await {
            let stale = run
                .metadata()
                .await
                .ok()
                .and_then(|metadata| metadata.modified().ok())
                .and_then(|modified| modified.elapsed().ok())
                .is_some_and(|age| age > STALE_RUN);
            if stale {
                remove_directory(&run.path()).await;
            }
        }
    }
}

fn project_root(project: &tauri::State<'_, Mutex<ProjectState>>) -> Result<String, String> {
    project
        .lock()
        .map_err(|_| "Project state unavailable.")?
        .project_path
        .clone()
        .ok_or("Open a project first.".into())
}

async fn current_project(project: &tauri::State<'_, Mutex<ProjectState>>) -> Result<PathBuf, String> {
    tokio::fs::canonicalize(project_root(project)?)
        .await
        .map_err(|error| error.to_string())
}

fn active<'a>(guard: &'a mut Option<SwarmRun>, run_id: &str) -> Result<&'a mut SwarmRun, String> {
    guard
        .as_mut()
        .filter(|run| run.run_id == run_id)
        .ok_or_else(|| "This swarm run is no longer available.".to_string())
}

fn emit_message(app: &AppHandle, message: &BoardMessage) {
    let _ = app.emit("swarm-board-event", json!({ "runId": message.run_id, "message": message }));
}

fn emit_claims(app: &AppHandle, run: &SwarmRun) {
    let _ = app.emit(
        "swarm-board-event",
        json!({ "runId": run.run_id, "claims": run.board.active_claims(now_ms()) }),
    );
}

/// The lab copy directory of a worker, for `external_agent_start`.
pub async fn worker_dir(
    app: &AppHandle,
    project: &Path,
    run_id: &str,
    worker_id: &str,
) -> Result<PathBuf, String> {
    let state = app.state::<SwarmState>();
    let guard = state.0.lock().await;
    let run = guard
        .as_ref()
        .filter(|run| run.run_id == run_id && run.open)
        .ok_or("This swarm run is no longer active.")?;
    if run.project != project {
        return Err("The swarm run belongs to another project.".into());
    }
    run.workers
        .get(worker_id)
        .map(|worker| worker.dir.clone())
        .ok_or_else(|| "Unknown swarm worker.".to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SwarmOpened {
    run_id: String,
    port: u16,
    node: String,
    shim: String,
}

#[tauri::command]
pub async fn swarm_open(
    app: AppHandle,
    project: tauri::State<'_, Mutex<ProjectState>>,
    run_id: String,
    copy_limit_mb: u64,
) -> Result<SwarmOpened, String> {
    if !valid_id(&run_id) {
        return Err("Invalid swarm run id.".into());
    }
    let project = current_project(&project).await?;
    if super::agent_review::has_pending(&app, &project).await? {
        return Err("Review or reject pending Agent changes before starting a swarm.".into());
    }
    let state = app.state::<SwarmState>();
    let mut guard = state.0.lock().await;
    if guard.as_ref().is_some_and(|run| run.open) {
        return Err("A swarm run is already active. Stop it before starting another.".into());
    }
    let base = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("agent-swarm");
    let key = format!("{:x}", Sha256::digest(project.to_string_lossy().as_bytes()));
    let project_runs = base.join(&key[..32]);
    sweep_runs(&base, &project_runs).await;
    let root = project_runs.join(&run_id);
    tokio::fs::create_dir_all(&root)
        .await
        .map_err(|error| error.to_string())?;
    let shim = base.join("swarm-board-mcp.mjs");
    tokio::fs::write(&shim, SHIM)
        .await
        .map_err(|error| error.to_string())?;
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|error| format!("Could not open the swarm board: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    let (shutdown, mut stop) = tokio::sync::oneshot::channel::<()>();
    let server_app = app.clone();
    let server_run = run_id.clone();
    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = &mut stop => break,
                accepted = listener.accept() => {
                    let Ok((stream, address)) = accepted else { continue };
                    if !address.ip().is_loopback() { continue; }
                    let app = server_app.clone();
                    let run = server_run.clone();
                    tokio::spawn(async move { let _ = serve_worker(app, run, stream).await; });
                }
            }
        }
    });
    let node = super::agent_runtime::node_binary()?;
    *guard = Some(SwarmRun {
        run_id: run_id.clone(),
        project,
        root,
        open: true,
        port,
        copy_limit: copy_limit_mb.clamp(MIN_COPY_LIMIT_MB, MAX_COPY_LIMIT_MB) * 1024 * 1024,
        board: Board::new(),
        workers: HashMap::new(),
        shutdown: Some(shutdown),
    });
    Ok(SwarmOpened {
        run_id,
        port,
        node: node.to_string_lossy().into_owned(),
        shim: shim.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub async fn swarm_close(app: AppHandle, run_id: String) -> Result<(), String> {
    let state = app.state::<SwarmState>();
    let mut guard = state.0.lock().await;
    let Ok(run) = active(&mut guard, &run_id) else {
        return Ok(());
    };
    run.open = false;
    run.board.claims.clear();
    if let Some(shutdown) = run.shutdown.take() {
        let _ = shutdown.send(());
    }
    let board = serde_json::to_vec_pretty(&run.board.messages).map_err(|error| error.to_string())?;
    let _ = tokio::fs::write(run.root.join("board.json"), board).await;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostPost {
    author: String,
    kind: String,
    text: String,
    task_id: Option<String>,
    #[serde(default)]
    refs: Vec<BoardRef>,
}

#[tauri::command]
pub async fn swarm_board_post(
    app: AppHandle,
    run_id: String,
    post: HostPost,
) -> Result<BoardMessage, String> {
    let state = app.state::<SwarmState>();
    let mut guard = state.0.lock().await;
    let run = active(&mut guard, &run_id)?;
    if !run.open {
        return Err("This swarm run has ended.".into());
    }
    if !HOST_KINDS.contains(&post.kind.as_str()) {
        return Err("Unknown board message kind.".into());
    }
    if !matches!(post.author.as_str(), "coordinator" | "system") && !run.workers.contains_key(&post.author) {
        return Err("Unknown board author.".into());
    }
    let message = run.board.push(
        &run.run_id,
        &post.author,
        &post.kind,
        &post.text,
        post.task_id,
        post.refs,
    )?;
    emit_message(&app, &message);
    Ok(message)
}

#[tauri::command]
pub async fn swarm_board_read(
    app: AppHandle,
    run_id: String,
    since_seq: Option<u64>,
    limit: Option<usize>,
) -> Result<Value, String> {
    let state = app.state::<SwarmState>();
    let mut guard = state.0.lock().await;
    let run = active(&mut guard, &run_id)?;
    Ok(json!({
        "messages": run.board.read(since_seq.unwrap_or(0), None, limit.unwrap_or(MAX_MESSAGES).min(MAX_MESSAGES)),
        "claims": run.board.active_claims(now_ms()),
    }))
}

#[tauri::command]
pub async fn swarm_claim(
    app: AppHandle,
    run_id: String,
    holder: String,
    params: Value,
    release: bool,
) -> Result<ClaimResult, String> {
    let state = app.state::<SwarmState>();
    let mut guard = state.0.lock().await;
    let run = active(&mut guard, &run_id)?;
    if !run.open {
        return Err("This swarm run has ended.".into());
    }
    if holder != "coordinator" && !run.workers.contains_key(&holder) {
        return Err("Unknown claim holder.".into());
    }
    let key = claim_key(&params)?;
    let result = if release {
        let ok = run.board.release(&key, &holder);
        ClaimResult {
            ok,
            key,
            holder,
            expires_at: 0,
        }
    } else {
        run.board.claim(&key, &holder, now_ms())
    };
    emit_claims(&app, run);
    Ok(result)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedWorker {
    dir: String,
    token: String,
    port: u16,
    files: usize,
}

#[tauri::command]
pub async fn swarm_worker_prepare(
    app: AppHandle,
    run_id: String,
    worker_id: String,
) -> Result<PreparedWorker, String> {
    if !valid_id(&worker_id) || matches!(worker_id.as_str(), "coordinator" | "system") {
        return Err("Invalid swarm worker id.".into());
    }
    let state = app.state::<SwarmState>();
    let (project, target, limit, port) = {
        let mut guard = state.0.lock().await;
        let run = active(&mut guard, &run_id)?;
        if !run.open {
            return Err("This swarm run has ended.".into());
        }
        if run.workers.contains_key(&worker_id) {
            return Err("This swarm worker already exists.".into());
        }
        if run.workers.len() >= MAX_WORKERS_PER_RUN {
            return Err("This swarm run has reached its worker limit.".into());
        }
        (run.project.clone(), run.root.join(&worker_id), run.copy_limit, run.port)
    };
    // Copy outside the lock: a large project takes a while and the board must stay live.
    let copied = copy_project(&project, &target, limit).await;
    let (manifest, documents) = match copied {
        Ok(value) => value,
        Err(error) => {
            remove_directory(&target).await;
            return Err(error);
        }
    };
    let token = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let mut guard = state.0.lock().await;
    let Some(run) = guard.as_mut().filter(|run| run.run_id == run_id && run.open) else {
        remove_directory(&target).await;
        return Err("This swarm run has ended.".into());
    };
    let files = manifest.len();
    run.workers.insert(
        worker_id,
        WorkerCopy {
            dir: target.clone(),
            token: token.clone(),
            manifest,
            documents,
        },
    );
    Ok(PreparedWorker {
        dir: target.to_string_lossy().into_owned(),
        token,
        port,
        files,
    })
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum ChangeStatus {
    Added,
    Modified,
    Deleted,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum ChangeCategory {
    Document,
    Text,
    Binary,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerChange {
    path: String,
    status: ChangeStatus,
    category: ChangeCategory,
    size: Option<u64>,
    /// Content when the worker started (manuscripts) or the unchanged project file (text).
    before: Option<String>,
    after: Option<String>,
    /// The project file changed since the run started; applying is refused.
    project_changed: bool,
}

async fn project_matches(project: &Path, relative: &str, entry: Option<&FileEntry>) -> Result<bool, String> {
    let target = safe_target(project, relative).await?;
    match tokio::fs::symlink_metadata(&target).await {
        Ok(info) if info.is_file() => match entry {
            Some(entry) => Ok(info.len() == entry.size && hash_file(&target).await? == entry.sha),
            None => Ok(false),
        },
        Ok(_) => Ok(false),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(entry.is_none()),
        Err(error) => Err(error.to_string()),
    }
}

async fn worker_changes(project: &Path, worker: &WorkerCopy) -> Result<Vec<WorkerChange>, String> {
    let files = list_files(&worker.dir).await?;
    let mut seen = std::collections::BTreeSet::new();
    let mut changes = Vec::new();
    let mut budget = MAX_CHANGE_CONTENT;
    for (relative, path, metadata) in files {
        seen.insert(relative.clone());
        let entry = worker.manifest.get(&relative);
        let status = match entry {
            Some(entry)
                if entry.size == metadata.len()
                    && entry.modified.is_some()
                    && entry.modified == metadata.modified().ok() =>
            {
                continue;
            }
            Some(entry) => {
                if entry.size == metadata.len() && hash_file(&path).await? == entry.sha {
                    continue;
                }
                ChangeStatus::Modified
            }
            None => ChangeStatus::Added,
        };
        let after = small_text(&path).await;
        let document = super::agent_review::is_document(Path::new(&relative)) && after.is_some();
        let category = if document {
            ChangeCategory::Document
        } else if after.is_some() {
            ChangeCategory::Text
        } else {
            ChangeCategory::Binary
        };
        let project_changed = !project_matches(project, &relative, entry).await.unwrap_or(false);
        let before = match category {
            ChangeCategory::Document => worker.documents.get(&relative).cloned(),
            ChangeCategory::Text if !project_changed && entry.is_some() => {
                small_text(&project.join(&relative)).await
            }
            _ => None,
        };
        let length = before.as_ref().map_or(0, String::len) + after.as_ref().map_or(0, String::len);
        let (before, after) = if length <= budget {
            budget -= length;
            (before, after)
        } else {
            (None, None)
        };
        changes.push(WorkerChange {
            path: relative,
            status,
            category,
            size: Some(metadata.len()),
            before,
            after,
            project_changed,
        });
    }
    for (relative, entry) in &worker.manifest {
        if seen.contains(relative) {
            continue;
        }
        let document = worker.documents.get(relative);
        let category = if document.is_some() {
            ChangeCategory::Document
        } else {
            ChangeCategory::Binary
        };
        changes.push(WorkerChange {
            path: relative.clone(),
            status: ChangeStatus::Deleted,
            category,
            size: None,
            before: document.cloned(),
            after: None,
            project_changed: !project_matches(project, relative, Some(entry)).await.unwrap_or(false),
        });
    }
    changes.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(changes)
}

async fn worker_snapshot(app: &AppHandle, run_id: &str, worker_id: &str) -> Result<(PathBuf, WorkerCopy), String> {
    let state = app.state::<SwarmState>();
    let mut guard = state.0.lock().await;
    let run = active(&mut guard, run_id)?;
    let worker = run.workers.get(worker_id).ok_or("Unknown swarm worker.")?;
    Ok((
        run.project.clone(),
        WorkerCopy {
            dir: worker.dir.clone(),
            token: String::new(),
            manifest: worker.manifest.clone(),
            documents: worker.documents.clone(),
        },
    ))
}

#[tauri::command]
pub async fn swarm_worker_changes(
    app: AppHandle,
    run_id: String,
    worker_id: String,
) -> Result<Vec<WorkerChange>, String> {
    let (project, worker) = worker_snapshot(&app, &run_id, &worker_id).await?;
    worker_changes(&project, &worker).await
}

/// Copies one changed file from a worker's lab copy into the project, or applies its
/// deletion. Only the user triggers this, from the swarm view.
#[tauri::command]
pub async fn swarm_apply_file(
    app: AppHandle,
    project: tauri::State<'_, Mutex<ProjectState>>,
    run_id: String,
    worker_id: String,
    path: String,
) -> Result<(), String> {
    let current = current_project(&project).await?;
    let (root, worker) = worker_snapshot(&app, &run_id, &worker_id).await?;
    if root != current {
        return Err("The swarm run belongs to another project.".into());
    }
    relative_path(&path)?;
    let entry = worker.manifest.get(&path);
    if !project_matches(&current, &path, entry).await? {
        return Err("This project file changed since the swarm started. It was left unchanged.".into());
    }
    let source = safe_target(&worker.dir, &path).await?;
    let target = safe_target(&current, &path).await?;
    match tokio::fs::symlink_metadata(&source).await {
        Ok(info) if info.is_file() => {
            if info.len() > MAX_COPY_FILE {
                return Err("This file is too large to apply.".into());
            }
            if let Some(parent) = target.parent() {
                tokio::fs::create_dir_all(parent)
                    .await
                    .map_err(|error| error.to_string())?;
            }
            let temporary = target.with_file_name(format!(".glossa-swarm-{}.tmp", uuid::Uuid::new_v4()));
            if let Err(error) = copy_with_hash(&source, &temporary).await {
                let _ = tokio::fs::remove_file(&temporary).await;
                return Err(error);
            }
            if let Ok(metadata) = tokio::fs::metadata(&target).await {
                let _ = tokio::fs::set_permissions(&temporary, metadata.permissions()).await;
            }
            if let Err(error) = tokio::fs::rename(&temporary, &target).await {
                let _ = tokio::fs::remove_file(&temporary).await;
                return Err(error.to_string());
            }
        }
        Ok(_) => return Err("Only regular files can be applied.".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            if entry.is_some() && tokio::fs::try_exists(&target).await.unwrap_or(false) {
                tokio::fs::remove_file(&target)
                    .await
                    .map_err(|error| error.to_string())?;
            }
        }
        Err(error) => return Err(error.to_string()),
    }
    Ok(())
}

/// Current text of a manuscript in the main Agent review workspace.
#[tauri::command]
pub async fn swarm_review_read(
    app: AppHandle,
    project: tauri::State<'_, Mutex<ProjectState>>,
    path: String,
) -> Result<Option<String>, String> {
    let current = current_project(&project).await?;
    super::agent_review::read_proposal(&app, &current, &path).await
}

/// Writes a merged manuscript into the main Agent review workspace.
#[tauri::command]
pub async fn swarm_review_write(
    app: AppHandle,
    project: tauri::State<'_, Mutex<ProjectState>>,
    path: String,
    expected: Option<String>,
    content: Option<String>,
) -> Result<(), String> {
    let current = current_project(&project).await?;
    super::agent_review::write_proposal(&app, &current, &path, expected, content).await
}

async fn serve_worker(app: AppHandle, run_id: String, stream: TcpStream) -> Result<(), String> {
    let (reader, mut writer) = stream.into_split();
    let mut reader = BufReader::new(reader);
    let mut line = Vec::new();
    let read = tokio::time::timeout(
        Duration::from_secs(10),
        (&mut reader).take(MAX_LINE).read_until(b'\n', &mut line),
    )
    .await
    .map_err(|_| "Handshake timed out.")?
    .map_err(|error| error.to_string())?;
    if read == 0 {
        return Ok(());
    }
    let hello: Value = serde_json::from_slice(&line).map_err(|_| "Invalid handshake.")?;
    let token = hello.get("token").and_then(Value::as_str).unwrap_or_default();
    let worker_id = {
        let state = app.state::<SwarmState>();
        let guard = state.0.lock().await;
        let run = guard
            .as_ref()
            .filter(|run| run.run_id == run_id && run.open)
            .ok_or("Run ended.")?;
        run.workers
            .iter()
            .find(|(_, worker)| token_matches(&worker.token, token))
            .map(|(id, _)| id.clone())
            .ok_or("Unknown token.")?
    };
    write_line(&mut writer, &json!({ "ok": true, "workerId": worker_id })).await?;
    loop {
        line.clear();
        let read = (&mut reader)
            .take(MAX_LINE + 1)
            .read_until(b'\n', &mut line)
            .await
            .map_err(|error| error.to_string())?;
        if read == 0 || line.len() as u64 > MAX_LINE {
            return Ok(());
        }
        let Ok(request) = serde_json::from_slice::<Value>(&line) else {
            continue;
        };
        let id = request.get("id").cloned().unwrap_or(Value::Null);
        let method = request.get("method").and_then(Value::as_str).unwrap_or_default();
        let params = request.get("params").cloned().unwrap_or(Value::Null);
        let response = match handle_worker(&app, &run_id, &worker_id, method, &params).await {
            Ok(result) => json!({ "id": id, "result": result }),
            Err(error) => json!({ "id": id, "error": error }),
        };
        write_line(&mut writer, &response).await?;
    }
}

async fn write_line(writer: &mut tokio::net::tcp::OwnedWriteHalf, value: &Value) -> Result<(), String> {
    let mut bytes = serde_json::to_vec(value).map_err(|error| error.to_string())?;
    bytes.push(b'\n');
    writer.write_all(&bytes).await.map_err(|error| error.to_string())
}

async fn handle_worker(
    app: &AppHandle,
    run_id: &str,
    worker_id: &str,
    method: &str,
    params: &Value,
) -> Result<Value, String> {
    let state = app.state::<SwarmState>();
    let mut guard = state.0.lock().await;
    let run = guard
        .as_mut()
        .filter(|run| run.run_id == run_id && run.open && run.workers.contains_key(worker_id))
        .ok_or("This swarm run has ended.")?;
    match method {
        "read" => {
            let since = params.get("sinceSeq").and_then(Value::as_u64).unwrap_or(0);
            let limit = params
                .get("limit")
                .and_then(Value::as_u64)
                .map_or(50, |value| value.clamp(1, 200) as usize);
            let kinds = params.get("kinds").and_then(Value::as_array).map(|kinds| {
                kinds
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect::<Vec<_>>()
            });
            Ok(json!({
                "messages": run.board.read(since, kinds.as_deref(), limit),
                "claims": run.board.active_claims(now_ms()),
                "you": worker_id,
            }))
        }
        "post" => {
            let kind = params.get("kind").and_then(Value::as_str).unwrap_or_default();
            if !WORKER_KINDS.contains(&kind) {
                return Err(format!("kind must be one of: {}", WORKER_KINDS.join(", ")));
            }
            let text = params.get("text").and_then(Value::as_str).unwrap_or_default();
            let task_id = params
                .get("taskId")
                .and_then(Value::as_str)
                .map(str::to_string);
            let refs = params
                .get("refs")
                .cloned()
                .map(serde_json::from_value::<Vec<BoardRef>>)
                .transpose()
                .map_err(|_| "Invalid refs.")?
                .unwrap_or_default();
            let message = run.board.push(&run.run_id, worker_id, kind, text, task_id, refs)?;
            emit_message(app, &message);
            Ok(json!({ "seq": message.seq }))
        }
        "claim" | "release" => {
            let key = claim_key(params)?;
            let result = if method == "claim" {
                run.board.claim(&key, worker_id, now_ms())
            } else {
                let ok = run.board.release(&key, worker_id);
                ClaimResult {
                    ok,
                    key: key.clone(),
                    holder: worker_id.to_string(),
                    expires_at: 0,
                }
            };
            if result.ok {
                let message = run.board.push(
                    &run.run_id,
                    worker_id,
                    method,
                    &key,
                    params.get("taskId").and_then(Value::as_str).map(str::to_string),
                    Vec::new(),
                );
                if let Ok(message) = message {
                    emit_message(app, &message);
                }
            }
            emit_claims(app, run);
            serde_json::to_value(result).map_err(|error| error.to_string())
        }
        _ => Err("Unknown board method.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn board_assigns_sequence_and_filters() {
        let mut board = Board::new();
        board.push("r", "coordinator", "plan", "Plan", None, vec![]).unwrap();
        board.push("r", "w1", "finding", "Found", Some("t1".into()), vec![]).unwrap();
        board.push("r", "w2", "question", "Why?", None, vec![]).unwrap();
        let after_first = board.read(1, None, 50);
        assert_eq!(after_first.iter().map(|m| m.seq).collect::<Vec<_>>(), vec![2, 3]);
        let findings = board.read(0, Some(&["finding".to_string()]), 50);
        assert_eq!(findings.len(), 1);
        assert_eq!(findings[0].task_id.as_deref(), Some("t1"));
        assert_eq!(board.read(0, None, 1)[0].seq, 3);
        assert!(board.push("r", "w1", "progress", "   ", None, vec![]).is_err());
    }

    #[test]
    fn board_clips_long_text_and_stops_chatter_when_full() {
        let mut board = Board::new();
        let long = "x".repeat(MAX_TEXT + 100);
        let message = board.push("r", "w1", "finding", &long, None, vec![]).unwrap();
        assert!(message.text.len() <= MAX_TEXT + '…'.len_utf8());
        board.bytes = MAX_BOARD_BYTES;
        assert!(board.push("r", "w1", "progress", "more", None, vec![]).is_err());
        assert!(board.push("r", "w1", "result", "done", None, vec![]).is_ok());
    }

    #[test]
    fn claims_are_exclusive_until_released_or_expired() {
        let mut board = Board::new();
        assert!(board.claim("path:a.tex", "w1", 0).ok);
        let taken = board.claim("path:a.tex", "w2", 1);
        assert!(!taken.ok);
        assert_eq!(taken.holder, "w1");
        assert!(!board.release("path:a.tex", "w2"));
        assert!(board.release("path:a.tex", "w1"));
        assert!(board.claim("path:a.tex", "w2", 2).ok);
        assert!(board.claim("path:a.tex", "w1", 3 + CLAIM_TTL_MS).ok);
    }

    #[test]
    fn claim_keys_and_paths_are_validated() {
        assert_eq!(claim_key(&json!({ "taskId": "s1" })).unwrap(), "task:s1");
        assert_eq!(claim_key(&json!({ "path": "ch/intro.tex" })).unwrap(), "path:ch/intro.tex");
        assert_eq!(
            claim_key(&json!({ "path": "main.tex", "section": "Method" })).unwrap(),
            "section:main.tex#Method"
        );
        assert!(claim_key(&json!({})).is_err());
        for bad in ["../x.py", "/etc/passwd", "C:/x", "a\\b", ".git/config", "a/.env", "node_modules/x.js", "a//b", "a/./b"] {
            assert!(relative_path(bad).is_err(), "{bad}");
        }
        assert!(relative_path("analysis/run.py").is_ok());
        assert!(relative_path("data/results.parquet").is_ok());
    }

    #[test]
    fn tokens_compare_exactly() {
        assert!(token_matches("abc", "abc"));
        assert!(!token_matches("abc", "abd"));
        assert!(!token_matches("abc", "abcd"));
        assert!(!token_matches("", "a"));
    }

    #[tokio::test]
    async fn lab_copy_includes_code_and_data_and_detects_changes() {
        let project = tempfile::tempdir().unwrap();
        let lab = tempfile::tempdir().unwrap();
        let root = project.path();
        tokio::fs::create_dir_all(root.join("analysis")).await.unwrap();
        tokio::fs::create_dir_all(root.join(".git")).await.unwrap();
        tokio::fs::create_dir_all(root.join("node_modules/x")).await.unwrap();
        tokio::fs::write(root.join("main.tex"), "Intro").await.unwrap();
        tokio::fs::write(root.join("analysis/run.py"), "print(1)").await.unwrap();
        tokio::fs::write(root.join("analysis/data.bin"), [0u8, 1, 2]).await.unwrap();
        tokio::fs::write(root.join("old.py"), "x = 1").await.unwrap();
        tokio::fs::write(root.join(".env"), "SECRET=1").await.unwrap();
        tokio::fs::write(root.join(".git/config"), "x").await.unwrap();
        tokio::fs::write(root.join("node_modules/x/a.js"), "x").await.unwrap();

        let target = lab.path().join("w1");
        let (manifest, documents) = copy_project(root, &target, 1024 * 1024).await.unwrap();
        assert_eq!(
            manifest.keys().cloned().collect::<Vec<_>>(),
            vec!["analysis/data.bin", "analysis/run.py", "main.tex", "old.py"]
        );
        assert_eq!(documents.get("main.tex").map(String::as_str), Some("Intro"));
        assert!(!target.join(".env").exists());
        // Just copied: timestamps are too fresh to trust, so same-size edits are hashed.
        assert!(manifest.values().all(|entry| entry.modified.is_none()));

        let worker = WorkerCopy { dir: target.clone(), token: String::new(), manifest, documents };
        assert!(worker_changes(root, &worker).await.unwrap().is_empty());

        tokio::fs::write(target.join("main.tex"), "Intro revised").await.unwrap();
        tokio::fs::write(target.join("analysis/run.py"), "print(2)").await.unwrap();
        tokio::fs::write(target.join("analysis/figure.png"), [0u8, 159, 146]).await.unwrap();
        tokio::fs::remove_file(target.join("old.py")).await.unwrap();
        let changes = worker_changes(root, &worker).await.unwrap();
        let summary = changes
            .iter()
            .map(|c| (c.path.as_str(), c.status.clone(), c.category.clone()))
            .collect::<Vec<_>>();
        assert_eq!(
            summary,
            vec![
                ("analysis/figure.png", ChangeStatus::Added, ChangeCategory::Binary),
                ("analysis/run.py", ChangeStatus::Modified, ChangeCategory::Text),
                ("main.tex", ChangeStatus::Modified, ChangeCategory::Document),
                ("old.py", ChangeStatus::Deleted, ChangeCategory::Binary),
            ]
        );
        let script = changes.iter().find(|c| c.path == "analysis/run.py").unwrap();
        assert_eq!(script.before.as_deref(), Some("print(1)"));
        assert_eq!(script.after.as_deref(), Some("print(2)"));
        assert!(!script.project_changed);
        let manuscript = changes.iter().find(|c| c.path == "main.tex").unwrap();
        assert_eq!(manuscript.before.as_deref(), Some("Intro"));

        tokio::fs::write(root.join("analysis/run.py"), "print(3)").await.unwrap();
        let changes = worker_changes(root, &worker).await.unwrap();
        let script = changes.iter().find(|c| c.path == "analysis/run.py").unwrap();
        assert!(script.project_changed);
        assert_eq!(script.before, None);
    }

    #[tokio::test]
    async fn lab_copy_respects_the_size_limit() {
        let project = tempfile::tempdir().unwrap();
        let lab = tempfile::tempdir().unwrap();
        tokio::fs::write(project.path().join("data.csv"), vec![b'x'; 2048]).await.unwrap();
        let error = copy_project(project.path(), &lab.path().join("w"), 1024).await.unwrap_err();
        assert!(error.contains("lab copy limit"), "{error}");
    }
}
