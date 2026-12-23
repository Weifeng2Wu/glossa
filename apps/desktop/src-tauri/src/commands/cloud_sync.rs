use serde_json::{json, Value};
use std::{process::Stdio, sync::Mutex, time::Duration};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::Command,
};

use super::fs::ProjectState;

#[derive(Default)]
pub struct CloudSyncState {
    access: tokio::sync::Mutex<()>,
}

fn validate_worker_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() || trimmed.len() > 512 {
        return Err("SYNC_CONFIG".into());
    }
    let url = url::Url::parse(trimmed).map_err(|_| "SYNC_CONFIG")?;
    let is_local = url.scheme() == "http"
        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if (url.scheme() != "https" && !is_local)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("SYNC_CONFIG".into());
    }
    Ok(url.as_str().trim_end_matches('/').to_owned())
}

fn token_scope(worker_url: &str) -> String {
    json!(["", "cloud-sync-token", worker_url]).to_string()
}

fn passphrase_scope(worker_url: &str) -> String {
    json!(["", "cloud-sync-passphrase", worker_url]).to_string()
}

#[tauri::command]
pub async fn cloud_sync_request(
    app: AppHandle,
    state: tauri::State<'_, CloudSyncState>,
    project: tauri::State<'_, Mutex<ProjectState>>,
    mut request: Value,
) -> Result<Value, String> {
    let operation = request
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    if !matches!(
        operation.as_str(),
        "test"
            | "sync_settings"
            | "sync_project"
            | "sync_all"
            | "list_projects"
            | "download_project"
    ) {
        return Err("SYNC_CONFIG".into());
    }
    let _guard = state.access.try_lock().map_err(|_| "SYNC_BUSY")?;

    let raw_url = request
        .get("workerUrl")
        .and_then(Value::as_str)
        .ok_or("SYNC_CONFIG")?;
    let worker_url = validate_worker_url(raw_url)?;
    request["workerUrl"] = json!(worker_url);

    // Load credentials from the local credential store rather than trusting frontend IPC payloads.
    if let Ok(Some(token)) =
        super::agent_credentials::agent_api_key_read(app.clone(), token_scope(&worker_url)).await
    {
        request["token"] = json!(token);
    }
    if let Ok(Some(passphrase)) =
        super::agent_credentials::agent_api_key_read(app.clone(), passphrase_scope(&worker_url))
            .await
    {
        request["passphrase"] = json!(passphrase);
    }

    if matches!(
        operation.as_str(),
        "sync_project" | "sync_all" | "list_projects"
    ) && request.get("projectPath").is_some_and(Value::is_string)
    {
        let expected = request
            .get("projectPath")
            .and_then(Value::as_str)
            .ok_or("SYNC_PROJECT")?;
        let active = project
            .lock()
            .map_err(|_| "SYNC_PROJECT")?
            .project_path
            .clone()
            .ok_or("SYNC_PROJECT")?;
        let root = tokio::fs::canonicalize(expected)
            .await
            .map_err(|_| "SYNC_PROJECT")?;
        if root
            != tokio::fs::canonicalize(active)
                .await
                .map_err(|_| "SYNC_PROJECT")?
        {
            return Err("SYNC_PROJECT".into());
        }
        request["projectPath"] = json!(root.to_string_lossy());
    }

    if operation == "download_project" {
        // The user picks the parent folder here, so the page never supplies a path to write to.
        let start = match request.get("defaultDirectory").and_then(Value::as_str) {
            Some(directory) => tokio::fs::metadata(directory)
                .await
                .is_ok_and(|metadata| metadata.is_dir())
                .then(|| std::path::PathBuf::from(directory)),
            None => None,
        };
        let dialog_app = app.clone();
        let destination = tauri::async_runtime::spawn_blocking(move || {
            let dialog = dialog_app.dialog().file();
            match start {
                Some(directory) => dialog.set_directory(directory),
                None => dialog,
            }
            .blocking_pick_folder()
        })
        .await
        .map_err(|_| "SYNC_LOCAL")?;
        let Some(destination) = destination else {
            return Ok(Value::Null);
        };
        request["destination"] = json!(destination
            .into_path()
            .map_err(|_| "SYNC_LOCAL")?
            .to_string_lossy());
    }

    let directory = app.path().app_data_dir().map_err(|_| "SYNC_LOCAL")?;
    let runtime = directory.join("cloud-sync-runtime");
    tokio::fs::create_dir_all(&runtime)
        .await
        .map_err(|_| "SYNC_LOCAL")?;
    for (name, source) in [
        (
            "cloud-sync.mjs",
            include_str!("../../../../../packages/academic-agent/src/cloud-sync.mjs"),
        ),
        (
            "storage.mjs",
            include_str!("../../../../../packages/academic-agent/src/storage.mjs"),
        ),
    ] {
        tokio::fs::write(runtime.join(name), source)
            .await
            .map_err(|_| "SYNC_LOCAL")?;
    }

    let bytes = serde_json::to_vec(&request).map_err(|_| "SYNC_CONFIG")?;
    if bytes.len() > 64 * 1024 {
        return Err("SYNC_CONFIG".into());
    }
    let database = super::storage::database_path(&app)
        .await
        .map_err(|_| "SYNC_LOCAL")?;
    let mut command = Command::new(super::agent_runtime::node_binary()?);
    #[cfg(target_os = "windows")]
    command.creation_flags(0x08000000);
    let mut child = command
        .arg(runtime.join("cloud-sync.mjs"))
        .arg(database)
        .env("NODE_USE_ENV_PROXY", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| "SYNC_RUNTIME")?;

    let mut stdin = child.stdin.take().ok_or("SYNC_RUNTIME")?;
    let mut stdout_pipe = child.stdout.take().ok_or("SYNC_RUNTIME")?;
    let stderr_pipe = child.stderr.take().ok_or("SYNC_RUNTIME")?;

    tokio::time::timeout(Duration::from_secs(30), stdin.write_all(&bytes))
        .await
        .map_err(|_| "SYNC_TIMEOUT")?
        .map_err(|_| "SYNC_RUNTIME")?;
    drop(stdin);

    let app_for_events = app.clone();
    let stderr_task = tokio::spawn(async move {
        let mut lines = BufReader::new(stderr_pipe).lines();
        let mut errors = Vec::new();
        while let Ok(Some(line)) = lines.next_line().await {
            if let Some(json_str) = line.strip_prefix("SYNC_PROGRESS:") {
                if let Ok(payload) = serde_json::from_str::<Value>(json_str) {
                    let _ = app_for_events.emit("cloud-sync-progress", payload);
                }
            } else if !line.trim().is_empty() {
                errors.push(line);
            }
        }
        errors
    });

    let stdout_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        stdout_pipe.read_to_end(&mut buf).await.map(|_| buf)
    });

    let status = tokio::time::timeout(Duration::from_secs(600), child.wait())
        .await
        .map_err(|_| "SYNC_TIMEOUT")?
        .map_err(|_| "SYNC_RUNTIME")?;
    let stderr_lines = stderr_task.await.unwrap_or_default();
    let stdout_bytes = stdout_task
        .await
        .map_err(|_| "SYNC_RUNTIME")?
        .map_err(|_| "SYNC_RUNTIME")?;

    if !status.success() {
        return Err(stderr_lines
            .iter()
            .find(|line| line.starts_with("SYNC_") && line.len() <= 200)
            .cloned()
            .unwrap_or_else(|| "SYNC_FAILED".to_owned()));
    }
    serde_json::from_slice(&stdout_bytes).map_err(|_| "SYNC_RESPONSE".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_worker_urls_strictly() {
        assert_eq!(
            validate_worker_url("https://glossa-sync.example.workers.dev/").unwrap(),
            "https://glossa-sync.example.workers.dev"
        );
        assert_eq!(
            validate_worker_url("http://127.0.0.1:8787").unwrap(),
            "http://127.0.0.1:8787"
        );
        assert!(validate_worker_url("http://remote.example.com").is_err());
        assert!(validate_worker_url("https://user:pass@example.com").is_err());
        assert!(validate_worker_url("https://example.com?foo=bar").is_err());
    }
}
