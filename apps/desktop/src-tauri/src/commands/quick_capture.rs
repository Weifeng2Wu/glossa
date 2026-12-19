//! The system-wide quick-capture shortcut: pressing it anywhere, even while Glossa is in
//! the background, brings the main window forward and opens the capture box.

use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

/// The event the frontend listens to; it opens the capture box.
pub const QUICK_CAPTURE_EVENT: &str = "quick-capture";

/// The accelerator registered now, if any.
#[derive(Default)]
pub struct QuickCaptureState(Mutex<Option<String>>);

/// `Mod+Alt+I` (the app's own notation) as a global-hotkey accelerator.
pub fn accelerator(binding: &str) -> Option<String> {
    let binding = binding.trim();
    if binding.is_empty() {
        return None;
    }
    let mut parts = Vec::new();
    for part in binding.split('+') {
        let mapped = match part {
            "Mod" => "CommandOrControl",
            "Alt" => "Alt",
            "Shift" => "Shift",
            "," => "Comma",
            "/" => "Slash",
            key if key.len() == 1 && key.chars().all(|c| c.is_ascii_alphanumeric()) => key,
            key if key.len() <= 3
                && key.starts_with('F')
                && key[1..].parse::<u8>().is_ok_and(|n| (1..=12).contains(&n)) =>
            {
                key
            }
            "Enter" => "Enter",
            _ => return None,
        };
        parts.push(mapped);
    }
    // A global shortcut needs a modifier or a function key, or it would swallow typing.
    let last = parts.last()?;
    let modified = parts.len() > 1;
    if !modified && !last.starts_with('F') {
        return None;
    }
    Some(parts.join("+"))
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Replaces the registered shortcut with `binding` (app notation); an empty binding
/// unregisters it. Fails when the combination is invalid or taken by another program; the
/// in-app shortcut keeps working either way.
#[tauri::command]
pub fn quick_capture_set_shortcut(
    app: AppHandle,
    state: State<'_, QuickCaptureState>,
    binding: String,
) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
        let shortcuts = app.global_shortcut();
        let mut current = state.0.lock().map_err(|e| e.to_string())?;
        if let Some(previous) = current.take() {
            let _ = shortcuts.unregister(previous.as_str());
        }
        if binding.trim().is_empty() {
            return Ok(());
        }
        let accelerator = accelerator(&binding).ok_or_else(|| format!("INVALID: {binding}"))?;
        shortcuts
            .on_shortcut(accelerator.as_str(), |app, _shortcut, event| {
                if event.state == ShortcutState::Pressed {
                    show_main_window(app);
                    let _ = app.emit_to("main", QUICK_CAPTURE_EVENT, ());
                }
            })
            .map_err(|e| format!("UNAVAILABLE: {e}"))?;
        *current = Some(accelerator);
        Ok(())
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, state, binding);
        Err("UNSUPPORTED".into())
    }
}

#[cfg(test)]
mod tests {
    use super::accelerator;

    #[test]
    fn converts_app_bindings() {
        assert_eq!(accelerator("Mod+Alt+I").as_deref(), Some("CommandOrControl+Alt+I"));
        assert_eq!(accelerator("Mod+Shift+,").as_deref(), Some("CommandOrControl+Shift+Comma"));
        assert_eq!(accelerator("Alt+/").as_deref(), Some("Alt+Slash"));
        assert_eq!(accelerator("F9").as_deref(), Some("F9"));
        assert_eq!(accelerator(""), None);
        assert_eq!(accelerator("I"), None);
        assert_eq!(accelerator("Mod+Space"), None);
        assert_eq!(accelerator("F13"), None);
    }

    #[test]
    fn accelerators_parse() {
        use tauri_plugin_global_shortcut::Shortcut;
        for binding in ["Mod+Alt+I", "Mod+Shift+,", "Alt+/", "F9", "Mod+Alt+Shift+Enter"] {
            let value = accelerator(binding).unwrap();
            assert!(value.parse::<Shortcut>().is_ok(), "{value}");
        }
    }
}
