use std::time::Duration;

const TEXT_LIMIT: usize = 60_000;
const RESPONSE_LIMIT: usize = 4 * 1024 * 1024;

/// The `/v2/check` endpoint of a LanguageTool server the user configured. Only HTTPS, or
/// plain HTTP on this machine, without credentials, query or fragment.
fn check_url(endpoint: &str) -> Result<url::Url, String> {
    let base = url::Url::parse(endpoint.trim().trim_end_matches('/'))
        .map_err(|_| "GRAMMAR_CONFIG".to_string())?;
    let local = matches!(base.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(base.scheme() == "https" || (base.scheme() == "http" && local))
        || !base.username().is_empty()
        || base.password().is_some()
        || base.query().is_some()
        || base.fragment().is_some()
    {
        return Err("GRAMMAR_CONFIG".into());
    }
    let path = base.path().trim_end_matches('/');
    let path = if path.ends_with("/v2") { format!("{path}/check") } else { format!("{path}/v2/check") };
    let mut url = base;
    url.set_path(&path);
    Ok(url)
}

fn valid_language(language: &str) -> bool {
    language == "auto"
        || ((2..=12).contains(&language.len())
            && language.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-'))
}

/// Sends plain text to the user's LanguageTool server and returns its raw JSON response.
/// Nothing is sent unless the user configured a server; the app never picks one itself.
#[tauri::command]
pub async fn grammar_check(endpoint: String, language: String, text: String) -> Result<String, String> {
    if text.trim().is_empty() || text.len() > TEXT_LIMIT {
        return Err("GRAMMAR_TOO_LONG".into());
    }
    if !valid_language(&language) {
        return Err("GRAMMAR_CONFIG".into());
    }
    let url = check_url(&endpoint)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .user_agent(concat!("Glossa/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "GRAMMAR_FAILED".to_string())?;
    let body = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("language", &language)
        .append_pair("text", &text)
        .finish();
    let mut response = client
        .post(url)
        .header(reqwest::header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|_| "GRAMMAR_UNREACHABLE".to_string())?;
    if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err("GRAMMAR_RATE_LIMITED".into());
    }
    if !response.status().is_success() {
        return Err("GRAMMAR_FAILED".into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "GRAMMAR_FAILED".to_string())? {
        if body.len() + chunk.len() > RESPONSE_LIMIT {
            return Err("GRAMMAR_FAILED".into());
        }
        body.extend_from_slice(&chunk);
    }
    String::from_utf8(body).map_err(|_| "GRAMMAR_FAILED".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoints_are_restricted_and_normalised() {
        assert_eq!(
            check_url("https://api.languagetool.org").unwrap().as_str(),
            "https://api.languagetool.org/v2/check"
        );
        assert_eq!(
            check_url("http://localhost:8081/v2/").unwrap().as_str(),
            "http://localhost:8081/v2/check"
        );
        for endpoint in [
            "http://remote.example",
            "file:///etc/passwd",
            "https://user:secret@example.com",
            "https://example.com?key=1",
            "not a url",
        ] {
            assert!(check_url(endpoint).is_err(), "{endpoint}");
        }
    }

    #[test]
    fn languages_are_codes() {
        assert!(valid_language("auto") && valid_language("en-US"));
        assert!(!valid_language("en&x=1") && !valid_language(""));
    }
}
