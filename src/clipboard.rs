use std::collections::VecDeque;
use std::process::Command;
use std::sync::{Arc, RwLock};
use std::thread;
use std::time::Duration;

use arboard::Clipboard;

#[derive(Clone)]
pub struct ClipboardManager {
    history: Arc<RwLock<VecDeque<String>>>,
}

impl ClipboardManager {
    pub fn new() -> Self {
        let manager = Self {
            history: Arc::new(RwLock::new(VecDeque::with_capacity(100))),
        };
        manager.start_monitoring();
        manager
    }

    /// Records a copied text entry at the front of history (deduplicated, max 100).
    pub fn record_text(&self, text: &str) {
        if text.trim().is_empty() {
            return;
        }
        if let Ok(mut lock) = self.history.write() {
            lock.retain(|item| item != text);
            lock.push_front(text.to_string());
            if lock.len() > 100 {
                lock.pop_back();
            }
        }
    }

    fn start_monitoring(&self) {
        let manager = self.clone();
        thread::spawn(move || {
            let mut last_text = String::new();
            let mut cached_cb: Option<Clipboard> = None;

            loop {
                if let Some(text) = read_system_clipboard_text(&mut cached_cb) {
                    if !text.trim().is_empty() && text != last_text {
                        last_text = text.clone();
                        manager.record_text(&text);
                    }
                }
                thread::sleep(Duration::from_millis(600));
            }
        });
    }

    pub fn get_history(&self) -> Vec<String> {
        self.history.read().map(|h| h.iter().cloned().collect()).unwrap_or_default()
    }

    /// Reads the current system clipboard immediately (useful on GNOME Wayland when the
    /// launcher just gained focus and can read clipboard entries unavailable in background).
    pub fn refresh_now(&self) {
        let mut cb = None;
        if let Some(text) = read_system_clipboard_text(&mut cb) {
            self.record_text(&text);
        }
    }

    pub fn copy_to_clipboard(&self, text: &str) {
        copy_text_to_system_clipboard(text);
        self.record_text(text);
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
fn is_gnome_wayland_from(
    wayland_display: Option<&std::ffi::OsStr>,
    xdg_current_desktop: Option<&str>,
    swaysock: Option<&std::ffi::OsStr>,
    hyprland_sig: Option<&std::ffi::OsStr>,
) -> bool {
    if wayland_display.is_none() {
        return false;
    }
    let desktop = xdg_current_desktop.unwrap_or_default().to_lowercase();
    let is_sway = swaysock.is_some() || desktop.contains("sway");
    let is_hyprland = hyprland_sig.is_some() || desktop.contains("hyprland");
    !is_sway && !is_hyprland && (desktop.contains("gnome") || desktop.contains("ubuntu"))
}

/// Returns true when running on a GNOME/Ubuntu Wayland session (Mutter lacks
/// `zwlr_data_control_manager_v1`, so `wl-copy`/`wl-paste` open focus-stealing windows).
pub fn is_gnome_wayland() -> bool {
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let desktop = std::env::var("XDG_CURRENT_DESKTOP").ok();
        return is_gnome_wayland_from(
            std::env::var_os("WAYLAND_DISPLAY").as_deref(),
            desktop.as_deref(),
            std::env::var_os("SWAYSOCK").as_deref(),
            std::env::var_os("HYPRLAND_INSTANCE_SIGNATURE").as_deref(),
        );
    }
    #[cfg(not(all(unix, not(target_os = "macos"))))]
    false
}

#[cfg(all(unix, not(target_os = "macos")))]
fn should_use_wl_paste_from(wayland_display: Option<&std::ffi::OsStr>, gnome_wayland: bool) -> bool {
    wayland_display.is_some() && !gnome_wayland
}

#[cfg(all(unix, not(target_os = "macos")))]
fn should_use_wl_paste() -> bool {
    should_use_wl_paste_from(std::env::var_os("WAYLAND_DISPLAY").as_deref(), is_gnome_wayland())
}

#[cfg(not(target_os = "windows"))]
fn should_use_wl_copy_from(
    wayland_display: Option<&std::ffi::OsStr>,
    x11_display: Option<&std::ffi::OsStr>,
    gnome_wayland: bool,
) -> bool {
    wayland_display.is_some() && !(gnome_wayland && x11_display.is_some())
}

/// Uses `wl-copy` on Wayland compositors with `wlr-data-control`, avoiding it on GNOME
/// Wayland when XWayland (`DISPLAY`) is available because `wl-copy` maps an `xdg_toplevel`
/// window (`wl-clipboard`) to acquire focus.
#[cfg(not(target_os = "windows"))]
pub(crate) fn should_use_wl_copy() -> bool {
    should_use_wl_copy_from(
        std::env::var_os("WAYLAND_DISPLAY").as_deref(),
        std::env::var_os("DISPLAY").as_deref(),
        is_gnome_wayland(),
    )
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn write_bytes_to_command(program: &str, args: &[&str], bytes: &[u8]) -> bool {
    use std::io::Write;
    if let Ok(mut child) = Command::new(program)
        .args(args)
        .stdin(std::process::Stdio::piped())
        .spawn()
    {
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(bytes);
        }
        return child.wait().is_ok_and(|s| s.success());
    }
    false
}

fn read_system_clipboard_text(cached_cb: &mut Option<Clipboard>) -> Option<String> {
    let mut arboard_connected = cached_cb.is_some();
    if cached_cb.is_none() {
        *cached_cb = Clipboard::new().ok();
        arboard_connected = cached_cb.is_some();
    }
    if let Some(cb) = cached_cb.as_mut() {
        match cb.get_text() {
            Ok(text) => return Some(text),
            Err(arboard::Error::ContentNotAvailable)
            | Err(arboard::Error::ConversionFailure)
            | Err(arboard::Error::ClipboardNotSupported) => return None,
            Err(_) => {
                *cached_cb = None;
            }
        }
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        // Only use wl-paste on compositors with wlr-data-control; on GNOME Wayland it
        // spawns a visible focus-stealing window on every poll/focus event.
        if should_use_wl_paste() {
            if let Ok(out) = Command::new("wl-paste").args(&["--no-newline"]).output() {
                if out.status.success() {
                    if let Ok(text) = String::from_utf8(out.stdout) {
                        return Some(text);
                    }
                }
            }
        }
        if !arboard_connected && std::env::var_os("DISPLAY").is_some() {
            for (prog, args) in [
                ("xclip", ["-o", "-selection", "clipboard"].as_slice()),
                ("xsel", ["--clipboard", "--output"].as_slice()),
            ] {
                if let Ok(out) = Command::new(prog).args(args).output() {
                    if out.status.success() {
                        if let Ok(text) = String::from_utf8(out.stdout) {
                            return Some(text);
                        }
                    }
                }
            }
        }
    }

    None
}

fn copy_text_to_system_clipboard(text: &str) {
    #[cfg(not(target_os = "windows"))]
    {
        // Native clipboard utilities keep the selection alive after launcher closes/returns
        if should_use_wl_copy() && write_bytes_to_command("wl-copy", &[], text.as_bytes()) {
            return;
        }
        if std::env::var_os("DISPLAY").is_some() {
            if write_bytes_to_command("xclip", &["-selection", "clipboard"], text.as_bytes()) {
                return;
            }
            if write_bytes_to_command("xsel", &["--clipboard", "--input"], text.as_bytes()) {
                return;
            }
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            use arboard::SetExtLinux;
            let text_owned = text.to_string();
            // Keep the selection alive natively without requiring xclip/xsel/wl-copy.
            thread::spawn(move || {
                if let Ok(mut cb) = Clipboard::new() {
                    let _ = cb.set().wait().text(text_owned);
                }
            });
            return;
        }
        #[cfg(not(all(unix, not(target_os = "macos"))))]
        if let Ok(mut cb) = Clipboard::new() {
            let _ = cb.set_text(text);
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Ok(mut cb) = Clipboard::new() {
            if cb.set_text(text).is_ok() {
                return;
            }
        }

        use std::io::Write;
        use std::os::windows::process::CommandExt;
        let mut cmd = Command::new("clip");
        cmd.stdin(std::process::Stdio::piped());
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        if let Ok(mut child) = cmd.spawn() {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(text.as_bytes());
            }
            let _ = child.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_record_text_preserves_whitespace_dedups_and_caps_history() {
        let mgr = ClipboardManager {
            history: Arc::new(RwLock::new(VecDeque::with_capacity(100))),
        };
        mgr.record_text("   \n\t  ");
        assert!(mgr.get_history().is_empty());

        mgr.record_text("  indented line\nsecond");
        mgr.record_text("alpha");
        mgr.record_text("  indented line\nsecond");

        assert_eq!(
            mgr.get_history(),
            vec![
                "  indented line\nsecond".to_string(),
                "alpha".to_string(),
            ]
        );

        for i in 0..110 {
            mgr.record_text(&format!("item-{}", i));
        }
        let hist = mgr.get_history();
        assert_eq!(hist.len(), 100);
        assert_eq!(hist[0], "item-109");
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    #[test]
    fn test_gnome_wayland_disables_wl_clipboard_when_xwayland_available() {
        use std::ffi::OsStr;

        let wl = Some(OsStr::new("wayland-0"));
        let x11 = Some(OsStr::new(":0"));

        assert!(is_gnome_wayland_from(wl, Some("GNOME"), None, None));
        assert!(is_gnome_wayland_from(wl, Some("ubuntu:GNOME"), None, None));
        assert!(!is_gnome_wayland_from(None, Some("GNOME"), None, None));
        assert!(!is_gnome_wayland_from(wl, Some("sway:wlroots"), None, None));
        assert!(!is_gnome_wayland_from(wl, Some("Hyprland"), None, None));
        assert!(!is_gnome_wayland_from(wl, Some("KDE"), None, None));
        assert!(!is_gnome_wayland_from(wl, Some("GNOME"), Some(OsStr::new("/run/sway.sock")), None));

        // Never run wl-paste on GNOME Wayland (even without DISPLAY) to prevent
        // flashing focus-stealing wl-clipboard windows.
        assert!(!should_use_wl_paste_from(wl, true));
        assert!(should_use_wl_paste_from(wl, false));
        assert!(!should_use_wl_paste_from(None, false));

        // Avoid wl-copy on GNOME Wayland when XWayland (DISPLAY) can serve X11/arboard.
        assert!(!should_use_wl_copy_from(wl, x11, true));
        assert!(should_use_wl_copy_from(wl, None, true));
        assert!(should_use_wl_copy_from(wl, x11, false));
        assert!(!should_use_wl_copy_from(None, x11, false));
    }
}
