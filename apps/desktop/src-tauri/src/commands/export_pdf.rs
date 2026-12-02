//! Saves a rendered manuscript as a PDF without the system print dialog, which picks the
//! default printer first and waits for it to connect. The document loads in a hidden
//! window and WebView2 prints it straight to the file. Other platforms keep the dialog.
use super::fs::{validate_path_within_project, ProjectState};
use std::sync::Mutex;

#[tauri::command]
pub async fn export_pdf(
    app: tauri::AppHandle,
    state: tauri::State<'_, Mutex<ProjectState>>,
    path: String,
    html: String,
) -> Result<(), String> {
    let project_path = state
        .lock()
        .map_err(|e| e.to_string())?
        .project_path
        .clone()
        .ok_or("No project open")?;
    if !path.to_ascii_lowercase().ends_with(".pdf") {
        return Err("Expected a PDF path.".into());
    }
    validate_path_within_project(&path, &project_path)?;
    print_to_pdf(app, path, html).await
}

#[cfg(not(windows))]
async fn print_to_pdf(_: tauri::AppHandle, _: String, _: String) -> Result<(), String> {
    Err("EXPORT_PDF_UNSUPPORTED".into())
}

#[cfg(windows)]
type Reply = std::sync::Arc<Mutex<Option<tokio::sync::oneshot::Sender<Result<(), String>>>>>;

/// Delivers the outcome once; later calls are ignored.
#[cfg(windows)]
fn reply(slot: &Reply, result: Result<(), String>) {
    if let Some(sender) = slot.lock().ok().and_then(|mut slot| slot.take()) {
        let _ = sender.send(result);
    }
}

#[cfg(windows)]
async fn print_to_pdf(app: tauri::AppHandle, path: String, html: String) -> Result<(), String> {
    use std::io::Write;
    use std::time::Duration;
    use tauri::webview::{PageLoadEvent, WebviewWindowBuilder};
    use tauri::WebviewUrl;

    // A file rather than a data URL: WebView2 caps those at 2 MB, and inline images add up.
    let page = tokio::task::spawn_blocking(move || -> std::io::Result<tempfile::NamedTempFile> {
        let mut file = tempfile::Builder::new()
            .prefix("glossa-export-")
            .suffix(".html")
            .tempfile()?;
        file.write_all(html.as_bytes())?;
        file.flush()?;
        Ok(file)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    let url = url::Url::from_file_path(page.path()).map_err(|_| "Invalid export path.")?;

    let (sender, receiver) = tokio::sync::oneshot::channel();
    let slot: Reply = std::sync::Arc::new(Mutex::new(Some(sender)));
    let printing = std::sync::atomic::AtomicBool::new(false);
    let label = format!("pdf-export-{}", uuid::Uuid::new_v4().simple());
    let window = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(url))
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .on_page_load(move |webview, payload| {
            // Finished follows the load event, so images and fonts are in.
            if payload.event() != PageLoadEvent::Finished
                || printing.swap(true, std::sync::atomic::Ordering::SeqCst)
            {
                return;
            }
            let (path, slot) = (path.clone(), slot.clone());
            let inner = slot.clone();
            let started = webview.with_webview(move |platform| {
                if let Err(error) = start_print(&platform, &path, inner.clone()) {
                    reply(&inner, Err(error));
                }
            });
            if let Err(error) = started {
                reply(&slot, Err(error.to_string()));
            }
        })
        .build()
        .map_err(|e| e.to_string())?;

    let result = tokio::time::timeout(Duration::from_secs(120), receiver).await;
    let _ = window.destroy();
    drop(page);
    match result {
        Ok(Ok(outcome)) => outcome,
        Ok(Err(_)) => Err("EXPORT_PDF_FAILED".into()),
        Err(_) => Err("EXPORT_PDF_TIMEOUT".into()),
    }
}

/// Starts WebView2's PrintToPdf; the outcome arrives through `slot` on the UI thread.
#[cfg(windows)]
fn start_print(
    platform: &tauri::webview::PlatformWebview,
    path: &str,
    slot: Reply,
) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows_core::{Interface, HSTRING};

    let error = |e: windows_core::Error| e.message();
    let unsupported = |_| "EXPORT_PDF_UNSUPPORTED".to_string();
    unsafe {
        let core = platform
            .controller()
            .CoreWebView2()
            .map_err(error)?
            .cast::<ICoreWebView2_7>()
            .map_err(unsupported)?;
        let settings = platform
            .environment()
            .cast::<ICoreWebView2Environment6>()
            .map_err(unsupported)?
            .CreatePrintSettings()
            .map_err(error)?;
        // A4 with the document's margins, in inches. The @page rule says the same; these
        // only matter to a WebView2 that ignores it.
        settings
            .SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT)
            .map_err(error)?;
        settings.SetPageWidth(8.27).map_err(error)?;
        settings.SetPageHeight(11.69).map_err(error)?;
        settings.SetMarginTop(1.0).map_err(error)?;
        settings.SetMarginBottom(1.0).map_err(error)?;
        settings.SetMarginLeft(1.0).map_err(error)?;
        settings.SetMarginRight(1.0).map_err(error)?;
        settings
            .SetShouldPrintHeaderAndFooter(false)
            .map_err(error)?;
        settings.SetShouldPrintBackgrounds(true).map_err(error)?;
        let handler = PrintToPdfCompletedHandler::create(Box::new(move |status, written| {
            reply(
                &slot,
                match status {
                    Ok(()) if written => Ok(()),
                    // The target is usually open in a PDF reader, which locks it.
                    Ok(()) => Err("EXPORT_PDF_LOCKED".into()),
                    Err(e) => Err(e.message()),
                },
            );
            Ok(())
        }));
        core.PrintToPdf(&HSTRING::from(path), &settings, &handler)
            .map_err(error)
    }
}
