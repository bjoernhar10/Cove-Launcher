//! Cove on the desktop: starting with the system (`general.launchOnStartup`)
//! and the tray icon that keeps Cove running when its window is closed
//! (`general.minimizeToTray`).
//!
//! Autostart is Cove's own entry, written and removed only by Cove:
//! Linux `~/.config/autostart/app.cove.desktop.desktop` (also from Flatpak,
//! which sees the real home), Windows the `Cove` value under
//! `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, macOS a launch agent
//! `~/Library/LaunchAgents/app.cove.desktop.autostart.plist`. The entry starts
//! Cove with [`AUTOSTART_ARG`]; with the tray switched on, such a start stays
//! in the tray.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

use crate::error::{AppError, AppResult};
use crate::shortcuts::CoveCommand;

pub const AUTOSTART_ARG: &str = "--autostart";
const TRAY_ID: &str = "cove";
/// Games listed in the tray menu.
const TRAY_GAMES: usize = 5;
const DESKTOP_FILE: &str = "app.cove.desktop.desktop";
const MARKER: &str = "X-Cove-Autostart=true";
const PLIST_FILE: &str = "app.cove.desktop.autostart.plist";
const PLIST_LABEL: &str = "app.cove.desktop.autostart";
#[cfg(windows)]
const RUN_VALUE: &str = "Cove";

/// Where the autostart entry lives on this computer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AutostartPlace {
    /// A `.desktop` file in this folder (Linux).
    Xdg(PathBuf),
    /// A launch agent in this folder (macOS).
    LaunchAgent(PathBuf),
    /// The current user's `Run` key (Windows).
    Registry,
    None,
}

impl AutostartPlace {
    pub fn detect(home: Option<&Path>, config_dir: Option<&Path>) -> Self {
        if cfg!(windows) {
            return Self::Registry;
        }
        if cfg!(target_os = "macos") {
            return home.map_or(Self::None, |h| {
                Self::LaunchAgent(h.join("Library").join("LaunchAgents"))
            });
        }
        // Inside Flatpak the config folder is the sandbox's; the session reads the real one.
        let config = if crate::flatpak::active() {
            home.map(|h| h.join(".config"))
        } else {
            config_dir
                .map(Path::to_path_buf)
                .or_else(|| home.map(|h| h.join(".config")))
        };
        config.map_or(Self::None, |c| Self::Xdg(c.join("autostart")))
    }
}

fn command_parts(command: &CoveCommand) -> Vec<String> {
    let mut parts = vec![command.program.clone()];
    parts.extend(command.args.iter().cloned());
    parts.push(AUTOSTART_ARG.into());
    parts
}

pub fn desktop_entry(command: &CoveCommand) -> String {
    let exec = command_parts(command)
        .iter()
        .map(|a| crate::shortcuts::exec_arg(a))
        .collect::<Vec<_>>()
        .join(" ");
    let icon = std::env::var("FLATPAK_ID").unwrap_or_else(|_| "cove".into());
    format!(
        "[Desktop Entry]\nType=Application\nVersion=1.0\nName=Cove\nExec={exec}\nIcon={icon}\nTerminal=false\nX-GNOME-Autostart-enabled=true\n{MARKER}\n"
    )
}

fn xml_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub fn launch_agent(command: &CoveCommand) -> String {
    let mut args = String::new();
    for part in command_parts(command) {
        args.push_str("    <string>");
        args.push_str(&xml_escape(&part));
        args.push_str("</string>\n");
    }
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
         <plist version=\"1.0\">\n<dict>\n  <key>Label</key>\n  <string>{PLIST_LABEL}</string>\n  \
         <key>ProgramArguments</key>\n  <array>\n{args}  </array>\n  <key>RunAtLoad</key>\n  <true/>\n</dict>\n</plist>\n"
    )
}

/// The `Run` value: the program quoted, then its arguments.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn run_value(command: &CoveCommand) -> String {
    command_parts(command)
        .iter()
        .map(|a| {
            if a.contains(' ') || a.is_empty() {
                format!("\"{a}\"")
            } else {
                a.clone()
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn write_file(path: &Path, text: &str) -> AppResult<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("cove-tmp");
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, path)?;
    Ok(())
}

/// Removes the file only when it is Cove's own entry.
fn remove_own(path: &Path, marker: &str) -> AppResult<()> {
    match std::fs::read_to_string(path) {
        Ok(text) if text.contains(marker) => Ok(std::fs::remove_file(path)?),
        Ok(_) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.into()),
    }
}

/// Writes or removes the autostart entry. Called at every start too, so the
/// entry follows Cove when its program moved (an `AppImage`, an update).
pub fn set_autostart(place: &AutostartPlace, enabled: bool) -> AppResult<()> {
    let command = || {
        CoveCommand::current().ok_or_else(|| {
            AppError::InvalidInput(tr!(
                "Cove konnte sein eigenes Programm nicht finden.",
                "Cove couldn't find its own program."
            ))
        })
    };
    match place {
        AutostartPlace::Xdg(dir) => {
            let path = dir.join(DESKTOP_FILE);
            if enabled {
                write_file(&path, &desktop_entry(&command()?))
            } else {
                remove_own(&path, MARKER)
            }
        }
        AutostartPlace::LaunchAgent(dir) => {
            let path = dir.join(PLIST_FILE);
            if enabled {
                write_file(&path, &launch_agent(&command()?))
            } else {
                remove_own(&path, PLIST_LABEL)
            }
        }
        AutostartPlace::Registry => registry_autostart(enabled, command),
        AutostartPlace::None => Ok(()),
    }
}

#[cfg(windows)]
fn registry_autostart(
    enabled: bool,
    command: impl Fn() -> AppResult<CoveCommand>,
) -> AppResult<()> {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
    let (key, _) = winreg::RegKey::predef(HKEY_CURRENT_USER).create_subkey_with_flags(
        r"Software\Microsoft\Windows\CurrentVersion\Run",
        KEY_SET_VALUE,
    )?;
    if enabled {
        key.set_value(RUN_VALUE, &run_value(&command()?))?;
    } else {
        match key.delete_value(RUN_VALUE) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
            _ => {}
        }
    }
    Ok(())
}

#[cfg(not(windows))]
#[allow(clippy::unnecessary_wraps)]
fn registry_autostart(
    _enabled: bool,
    _command: impl Fn() -> AppResult<CoveCommand>,
) -> AppResult<()> {
    Ok(())
}

/// Tray state shared by the window, the settings and the commands.
pub struct Desktop {
    pub autostart: AutostartPlace,
    tray: AtomicBool,
    hide_on_close: AtomicBool,
    app: OnceLock<tauri::AppHandle>,
}

impl Desktop {
    pub fn new(autostart: AutostartPlace, hide_on_close: bool) -> Self {
        Self {
            autostart,
            tray: AtomicBool::new(false),
            hide_on_close: AtomicBool::new(hide_on_close),
            app: OnceLock::new(),
        }
    }

    /// A tray icon is shown (Linux: only with libayatana-appindicator).
    pub fn tray_available(&self) -> bool {
        self.tray.load(Ordering::Relaxed)
    }

    /// Closing the window hides it into the tray.
    pub fn hides_on_close(&self) -> bool {
        self.tray_available() && self.hide_on_close.load(Ordering::Relaxed)
    }

    pub fn set_hide_on_close(&self, hide: bool) {
        self.hide_on_close.store(hide, Ordering::Relaxed);
    }

    /// Rebuilds the macOS menu bar in the new UI language.
    pub fn relabel_menu(&self) {
        if let Some(app) = self.app.get().cloned() {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || crate::macos::install_menu(&handle));
        }
    }

    /// Rebuilds the tray menu (recent games, language).
    pub fn refresh(&self) {
        let Some(app) = self.app.get().cloned() else {
            return;
        };
        if !self.tray_available() {
            return;
        }
        tauri::async_runtime::spawn(async move {
            let games = recent_games(&app).await;
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                if let (Some(tray), Ok(menu)) =
                    (handle.tray_by_id(TRAY_ID), tray_menu(&handle, &games))
                {
                    let _ = tray.set_menu(Some(menu));
                }
            });
        });
    }
}

async fn recent_games(app: &tauri::AppHandle) -> Vec<(String, String)> {
    use tauri::Manager;
    let Some(state) = app.try_state::<crate::state::AppState>() else {
        return Vec::new();
    };
    let Ok(mut items) = crate::db::library::list(&state.pool).await else {
        return Vec::new();
    };
    items.retain(|i| i.entry.last_played_at.is_some() && i.entry.launch_via.is_some());
    items.sort_by(|a, b| b.entry.last_played_at.cmp(&a.entry.last_played_at));
    items
        .into_iter()
        .take(TRAY_GAMES)
        .map(|i| (i.game.id, i.game.title))
        .collect()
}

pub fn show_main(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn tray_menu(
    app: &tauri::AppHandle,
    games: &[(String, String)],
) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem};
    let open = MenuItem::with_id(
        app,
        "open",
        tr!("Cove öffnen", "Open Cove"),
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", tr!("Beenden", "Quit"), true, None::<&str>)?;
    let mut game_items = Vec::new();
    for (id, title) in games {
        // Menus show "&" as a mnemonic on Windows.
        let label: String = title.replace('&', "&&").chars().take(60).collect();
        game_items.push(MenuItem::with_id(
            app,
            format!("game:{id}"),
            label,
            true,
            None::<&str>,
        )?);
    }
    let sep_top = PredefinedMenuItem::separator(app)?;
    let sep_bottom = PredefinedMenuItem::separator(app)?;
    let mut items: Vec<&dyn IsMenuItem<tauri::Wry>> = vec![&open];
    if !game_items.is_empty() {
        items.push(&sep_top);
        items.extend(game_items.iter().map(|i| i as &dyn IsMenuItem<tauri::Wry>));
    }
    items.push(&sep_bottom);
    items.push(&quit);
    Menu::with_items(app, &items)
}

/// Creates the tray icon. On Linux the icon needs libayatana-appindicator,
/// which the tray library loads at run time and panics without: then Cove
/// runs without a tray and closing the window quits as before.
pub fn install_tray(app: &tauri::AppHandle, desktop: &Desktop) {
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    let _ = desktop.app.set(app.clone());
    let build = || -> tauri::Result<()> {
        let menu = tray_menu(app, &[])?;
        let mut builder = TrayIconBuilder::with_id(TRAY_ID)
            .tooltip("Cove")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| match event.id().as_ref() {
                "open" => show_main(app),
                "quit" => app.exit(0),
                id => {
                    if let Some(game) = id.strip_prefix("game:") {
                        crate::commands::launch_from_shortcut(app.clone(), game.to_owned());
                    }
                }
            })
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    show_main(tray.app_handle());
                }
            });
        if let Some(icon) = app.default_window_icon() {
            builder = builder.icon(icon.clone());
        }
        builder.build(app)?;
        Ok(())
    };
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(build)) {
        Ok(Ok(())) => {
            desktop.tray.store(true, Ordering::Relaxed);
            desktop.refresh();
        }
        Ok(Err(e)) => eprintln!("[cove] Kein Tray-Symbol: {e}"),
        Err(_) => eprintln!("[cove] Kein Tray-Symbol (libayatana-appindicator fehlt?)"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn command(program: &str) -> CoveCommand {
        CoveCommand {
            program: program.into(),
            args: Vec::new(),
        }
    }

    #[test]
    fn entries_start_cove_with_the_autostart_argument() {
        let entry = desktop_entry(&command("/opt/My Apps/Cove.AppImage"));
        assert!(entry.contains("Exec=\"/opt/My Apps/Cove.AppImage\" --autostart\n"));
        assert!(entry.contains(MARKER));
        let flatpak = CoveCommand {
            program: "flatpak".into(),
            args: vec!["run".into(), "io.example.Cove".into()],
        };
        assert!(desktop_entry(&flatpak).contains("Exec=flatpak run io.example.Cove --autostart\n"));
        assert_eq!(
            run_value(&command(r"C:\Program Files\Cove\cove.exe")),
            r#""C:\Program Files\Cove\cove.exe" --autostart"#
        );
        let plist = launch_agent(&command("/Applications/Cove & Co.app/Contents/MacOS/cove"));
        assert!(
            plist.contains("<string>/Applications/Cove &amp; Co.app/Contents/MacOS/cove</string>")
        );
        assert!(plist.contains("<string>--autostart</string>"));
        assert!(plist.contains("<key>RunAtLoad</key>"));
    }

    #[test]
    fn autostart_files_are_written_and_only_cove_s_own_removed() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("autostart");
        let place = AutostartPlace::Xdg(dir.clone());
        set_autostart(&place, true).unwrap();
        let text = std::fs::read_to_string(dir.join(DESKTOP_FILE)).unwrap();
        assert!(text.contains("--autostart"), "{text}");
        set_autostart(&place, false).unwrap();
        assert!(!dir.join(DESKTOP_FILE).exists());
        // Switched off without an entry: nothing to do.
        set_autostart(&place, false).unwrap();

        // A file of the same name that isn't Cove's stays.
        std::fs::write(dir.join(DESKTOP_FILE), "[Desktop Entry]\nExec=other\n").unwrap();
        set_autostart(&place, false).unwrap();
        assert!(dir.join(DESKTOP_FILE).exists());

        let agents = AutostartPlace::LaunchAgent(tmp.path().join("LaunchAgents"));
        set_autostart(&agents, true).unwrap();
        assert!(tmp.path().join("LaunchAgents").join(PLIST_FILE).exists());
        set_autostart(&agents, false).unwrap();
        assert!(!tmp.path().join("LaunchAgents").join(PLIST_FILE).exists());
    }

    #[test]
    fn closing_hides_only_with_a_tray() {
        let desktop = Desktop::new(AutostartPlace::None, true);
        assert!(!desktop.hides_on_close(), "no tray icon yet");
        desktop.tray.store(true, Ordering::Relaxed);
        assert!(desktop.hides_on_close());
        desktop.set_hide_on_close(false);
        assert!(!desktop.hides_on_close());
    }
}
