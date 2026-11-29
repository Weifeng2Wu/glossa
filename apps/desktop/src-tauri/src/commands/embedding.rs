use serde_json::{json, Value};
use std::time::Duration;
use tauri::AppHandle;

const TEXT_LIMIT: usize = 32_000;
const BATCH_LIMIT: usize = 64;
const RESPONSE_LIMIT: usize = 64 * 1024 * 1024;

/// An OpenAI-compatible base URL: HTTPS, or plain HTTP on this machine (e.g. Ollama).
fn base_url(endpoint: &str) -> Result<url::Url, String> {
    let url = url::Url::parse(endpoint.trim().trim_end_matches('/')).map_err(|_| "EMBEDDING_CONFIG".to_string())?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || (url.scheme() == "http" && local))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("EMBEDDING_CONFIG".into());
    }
    Ok(url)
}

/// The credential-store scope of an endpoint's API key.
pub fn key_scope(endpoint: &str) -> Result<String, String> {
    let url = base_url(endpoint)?;
    Ok(json!(["", "embedding", url.as_str().trim_end_matches('/')]).to_string())
}

fn vectors(body: &Value, count: usize) -> Result<Vec<Vec<f32>>, String> {
    let data = body.get("data").and_then(Value::as_array).ok_or("EMBEDDING_RESPONSE")?;
    let mut out = vec![Vec::new(); count];
    for (position, item) in data.iter().enumerate() {
        let index = item.get("index").and_then(Value::as_u64).map_or(position, |index| index as usize);
        let vector = item
            .get("embedding")
            .and_then(Value::as_array)
            .ok_or("EMBEDDING_RESPONSE")?
            .iter()
            .map(|value| value.as_f64().map(|number| number as f32))
            .collect::<Option<Vec<_>>>()
            .ok_or("EMBEDDING_RESPONSE")?;
        *out.get_mut(index).ok_or("EMBEDDING_RESPONSE")? = vector;
    }
    if out.iter().any(Vec::is_empty) {
        return Err("EMBEDDING_RESPONSE".into());
    }
    Ok(out)
}

/// Embeds texts with the user's configured OpenAI-compatible `/embeddings` endpoint. The API
/// key, if any, comes from the credential store; nothing is sent unless the user set it up.
#[tauri::command]
pub async fn embedding_request(
    app: AppHandle,
    endpoint: String,
    model: String,
    texts: Vec<String>,
) -> Result<Vec<Vec<f32>>, String> {
    if texts.is_empty() || texts.len() > BATCH_LIMIT || texts.iter().any(|text| text.is_empty() || text.len() > TEXT_LIMIT) {
        return Err("EMBEDDING_INPUT".into());
    }
    let model = model.trim();
    if model.is_empty() || model.len() > 200 || model.chars().any(char::is_control) {
        return Err("EMBEDDING_CONFIG".into());
    }
    let mut url = base_url(&endpoint)?;
    let path = format!("{}/embeddings", url.path().trim_end_matches('/'));
    url.set_path(&path);
    let key = super::agent_credentials::agent_api_key_read(app, key_scope(&endpoint)?)
        .await
        .map_err(|_| "EMBEDDING_KEY".to_string())?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .user_agent(concat!("Glossa/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "EMBEDDING_FAILED".to_string())?;
    let mut request = client.post(url).json(&json!({ "model": model, "input": texts }));
    if let Some(key) = key {
        request = request.bearer_auth(key);
    }
    let mut response = request.send().await.map_err(|_| "EMBEDDING_UNREACHABLE".to_string())?;
    match response.status().as_u16() {
        200 => {}
        401 | 403 => return Err("EMBEDDING_KEY".into()),
        429 => return Err("EMBEDDING_BUSY".into()),
        _ => return Err("EMBEDDING_FAILED".into()),
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "EMBEDDING_FAILED".to_string())? {
        if body.len() + chunk.len() > RESPONSE_LIMIT {
            return Err("EMBEDDING_RESPONSE".into());
        }
        body.extend_from_slice(&chunk);
    }
    let body: Value = serde_json::from_slice(&body).map_err(|_| "EMBEDDING_RESPONSE".to_string())?;
    vectors(&body, texts.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoints_are_restricted() {
        assert!(key_scope("https://api.openai.com/v1/").unwrap().contains("https://api.openai.com/v1"));
        assert!(base_url("http://localhost:11434/v1").is_ok());
        for bad in ["http://remote.example/v1", "file:///x", "https://u:p@x.org", "https://x.org?k=1"] {
            assert!(base_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn vectors_follow_their_index() {
        let body = json!({ "data": [
            { "index": 1, "embedding": [0.5, 1.0] },
            { "index": 0, "embedding": [0.25, 0.0] }
        ]});
        assert_eq!(vectors(&body, 2).unwrap(), vec![vec![0.25, 0.0], vec![0.5, 1.0]]);
        assert!(vectors(&json!({ "data": [{ "embedding": [1.0] }] }), 2).is_err());
        assert!(vectors(&json!({ "error": "x" }), 1).is_err());
    }
}
