use super::fs::ProjectState;
use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

const PAPERS_DIRECTORY: &str = "papers";
const PDF_LIMIT: u64 = 128 * 1024 * 1024;
const RESPONSE_LIMIT: usize = 4 * 1024 * 1024;
const IMPORT_LIMIT: u64 = 32 * 1024 * 1024;
const IMPORT_EXTENSIONS: [&str; 5] = ["bib", "ris", "json", "nbib", "txt"];
const LOOKUP_HOSTS: [&str; 5] = [
    "api.crossref.org",
    "export.arxiv.org",
    "api.openalex.org",
    "api.semanticscholar.org",
    "eutils.ncbi.nlm.nih.gov",
];
/// Fields requested from OpenAlex; everything the library reads and nothing more.
const OPENALEX_FIELDS: &str = "id,doi,title,display_name,publication_year,type,authorships,primary_location,biblio,ids,cited_by_count,is_retracted,referenced_works_count";
/// Extended OpenAlex fields for interactive literature discovery (abstracts, OA PDF links, topics).
const OPENALEX_DISCOVER_FIELDS: &str = "id,doi,title,display_name,publication_year,publication_date,type,authorships,primary_location,best_oa_location,open_access,biblio,ids,cited_by_count,is_retracted,abstract_inverted_index,primary_topic";
/// Semantic Scholar fields for interactive literature discovery.
const SEMANTIC_SCHOLAR_DISCOVER_FIELDS: &str = "paperId,title,abstract,authors,year,venue,publicationVenue,citationCount,openAccessPdf,externalIds,journal,publicationTypes,publicationDate,fieldsOfStudy";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedPaper {
    pub relative_path: String,
}

pub(crate) fn project_relative(path: &Path) -> String {
    path.components()
        .map(|part| part.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

/// A file-system-safe name: letters, digits, `-`, `_` and `.`, at most 80 characters.
pub(crate) fn safe_name(name: &str, fallback: &str) -> String {
    let name: String = name
        .chars()
        .map(|character| {
            if character.is_alphanumeric() || matches!(character, '-' | '_' | '.') {
                character
            } else {
                '-'
            }
        })
        .take(80)
        .collect();
    let name = name.trim_matches(|character| character == '-' || character == '.');
    if name.is_empty() {
        fallback.into()
    } else {
        name.into()
    }
}

fn safe_stem(source: &Path) -> String {
    safe_name(
        source
            .file_stem()
            .and_then(|stem| stem.to_str())
            .unwrap_or_default(),
        "paper",
    )
}

/// Copies a user-selected PDF into `papers/`; PDFs already in the project stay in place.
fn import_pdf(project: &str, expected_project: &str, source: &str) -> Result<ImportedPaper, String> {
    use std::io::{Read, Write};
    let root = std::fs::canonicalize(project).map_err(|error| error.to_string())?;
    if root != std::fs::canonicalize(expected_project).map_err(|error| error.to_string())? {
        return Err("LIBRARY_PROJECT_CHANGED".into());
    }
    let source =
        std::fs::canonicalize(source).map_err(|_| "LIBRARY_SOURCE_UNAVAILABLE".to_string())?;
    let metadata = std::fs::metadata(&source).map_err(|error| error.to_string())?;
    if !metadata.is_file()
        || metadata.len() > PDF_LIMIT
        || !source
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("pdf"))
    {
        return Err("LIBRARY_INVALID_PDF".into());
    }
    let mut input = std::fs::File::open(&source).map_err(|error| error.to_string())?;
    let mut magic = [0u8; 5];
    if input.read_exact(&mut magic).is_err() || &magic != b"%PDF-" {
        return Err("LIBRARY_INVALID_PDF".into());
    }
    if let Ok(relative) = source.strip_prefix(&root) {
        return Ok(ImportedPaper {
            relative_path: project_relative(relative),
        });
    }

    let directory = root.join(PAPERS_DIRECTORY);
    match std::fs::symlink_metadata(&directory) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => {
            return Err("LIBRARY_UNSAFE_DIRECTORY".into());
        }
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            std::fs::create_dir(&directory).map_err(|error| error.to_string())?;
        }
        Err(error) => return Err(error.to_string()),
    }
    let stem = safe_stem(&source);
    for index in 0..1000 {
        let filename = if index == 0 {
            format!("{stem}.pdf")
        } else {
            format!("{stem}-{index}.pdf")
        };
        let target = directory.join(&filename);
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
        {
            Ok(mut output) => {
                let copied = output
                    .write_all(&magic)
                    .and_then(|_| std::io::copy(&mut (&mut input).take(PDF_LIMIT), &mut output))
                    .and_then(|_| output.sync_all());
                if let Err(error) = copied {
                    let _ = std::fs::remove_file(&target);
                    return Err(error.to_string());
                }
                return Ok(ImportedPaper {
                    relative_path: format!("{PAPERS_DIRECTORY}/{filename}"),
                });
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.to_string()),
        }
    }
    Err("LIBRARY_NAME_UNAVAILABLE".into())
}

#[tauri::command]
pub async fn library_import_pdf(
    state: tauri::State<'_, Mutex<ProjectState>>,
    source_path: String,
    expected_project: String,
) -> Result<ImportedPaper, String> {
    let project = state
        .lock()
        .map_err(|error| error.to_string())?
        .project_path
        .clone()
        .ok_or_else(|| "No project open".to_string())?;
    tokio::task::spawn_blocking(move || import_pdf(&project, &expected_project, &source_path))
        .await
        .map_err(|error| error.to_string())?
}

fn openalex(params: &[(&str, &str)]) -> Result<url::Url, url::ParseError> {
    let mut all = vec![("select", OPENALEX_FIELDS)];
    all.extend_from_slice(params);
    url::Url::parse_with_params("https://api.openalex.org/works", &all)
}

/// An OpenAlex work id such as `W2741809807`.
fn openalex_id(query: &str) -> Result<&str, String> {
    let valid = query.len() <= 20
        && query.starts_with('W')
        && query.len() > 1
        && query[1..].bytes().all(|byte| byte.is_ascii_digit());
    if valid { Ok(query) } else { Err("LIBRARY_INVALID_QUERY".into()) }
}

/// A Semantic Scholar paper id such as `DOI:10.1/x`, `arXiv:1706.03762` or `PMID:123`.
fn semantic_scholar_id(query: &str) -> Result<&str, String> {
    let valid = ["DOI:", "arXiv:", "PMID:"].iter().any(|prefix| {
        query.strip_prefix(prefix).is_some_and(|rest| !rest.is_empty() && !rest.contains(char::is_whitespace))
    });
    if valid { Ok(query) } else { Err("LIBRARY_INVALID_QUERY".into()) }
}

fn semantic_scholar_paper(id: &str, tail: &[&str], fields: &str, limit: Option<&str>) -> Result<url::Url, String> {
    let mut url = url::Url::parse("https://api.semanticscholar.org/graph/v1/paper")
        .map_err(|error| error.to_string())?;
    {
        let mut segments = url.path_segments_mut().map_err(|_| "LIBRARY_INVALID_QUERY".to_string())?;
        segments.push(semantic_scholar_id(id)?);
        segments.extend(tail);
    }
    url.query_pairs_mut().append_pair("fields", fields);
    if let Some(limit) = limit {
        url.query_pairs_mut().append_pair("limit", limit);
    }
    Ok(url)
}

/// A DOI that cannot break out of an OpenAlex filter value.
fn filter_doi(doi: &str) -> Result<&str, String> {
    let doi = doi.trim();
    if doi.starts_with("10.") && !doi.contains([',', '|', ' ']) {
        Ok(doi)
    } else {
        Err("LIBRARY_INVALID_QUERY".into())
    }
}

/// Builds the request for a fixed public metadata service; callers never supply a URL.
fn lookup_url(source: &str, query: &str) -> Result<url::Url, String> {
    let query = query.trim();
    // Batched DOI lists are the only long queries.
    let limit = if source == "openalex-dois" { 4096 } else { 512 };
    if query.is_empty() || query.len() > limit || query.chars().any(char::is_control) {
        return Err("LIBRARY_INVALID_QUERY".into());
    }
    let url = match source {
        "crossref-doi" => {
            let mut url = url::Url::parse("https://api.crossref.org/works")
                .map_err(|error| error.to_string())?;
            url.path_segments_mut()
                .map_err(|_| "LIBRARY_INVALID_QUERY".to_string())?
                .push(query);
            Ok(url)
        }
        "crossref-title" => url::Url::parse_with_params(
            "https://api.crossref.org/works",
            &[("query.bibliographic", query), ("rows", "5")],
        ),
        "arxiv-id" => url::Url::parse_with_params(
            "https://export.arxiv.org/api/query",
            &[("id_list", query), ("max_results", "1")],
        ),
        "arxiv-title" => {
            let phrase = format!("ti:\"{}\"", query.replace('"', " "));
            url::Url::parse_with_params(
                "https://export.arxiv.org/api/query",
                &[("search_query", phrase.as_str()), ("max_results", "5")],
            )
        }
        // An arXiv search expression, such as `cat:cs.CL AND abs:retrieval`, newest first.
        "arxiv-recent" => url::Url::parse_with_params(
            "https://export.arxiv.org/api/query",
            &[
                ("search_query", query),
                ("sortBy", "submittedDate"),
                ("sortOrder", "descending"),
                ("max_results", "25"),
            ],
        ),
        "openalex-doi" => {
            let filter = format!("doi:{}", filter_doi(query)?);
            openalex(&[("filter", filter.as_str()), ("per-page", "1")])
        }
        // Up to 50 DOIs joined by `|`, for citation counts and retraction status.
        "openalex-dois" => {
            let dois = query.split('|').map(filter_doi).collect::<Result<Vec<_>, _>>()?;
            if dois.len() > 50 {
                return Err("LIBRARY_INVALID_QUERY".into());
            }
            let filter = format!("doi:{}", dois.join("|"));
            openalex(&[("filter", filter.as_str()), ("per-page", "50")])
        }
        "openalex-title" => openalex(&[("search", query), ("per-page", "5")]),
        "openalex-recent" => openalex(&[
            ("search", query),
            ("sort", "publication_date:desc"),
            ("per-page", "25"),
        ]),
        "openalex-references" => {
            let filter = format!("cited_by:{}", openalex_id(query)?);
            openalex(&[("filter", filter.as_str()), ("per-page", "50")])
        }
        "openalex-citations" => {
            let filter = format!("cites:{}", openalex_id(query)?);
            openalex(&[
                ("filter", filter.as_str()),
                ("sort", "cited_by_count:desc"),
                ("per-page", "50"),
            ])
        }
        "openalex-sources" => url::Url::parse_with_params(
            "https://api.openalex.org/sources",
            &[
                ("search", query),
                ("per-page", "5"),
                ("select", "id,display_name,abbreviated_title,type"),
            ],
        ),
        "semanticscholar-title" => url::Url::parse_with_params(
            "https://api.semanticscholar.org/graph/v1/paper/search",
            &[
                ("query", query),
                ("limit", "5"),
                ("fields", "title,authors,year,venue,externalIds,journal,publicationTypes"),
            ],
        ),
        // One paper, with where it was finally published.
        "semanticscholar-paper" => {
            return semantic_scholar_paper(
                query,
                &[],
                "title,authors,year,venue,externalIds,journal,publicationTypes",
                None,
            )
        }
        // Papers citing this one, with the sentences that cite it.
        "semanticscholar-citations" => {
            return semantic_scholar_paper(
                query,
                &["citations"],
                "contexts,intents,title,year,authors,venue,externalIds",
                Some("100"),
            )
        }
        "pubmed-id" => {
            if query.len() > 12 || !query.bytes().all(|byte| byte.is_ascii_digit()) {
                return Err("LIBRARY_INVALID_QUERY".into());
            }
            url::Url::parse_with_params(
                "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi",
                &[("db", "pubmed"), ("id", query), ("retmode", "json")],
            )
        }
        _ => return Err("LIBRARY_INVALID_QUERY".into()),
    };
    url.map_err(|error| error.to_string())
}

fn trusted_lookup_url(url: &url::Url) -> bool {
    url.scheme() == "https"
        && url
            .host_str()
            .is_some_and(|host| LOOKUP_HOSTS.contains(&host))
}

pub const OPENALEX_KEY_SCOPE: &str = r#"["","openalex",""]"#;
pub const SEMANTIC_SCHOLAR_KEY_SCOPE: &str = r#"["","semanticscholar",""]"#;

async fn fetch_trusted_text(app: tauri::AppHandle, mut url: url::Url) -> Result<String, String> {
    let mut s2_key: Option<String> = None;
    match url.host_str() {
        Some("api.openalex.org") => {
            if let Ok(Some(key)) =
                super::agent_credentials::agent_api_key_read(app, OPENALEX_KEY_SCOPE.into()).await
            {
                let trimmed = key.trim();
                if !trimmed.is_empty() {
                    url.query_pairs_mut().append_pair("api_key", trimmed);
                }
            }
        }
        Some("api.semanticscholar.org") => {
            if let Ok(Some(key)) = super::agent_credentials::agent_api_key_read(
                app,
                SEMANTIC_SCHOLAR_KEY_SCOPE.into(),
            )
            .await
            {
                let trimmed = key.trim();
                if !trimmed.is_empty() {
                    s2_key = Some(trimmed.to_string());
                }
            }
        }
        _ => {}
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent(concat!("Glossa/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 3 && trusted_lookup_url(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("Metadata lookup left the trusted hosts.")
            }
        }))
        .build()
        .map_err(|_| "LIBRARY_LOOKUP_FAILED".to_string())?;
    let mut request = client.get(url);
    if let Some(key) = s2_key {
        request = request.header("x-api-key", key);
    }
    let mut response = request
        .send()
        .await
        .map_err(|_| "LIBRARY_LOOKUP_FAILED".to_string())?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err("LIBRARY_NOT_FOUND".into());
    }
    if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err("LIBRARY_RATE_LIMITED".into());
    }
    if !response.status().is_success() {
        return Err("LIBRARY_LOOKUP_FAILED".into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "LIBRARY_LOOKUP_FAILED".to_string())?
    {
        if body.len() + chunk.len() > RESPONSE_LIMIT {
            return Err("LIBRARY_LOOKUP_FAILED".into());
        }
        body.extend_from_slice(&chunk);
    }
    String::from_utf8(body).map_err(|_| "LIBRARY_LOOKUP_FAILED".to_string())
}

/// Fetches bibliographic metadata from a fixed public service and returns the raw response body.
#[tauri::command]
pub async fn library_lookup(
    app: tauri::AppHandle,
    source: String,
    query: String,
) -> Result<String, String> {
    let url = lookup_url(&source, &query)?;
    fetch_trusted_text(app, url).await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoverQuery {
    /// One of `"arxiv"`, `"openalex"`, or `"semanticscholar"`.
    pub source: String,
    #[serde(default)]
    pub query: String,
    #[serde(default)]
    pub categories: Vec<String>,
    #[serde(default)]
    pub exclude_categories: Vec<String>,
    #[serde(default)]
    pub venues: Vec<String>,
    pub year_from: Option<u16>,
    pub year_to: Option<u16>,
    #[serde(default)]
    pub sort: String,
    #[serde(default)]
    pub open_access_only: bool,
    #[serde(default)]
    pub offset: u32,
    #[serde(default)]
    pub limit: u32,
}

fn valid_arxiv_cat(cat: &str) -> bool {
    !cat.is_empty()
        && cat.len() <= 32
        && cat
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_'))
}

fn valid_openalex_taxonomy(id: &str) -> Option<(&'static str, &str)> {
    let (prefix, filter_key) = if let Some(rest) = id.strip_prefix("fields/") {
        (rest, "primary_topic.field.id")
    } else if let Some(rest) = id.strip_prefix("domains/") {
        (rest, "primary_topic.domain.id")
    } else if let Some(rest) = id.strip_prefix("subfields/") {
        (rest, "primary_topic.subfield.id")
    } else {
        return None;
    };
    if !prefix.is_empty() && prefix.len() <= 12 && prefix.bytes().all(|b| b.is_ascii_digit()) {
        Some((filter_key, id))
    } else {
        None
    }
}

fn valid_openalex_source_id(id: &str) -> bool {
    id.len() > 1
        && id.len() <= 20
        && id.starts_with('S')
        && id[1..].bytes().all(|byte| byte.is_ascii_digit())
}

fn valid_venue_label(venue: &str) -> bool {
    let trimmed = venue.trim();
    !trimmed.is_empty()
        && trimmed.len() <= 80
        && !trimmed.chars().any(char::is_control)
        && !trimmed.contains([',', '|'])
}

fn has_arxiv_field(text: &str) -> bool {
    for prefix in ["ti:", "au:", "abs:", "co:", "jr:", "cat:", "rn:", "id:", "all:"] {
        if text.to_ascii_lowercase().contains(prefix) {
            return true;
        }
    }
    false
}

fn build_arxiv_search_query(request: &DiscoverQuery) -> Result<String, String> {
    let query = request.query.trim();
    if query.len() > 512 || query.chars().any(char::is_control) {
        return Err("LIBRARY_INVALID_QUERY".into());
    }
    let mut parts: Vec<String> = Vec::new();
    let cats: Vec<&str> = request
        .categories
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if cats.len() > 16 || cats.iter().any(|c| !valid_arxiv_cat(c)) {
        return Err("LIBRARY_INVALID_QUERY".into());
    }
    if !cats.is_empty() {
        let joined = cats
            .iter()
            .map(|c| format!("cat:{c}"))
            .collect::<Vec<_>>()
            .join(" OR ");
        parts.push(if cats.len() > 1 {
            format!("({joined})")
        } else {
            joined
        });
    }
    let venues: Vec<&str> = request
        .venues
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if venues.len() > 12 || venues.iter().any(|v| !valid_venue_label(v)) {
        return Err("LIBRARY_INVALID_QUERY".into());
    }
    if !venues.is_empty() {
        let joined = venues
            .iter()
            .map(|venue| {
                let cleaned = venue.replace(['(', ')', ':', '"'], " ");
                if cleaned.contains(char::is_whitespace) {
                    format!("co:\"{cleaned}\"")
                } else {
                    format!("co:{cleaned}")
                }
            })
            .collect::<Vec<_>>()
            .join(" OR ");
        parts.push(if venues.len() > 1 {
            format!("({joined})")
        } else {
            joined
        });
    }
    if !query.is_empty() {
        if has_arxiv_field(query) {
            parts.push(format!("({query})"));
        } else {
            let terms: Vec<String> = query
                .split_whitespace()
                .map(|word| word.replace(['(', ')', ':', '"'], ""))
                .filter(|word| !word.is_empty())
                .map(|word| format!("all:{word}"))
                .collect();
            if !terms.is_empty() {
                let joined = terms.join(" AND ");
                parts.push(if terms.len() > 1 {
                    format!("({joined})")
                } else {
                    joined
                });
            }
        }
    }
    if request.year_from.is_some() || request.year_to.is_some() {
        if !venues.is_empty() && request.year_from.is_some() && request.year_from == request.year_to
        {
            // Conference papers on arXiv often list "ICLR 2025" in their comment even when
            // submitted late in the prior year, so match the year in the comment field.
            parts.push(format!("co:{}", request.year_from.unwrap()));
        } else {
            let from = request.year_from.unwrap_or(1991).clamp(1991, 2099);
            let to = request.year_to.unwrap_or(2099).clamp(from, 2099);
            parts.push(format!("submittedDate:[{from}01010000 TO {to}12312359]"));
        }
    }
    if parts.is_empty() {
        return Err("LIBRARY_INVALID_QUERY".into());
    }
    let mut expr = parts.join(" AND ");
    let excluded: Vec<&str> = request
        .exclude_categories
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if excluded.len() > 16 || excluded.iter().any(|c| !valid_arxiv_cat(c)) {
        return Err("LIBRARY_INVALID_QUERY".into());
    }
    if !excluded.is_empty() {
        let joined = excluded
            .iter()
            .map(|c| format!("cat:{c}"))
            .collect::<Vec<_>>()
            .join(" OR ");
        expr.push_str(&format!(" ANDNOT ({joined})"));
    }
    Ok(expr)
}

fn discover_url(request: &DiscoverQuery) -> Result<url::Url, String> {
    let query = request.query.trim();
    if query.len() > 512 || query.chars().any(char::is_control) {
        return Err("LIBRARY_INVALID_QUERY".into());
    }
    let limit = if request.limit == 0 {
        25
    } else {
        request.limit.clamp(1, 50)
    };
    let offset = request.offset.min(1000);
    let url = match request.source.as_str() {
        "arxiv" => {
            let expr = build_arxiv_search_query(request)?;
            let sort_by = if request.sort == "newest" {
                "submittedDate"
            } else {
                "relevance"
            };
            let start = offset.to_string();
            let max_results = limit.to_string();
            url::Url::parse_with_params(
                "https://export.arxiv.org/api/query",
                &[
                    ("search_query", expr.as_str()),
                    ("sortBy", sort_by),
                    ("sortOrder", "descending"),
                    ("start", start.as_str()),
                    ("max_results", max_results.as_str()),
                ],
            )
        }
        "openalex" => {
            let mut filters: Vec<String> = Vec::new();
            let mut field_ids: Vec<&str> = Vec::new();
            let mut domain_ids: Vec<&str> = Vec::new();
            let mut subfield_ids: Vec<&str> = Vec::new();
            for cat in &request.categories {
                let trimmed = cat.trim();
                if trimmed.is_empty() {
                    continue;
                }
                match valid_openalex_taxonomy(trimmed) {
                    Some(("primary_topic.field.id", id)) => field_ids.push(id),
                    Some(("primary_topic.domain.id", id)) => domain_ids.push(id),
                    Some(("primary_topic.subfield.id", id)) => subfield_ids.push(id),
                    _ => return Err("LIBRARY_INVALID_QUERY".into()),
                }
            }
            if !field_ids.is_empty() {
                filters.push(format!("primary_topic.field.id:{}", field_ids.join("|")));
            }
            if !domain_ids.is_empty() {
                filters.push(format!("primary_topic.domain.id:{}", domain_ids.join("|")));
            }
            if !subfield_ids.is_empty() {
                filters.push(format!(
                    "primary_topic.subfield.id:{}",
                    subfield_ids.join("|")
                ));
            }
            let mut source_ids: Vec<&str> = Vec::new();
            let mut conference_only = false;
            for venue in &request.venues {
                let trimmed = venue.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if trimmed == "__conference__" {
                    conference_only = true;
                } else if valid_openalex_source_id(trimmed) {
                    source_ids.push(trimmed);
                } else {
                    return Err("LIBRARY_INVALID_QUERY".into());
                }
            }
            if conference_only {
                filters.push("primary_location.source.type:conference".into());
            }
            if !source_ids.is_empty() {
                filters.push(format!("locations.source.id:{}", source_ids.join("|")));
            }
            if request.year_from.is_some() || request.year_to.is_some() {
                let clause = match (request.year_from, request.year_to) {
                    (Some(from), Some(to)) if from == to => format!("publication_year:{from}"),
                    (Some(from), Some(to)) => format!("publication_year:{from}-{}", to.max(from)),
                    (Some(from), None) => format!("publication_year:>{}", from.saturating_sub(1)),
                    (None, Some(to)) => format!("publication_year:<{}", to.saturating_add(1)),
                    (None, None) => unreachable!(),
                };
                filters.push(clause);
            }
            if request.open_access_only {
                filters.push("open_access.is_oa:true".into());
            }
            if query.is_empty() && filters.is_empty() {
                return Err("LIBRARY_INVALID_QUERY".into());
            }
            let per_page = limit.to_string();
            let page = ((offset / limit) + 1).clamp(1, 50).to_string();
            let filter_str = filters.join(",");
            let mut params: Vec<(&str, &str)> = vec![
                ("select", OPENALEX_DISCOVER_FIELDS),
                ("per-page", per_page.as_str()),
                ("page", page.as_str()),
            ];
            if !query.is_empty() {
                params.push(("search", query));
            }
            if !filter_str.is_empty() {
                params.push(("filter", filter_str.as_str()));
            }
            match request.sort.as_str() {
                "citations" => params.push(("sort", "cited_by_count:desc")),
                "newest" => params.push(("sort", "publication_date:desc")),
                _ if query.is_empty() => params.push(("sort", "cited_by_count:desc")),
                _ => {}
            }
            url::Url::parse_with_params("https://api.openalex.org/works", &params)
        }
        "semanticscholar" => {
            if query.is_empty() {
                return Err("LIBRARY_INVALID_QUERY".into());
            }
            let venues: Vec<&str> = request
                .venues
                .iter()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .collect();
            if venues.len() > 20 || venues.iter().any(|v| !valid_venue_label(v)) {
                return Err("LIBRARY_INVALID_QUERY".into());
            }
            let fields: Vec<&str> = request
                .categories
                .iter()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .collect();
            if fields.len() > 16 || fields.iter().any(|f| !valid_venue_label(f)) {
                return Err("LIBRARY_INVALID_QUERY".into());
            }
            let mut url = url::Url::parse("https://api.semanticscholar.org/graph/v1/paper/search")
                .map_err(|error| error.to_string())?;
            {
                let mut pairs = url.query_pairs_mut();
                pairs.append_pair("query", query);
                pairs.append_pair("fields", SEMANTIC_SCHOLAR_DISCOVER_FIELDS);
                pairs.append_pair("offset", &offset.min(500).to_string());
                pairs.append_pair("limit", &limit.to_string());
                if !venues.is_empty() {
                    pairs.append_pair("venue", &venues.join(","));
                }
                if !fields.is_empty() {
                    pairs.append_pair("fieldsOfStudy", &fields.join(","));
                }
                if request.year_from.is_some() || request.year_to.is_some() {
                    let year = match (request.year_from, request.year_to) {
                        (Some(from), Some(to)) if from == to => format!("{from}"),
                        (Some(from), Some(to)) => format!("{from}-{}", to.max(from)),
                        (Some(from), None) => format!("{from}-"),
                        (None, Some(to)) => format!("-{to}"),
                        (None, None) => unreachable!(),
                    };
                    pairs.append_pair("year", &year);
                }
                if request.open_access_only {
                    pairs.append_pair("openAccessPdf", "");
                }
            }
            Ok(url)
        }
        "crossref" => {
            let mut filters: Vec<String> = Vec::new();
            let mut venue_names: Vec<&str> = Vec::new();
            for venue in &request.venues {
                let trimmed = venue.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if trimmed == "__conference__" {
                    filters.push("type:proceedings-article".into());
                } else if valid_venue_label(trimmed) {
                    venue_names.push(trimmed);
                } else {
                    return Err("LIBRARY_INVALID_QUERY".into());
                }
            }
            if let Some(from) = request.year_from {
                filters.push(format!("from-pub-date:{}-01-01", from.clamp(1900, 2100)));
            }
            if let Some(to) = request.year_to {
                filters.push(format!("until-pub-date:{}-12-31", to.clamp(1900, 2100)));
            }
            if query.is_empty() && venue_names.is_empty() && filters.is_empty() {
                return Err("LIBRARY_INVALID_QUERY".into());
            }
            let mut url = url::Url::parse("https://api.crossref.org/works")
                .map_err(|error| error.to_string())?;
            {
                let mut pairs = url.query_pairs_mut();
                pairs.append_pair(
                    "select",
                    "DOI,title,author,published,published-print,published-online,issued,container-title,type,is-referenced-by-count,abstract,URL,link,volume,issue,page,publisher",
                );
                if !query.is_empty() {
                    pairs.append_pair("query", query);
                }
                if !venue_names.is_empty() {
                    pairs.append_pair("query.container-title", &venue_names.join(" "));
                }
                if !filters.is_empty() {
                    pairs.append_pair("filter", &filters.join(","));
                }
                match request.sort.as_str() {
                    "citations" => {
                        pairs.append_pair("sort", "is-referenced-by-count");
                        pairs.append_pair("order", "desc");
                    }
                    "newest" => {
                        pairs.append_pair("sort", "published");
                        pairs.append_pair("order", "desc");
                    }
                    _ if query.is_empty() && venue_names.is_empty() => {
                        pairs.append_pair("sort", "is-referenced-by-count");
                        pairs.append_pair("order", "desc");
                    }
                    _ => {}
                }
                pairs.append_pair("rows", &limit.to_string());
                pairs.append_pair("offset", &offset.to_string());
            }
            Ok(url)
        }
        _ => return Err("LIBRARY_INVALID_QUERY".into()),
    };
    url.map_err(|error| error.to_string())
}

/// Interactive literature discovery across arXiv, Crossref, OpenAlex, and Semantic Scholar.
#[tauri::command]
pub async fn library_discover(
    app: tauri::AppHandle,
    query: DiscoverQuery,
) -> Result<String, String> {
    let url = discover_url(&query)?;
    fetch_trusted_text(app, url).await
}

fn is_disallowed_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_documentation()
                || v4.is_unspecified()
                || v4.is_multicast()
        }
        IpAddr::V6(v6) => {
            let seg = v6.segments();
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (seg[0] & 0xfe00) == 0xfc00
                || (seg[0] & 0xffc0) == 0xfe80
        }
    }
}

fn safe_pdf_url(url: &url::Url) -> bool {
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let lower = host.to_ascii_lowercase();
    if lower == "localhost" || lower.ends_with(".local") || lower.ends_with(".internal") {
        return false;
    }
    if let Ok(ip) = host.trim_matches(['[', ']']).parse::<IpAddr>() {
        if is_disallowed_ip(ip) {
            return false;
        }
    }
    true
}

/// Downloads an open-access PDF over HTTPS into the project's `papers/` directory, verifying
/// that the payload starts with `%PDF-` and does not exceed `PDF_LIMIT`.
#[tauri::command]
pub async fn library_download_pdf(
    state: tauri::State<'_, Mutex<ProjectState>>,
    url: String,
    filename_hint: String,
    expected_project: String,
) -> Result<ImportedPaper, String> {
    use tokio::io::AsyncWriteExt;

    let project = state
        .lock()
        .map_err(|error| error.to_string())?
        .project_path
        .clone()
        .ok_or_else(|| "No project open".to_string())?;
    let root = tokio::fs::canonicalize(&project)
        .await
        .map_err(|error| error.to_string())?;
    if root
        != tokio::fs::canonicalize(&expected_project)
            .await
            .map_err(|error| error.to_string())?
    {
        return Err("LIBRARY_PROJECT_CHANGED".into());
    }

    let parsed = url::Url::parse(url.trim()).map_err(|_| "LIBRARY_INVALID_PDF_URL".to_string())?;
    if !safe_pdf_url(&parsed) {
        return Err("LIBRARY_INVALID_PDF_URL".into());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .user_agent(concat!("Glossa/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 5 && safe_pdf_url(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("PDF download redirect blocked.")
            }
        }))
        .build()
        .map_err(|_| "LIBRARY_DOWNLOAD_FAILED".to_string())?;

    let mut response = client
        .get(parsed)
        .header(reqwest::header::ACCEPT, "application/pdf,*/*;q=0.8")
        .send()
        .await
        .map_err(|_| "LIBRARY_DOWNLOAD_FAILED".to_string())?;
    if !response.status().is_success() {
        return Err("LIBRARY_DOWNLOAD_FAILED".into());
    }

    // Buffer the opening bytes until we can verify the `%PDF-` signature before creating a file.
    let mut head = Vec::new();
    while head.len() < 5 {
        match response
            .chunk()
            .await
            .map_err(|_| "LIBRARY_DOWNLOAD_FAILED".to_string())?
        {
            Some(chunk) => {
                if (head.len() + chunk.len()) as u64 > PDF_LIMIT {
                    return Err("LIBRARY_INVALID_PDF".into());
                }
                head.extend_from_slice(&chunk);
            }
            None => break,
        }
    }
    if head.len() < 5 || &head[..5] != b"%PDF-" {
        return Err("LIBRARY_INVALID_PDF".into());
    }

    let directory = root.join(PAPERS_DIRECTORY);
    match tokio::fs::symlink_metadata(&directory).await {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => {
            return Err("LIBRARY_UNSAFE_DIRECTORY".into());
        }
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            tokio::fs::create_dir(&directory)
                .await
                .map_err(|error| error.to_string())?;
        }
        Err(error) => return Err(error.to_string()),
    }

    let stem = safe_name(filename_hint.trim(), "paper");
    let mut opened = None;
    for index in 0..1000 {
        let filename = if index == 0 {
            format!("{stem}.pdf")
        } else {
            format!("{stem}-{index}.pdf")
        };
        let target = directory.join(&filename);
        match tokio::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
            .await
        {
            Ok(file) => {
                opened = Some((filename, target, file));
                break;
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.to_string()),
        }
    }
    let Some((filename, target, mut file)) = opened else {
        return Err("LIBRARY_NAME_UNAVAILABLE".into());
    };

    let mut written = head.len() as u64;
    let write_result: Result<(), String> = async {
        file.write_all(&head)
            .await
            .map_err(|error| error.to_string())?;
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| "LIBRARY_DOWNLOAD_FAILED".to_string())?
        {
            written = written.saturating_add(chunk.len() as u64);
            if written > PDF_LIMIT {
                return Err("LIBRARY_INVALID_PDF".into());
            }
            file.write_all(&chunk)
                .await
                .map_err(|error| error.to_string())?;
        }
        file.sync_all().await.map_err(|error| error.to_string())
    }
    .await;

    if let Err(error) = write_result {
        drop(file);
        let _ = tokio::fs::remove_file(&target).await;
        return Err(error);
    }

    Ok(ImportedPaper {
        relative_path: format!("{PAPERS_DIRECTORY}/{filename}"),
    })
}

/// Reads a bibliography export (BibTeX, RIS, CSL JSON, MEDLINE) the user picked anywhere on disk.
#[tauri::command]
pub async fn library_read_import(source_path: String) -> Result<String, String> {
    let path = tokio::fs::canonicalize(&source_path)
        .await
        .map_err(|_| "LIBRARY_SOURCE_UNAVAILABLE".to_string())?;
    let allowed = path.extension().and_then(|extension| extension.to_str()).is_some_and(|extension| {
        IMPORT_EXTENSIONS.iter().any(|allowed| extension.eq_ignore_ascii_case(allowed))
    });
    let metadata = tokio::fs::metadata(&path)
        .await
        .map_err(|_| "LIBRARY_SOURCE_UNAVAILABLE".to_string())?;
    if !allowed || !metadata.is_file() || metadata.len() > IMPORT_LIMIT {
        return Err("LIBRARY_INVALID_IMPORT".into());
    }
    let bytes = tokio::fs::read(&path)
        .await
        .map_err(|_| "LIBRARY_SOURCE_UNAVAILABLE".to_string())?;
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
    String::from_utf8(bytes.to_vec()).map_err(|_| "LIBRARY_INVALID_IMPORT".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lookup_urls_use_fixed_hosts_and_encode_queries() {
        let doi = lookup_url("crossref-doi", " 10.1000/a b ").unwrap();
        assert_eq!(doi.as_str(), "https://api.crossref.org/works/10.1000%2Fa%20b");
        let arxiv = lookup_url("arxiv-id", "1706.03762").unwrap();
        assert_eq!(arxiv.host_str(), Some("export.arxiv.org"));
        assert!(trusted_lookup_url(&doi) && trusted_lookup_url(&arxiv));
        assert!(lookup_url("https://example.com", "x").is_err());
        assert!(lookup_url("crossref-title", "").is_err());
        assert!(!trusted_lookup_url(&url::Url::parse("http://api.crossref.org/").unwrap()));
    }

    #[test]
    fn new_sources_validate_their_queries() {
        let references = lookup_url("openalex-references", "W2741809807").unwrap();
        assert_eq!(references.host_str(), Some("api.openalex.org"));
        assert!(references.query().unwrap().contains("filter=cited_by%3AW2741809807"));
        assert!(lookup_url("openalex-citations", "W12&x=1").is_err());
        assert!(lookup_url("openalex-doi", "10.1/a,is_retracted:true").is_err());
        let batch = lookup_url("openalex-dois", "10.1/a|10.2/b").unwrap();
        assert!(batch.query().unwrap().contains("doi%3A10.1%2Fa%7C10.2%2Fb"));
        let many = vec!["10.1/a"; 51].join("|");
        assert!(lookup_url("openalex-dois", &many).is_err());
        assert!(lookup_url("pubmed-id", "31452104").is_ok());
        assert!(lookup_url("pubmed-id", "3145a").is_err());
        let paper = lookup_url("semanticscholar-paper", "DOI:10.1038/nature14539").unwrap();
        assert_eq!(
            paper.as_str(),
            "https://api.semanticscholar.org/graph/v1/paper/DOI:10.1038%2Fnature14539?fields=title%2Cauthors%2Cyear%2Cvenue%2CexternalIds%2Cjournal%2CpublicationTypes"
        );
        let citations = lookup_url("semanticscholar-citations", "arXiv:1706.03762").unwrap();
        assert!(citations.path().ends_with("/arXiv:1706.03762/citations"));
        assert!(lookup_url("semanticscholar-paper", "1706.03762").is_err());
        assert!(lookup_url("semanticscholar-paper", "DOI:10.1/a b").is_err());
        for source in ["semanticscholar-title", "arxiv-recent", "openalex-title"] {
            assert!(trusted_lookup_url(&lookup_url(source, "graph neural networks").unwrap()));
        }
    }

    #[tokio::test]
    async fn reads_only_bibliography_exports() {
        let folder = tempfile::tempdir().unwrap();
        let ris = folder.path().join("export.ris");
        std::fs::write(&ris, b"\xEF\xBB\xBFTY  - JOUR\nER  - \n").unwrap();
        let text = library_read_import(ris.to_string_lossy().into_owned()).await.unwrap();
        assert!(text.starts_with("TY  - JOUR"));
        let key = folder.path().join("id_rsa");
        std::fs::write(&key, b"secret").unwrap();
        assert_eq!(
            library_read_import(key.to_string_lossy().into_owned()).await.unwrap_err(),
            "LIBRARY_INVALID_IMPORT"
        );
    }

    #[test]
    fn imports_external_pdfs_with_unique_names() {
        let project = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = project.path().to_str().unwrap();
        let source = outside.path().join("My Paper (v2).pdf");
        std::fs::write(&source, b"%PDF-1.7 body").unwrap();
        let source = source.to_str().unwrap();

        let first = import_pdf(root, root, source).unwrap();
        let second = import_pdf(root, root, source).unwrap();
        assert_eq!(first.relative_path, "papers/My-Paper--v2.pdf");
        assert_eq!(second.relative_path, "papers/My-Paper--v2-1.pdf");
        assert_eq!(
            std::fs::read(project.path().join(&first.relative_path)).unwrap(),
            b"%PDF-1.7 body"
        );

        let inside = project.path().join(&first.relative_path);
        let existing = import_pdf(root, root, inside.to_str().unwrap()).unwrap();
        assert_eq!(existing.relative_path, first.relative_path);
    }

    #[test]
    fn rejects_files_that_are_not_pdfs() {
        let project = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = project.path().to_str().unwrap();
        let fake = outside.path().join("fake.pdf");
        std::fs::write(&fake, b"plain text").unwrap();
        let text = outside.path().join("notes.txt");
        std::fs::write(&text, b"%PDF-1.7").unwrap();
        for source in [&fake, &text] {
            assert_eq!(
                import_pdf(root, root, source.to_str().unwrap()).unwrap_err(),
                "LIBRARY_INVALID_PDF"
            );
        }
        assert!(!project.path().join("papers").exists());
    }

    #[test]
    fn discover_urls_build_safe_queries_for_all_sources() {
        let arxiv = discover_url(&DiscoverQuery {
            source: "arxiv".into(),
            query: "diffusion transformer".into(),
            categories: vec!["cs.CV".into(), "cs.LG".into()],
            exclude_categories: vec!["cs.CY".into()],
            venues: vec![],
            year_from: Some(2024),
            year_to: Some(2025),
            sort: "newest".into(),
            open_access_only: false,
            offset: 0,
            limit: 20,
        })
        .unwrap();
        assert_eq!(arxiv.host_str(), Some("export.arxiv.org"));
        let q = arxiv.query().unwrap();
        assert!(q.contains("sortBy=submittedDate"));
        assert!(q.contains("cat%3Acs.CV+OR+cat%3Acs.LG"));
        assert!(q.contains("ANDNOT+%28cat%3Acs.CY%29"));

        let openalex = discover_url(&DiscoverQuery {
            source: "openalex".into(),
            query: "attention".into(),
            categories: vec!["fields/17".into()],
            exclude_categories: vec![],
            venues: vec!["__conference__".into(), "S4306402521".into()],
            year_from: Some(2023),
            year_to: Some(2026),
            sort: "citations".into(),
            open_access_only: true,
            offset: 25,
            limit: 25,
        })
        .unwrap();
        assert_eq!(openalex.host_str(), Some("api.openalex.org"));
        let oq = openalex.query().unwrap();
        assert!(oq.contains("primary_topic.field.id%3Afields%2F17"));
        assert!(oq.contains("primary_location.source.type%3Aconference"));
        assert!(oq.contains("locations.source.id%3AS4306402521"));
        assert!(oq.contains("open_access.is_oa%3Atrue"));
        assert!(oq.contains("sort=cited_by_count%3Adesc"));
        assert!(oq.contains("page=2"));

        let s2 = discover_url(&DiscoverQuery {
            source: "semanticscholar".into(),
            query: "retrieval augmented generation".into(),
            categories: vec!["Computer Science".into()],
            exclude_categories: vec![],
            venues: vec!["NeurIPS".into(), "ICML".into()],
            year_from: Some(2024),
            year_to: None,
            sort: "relevance".into(),
            open_access_only: true,
            offset: 0,
            limit: 25,
        })
        .unwrap();
        assert_eq!(s2.host_str(), Some("api.semanticscholar.org"));
        let sq = s2.query().unwrap();
        assert!(sq.contains("venue=NeurIPS%2CICML"));
        assert!(sq.contains("year=2024-"));
        assert!(sq.contains("openAccessPdf="));

        // Rejects empty queries and injection attempts.
        assert!(discover_url(&DiscoverQuery {
            source: "arxiv".into(),
            query: "".into(),
            categories: vec![],
            exclude_categories: vec![],
            venues: vec![],
            year_from: None,
            year_to: None,
            sort: "".into(),
            open_access_only: false,
            offset: 0,
            limit: 20,
        })
        .is_err());
        assert!(discover_url(&DiscoverQuery {
            source: "openalex".into(),
            query: "test".into(),
            categories: vec!["fields/17,is_retracted:true".into()],
            exclude_categories: vec![],
            venues: vec![],
            year_from: None,
            year_to: None,
            sort: "".into(),
            open_access_only: false,
            offset: 0,
            limit: 20,
        })
        .is_err());
        assert!(lookup_url("openalex-sources", "NeurIPS").is_ok());

        let arxiv_conf = discover_url(&DiscoverQuery {
            source: "arxiv".into(),
            query: "".into(),
            categories: vec![],
            exclude_categories: vec![],
            venues: vec!["ICLR".into()],
            year_from: Some(2025),
            year_to: Some(2025),
            sort: "newest".into(),
            open_access_only: false,
            offset: 0,
            limit: 25,
        })
        .unwrap();
        let acq = arxiv_conf.query().unwrap();
        assert!(acq.contains("co%3AICLR+AND+co%3A2025"));

        let crossref = discover_url(&DiscoverQuery {
            source: "crossref".into(),
            query: "graph neural networks".into(),
            categories: vec![],
            exclude_categories: vec![],
            venues: vec!["__conference__".into(), "CVPR".into()],
            year_from: Some(2024),
            year_to: Some(2025),
            sort: "citations".into(),
            open_access_only: false,
            offset: 0,
            limit: 20,
        })
        .unwrap();
        assert_eq!(crossref.host_str(), Some("api.crossref.org"));
        let cq = crossref.query().unwrap();
        assert!(cq.contains("query.container-title=CVPR"));
        assert!(cq.contains("type%3Aproceedings-article"));
        assert!(cq.contains("sort=is-referenced-by-count"));
    }

    #[test]
    fn pdf_url_validation_blocks_non_https_and_local_hosts() {
        assert!(safe_pdf_url(&url::Url::parse("https://arxiv.org/pdf/1706.03762.pdf").unwrap()));
        assert!(safe_pdf_url(&url::Url::parse("https://openreview.net/pdf?id=abc").unwrap()));
        assert!(!safe_pdf_url(&url::Url::parse("http://arxiv.org/pdf/1706.03762.pdf").unwrap()));
        assert!(!safe_pdf_url(&url::Url::parse("https://localhost/a.pdf").unwrap()));
        assert!(!safe_pdf_url(&url::Url::parse("https://127.0.0.1/a.pdf").unwrap()));
        assert!(!safe_pdf_url(&url::Url::parse("https://192.168.1.1/a.pdf").unwrap()));
        assert!(!safe_pdf_url(&url::Url::parse("https://user:pass@arxiv.org/pdf/1.pdf").unwrap()));
    }
}
