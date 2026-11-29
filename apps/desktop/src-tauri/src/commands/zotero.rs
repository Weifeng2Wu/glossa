use serde::Serialize;
use std::time::Duration;
use tauri::AppHandle;

/// Where the user's Zotero Web API key is kept in the credential store.
pub const KEY_SCOPE: &str = r#"["","zotero",""]"#;
const RESPONSE_LIMIT: usize = 16 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoteroPage {
    pub body: String,
    /// The library version this page reflects (`Last-Modified-Version`).
    pub version: Option<u64>,
    /// Items matching the request in all pages (`Total-Results`).
    pub total: Option<u64>,
}

/// Top-level items of a user library or one collection, changed since `since`, 100 at a time.
fn items_url(user_id: &str, collection: Option<&str>, since: u64, start: u32) -> Result<url::Url, String> {
    if user_id.is_empty() || user_id.len() > 12 || !user_id.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err("ZOTERO_CONFIG".into());
    }
    let base = match collection.filter(|key| !key.is_empty()) {
        Some(key) if key.len() == 8 && key.bytes().all(|byte| byte.is_ascii_alphanumeric()) => {
            format!("https://api.zotero.org/users/{user_id}/collections/{key}/items/top")
        }
        Some(_) => return Err("ZOTERO_CONFIG".into()),
        None => format!("https://api.zotero.org/users/{user_id}/items/top"),
    };
    url::Url::parse_with_params(
        &base,
        &[
            ("format", "json"),
            ("include", "data,csljson"),
            ("itemType", "-attachment"),
            ("limit", "100"),
            ("since", &since.to_string()),
            ("start", &start.to_string()),
        ],
    )
    .map_err(|error| error.to_string())
}

/// Reads one page of the user's Zotero library with the API key from the credential store.
#[tauri::command]
pub async fn zotero_items(
    app: AppHandle,
    user_id: String,
    collection: Option<String>,
    since: u64,
    start: u32,
) -> Result<ZoteroPage, String> {
    let url = items_url(user_id.trim(), collection.as_deref().map(str::trim), since, start)?;
    let key = super::agent_credentials::agent_api_key_read(app, KEY_SCOPE.into())
        .await
        .map_err(|_| "ZOTERO_KEY".to_string())?
        .ok_or("ZOTERO_KEY")?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .user_agent(concat!("Glossa/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "ZOTERO_FAILED".to_string())?;
    let mut response = client
        .get(url)
        .header("Zotero-API-Version", "3")
        .header("Zotero-API-Key", key)
        .send()
        .await
        .map_err(|_| "ZOTERO_UNREACHABLE".to_string())?;
    match response.status().as_u16() {
        200 => {}
        403 => return Err("ZOTERO_FORBIDDEN".into()),
        404 => return Err("ZOTERO_NOT_FOUND".into()),
        429 | 503 => return Err("ZOTERO_BUSY".into()),
        _ => return Err("ZOTERO_FAILED".into()),
    }
    let header = |name: &str| {
        response
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<u64>().ok())
    };
    let (version, total) = (header("Last-Modified-Version"), header("Total-Results"));
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "ZOTERO_FAILED".to_string())? {
        if body.len() + chunk.len() > RESPONSE_LIMIT {
            return Err("ZOTERO_FAILED".into());
        }
        body.extend_from_slice(&chunk);
    }
    let body = String::from_utf8(body).map_err(|_| "ZOTERO_FAILED".to_string())?;
    Ok(ZoteroPage { body, version, total })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn urls_are_fixed_and_inputs_validated() {
        let url = items_url("12345", None, 7, 100).unwrap();
        assert_eq!(url.host_str(), Some("api.zotero.org"));
        assert_eq!(url.path(), "/users/12345/items/top");
        assert!(url.query().unwrap().contains("since=7&start=100"));
        let collection = items_url("1", Some("ABCD1234"), 0, 0).unwrap();
        assert_eq!(collection.path(), "/users/1/collections/ABCD1234/items/top");
        assert!(items_url("12a", None, 0, 0).is_err());
        assert!(items_url("1", Some("../x"), 0, 0).is_err());
        assert!(items_url("1", Some(""), 0, 0).unwrap().path().ends_with("/users/1/items/top"));
    }
}
