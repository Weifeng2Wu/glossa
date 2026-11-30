use super::fs::ProjectState;
use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

const PAPERS_DIRECTORY: &str = "papers";
const PDF_LIMIT: u64 = 128 * 1024 * 1024;
const RESPONSE_LIMIT: usize = 2 * 1024 * 1024;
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

/// Fetches bibliographic metadata from a fixed public service and returns the raw response body.
#[tauri::command]
pub async fn library_lookup(source: String, query: String) -> Result<String, String> {
    let url = lookup_url(&source, &query)?;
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
    let mut response = client
        .get(url)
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
}
