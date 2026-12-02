//! macOS conventions that the webview can't do by itself: the title bar's
//! double click, system preferences read with `defaults` (no Objective-C, so
//! no `unsafe`).

/// What a double click on the title bar does, as set in System Settings →
/// Desktop & Dock ("Double-click a window's title bar to …").
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TitleDoubleClick {
    Zoom,
    Minimize,
    Nothing,
}

/// `AppleActionOnDoubleClick` in the global domain: "Minimize", "None",
/// "Maximize" or "Fill" (both zoom). Missing = zoom (the system default).
pub fn title_double_click_action(value: Option<&str>) -> TitleDoubleClick {
    match value.map(str::trim) {
        Some("Minimize") => TitleDoubleClick::Minimize,
        Some("None") => TitleDoubleClick::Nothing,
        _ => TitleDoubleClick::Zoom,
    }
}

/// Reads a key of the global defaults domain (`defaults read -g <key>`).
pub fn global_default(key: &str) -> Option<String> {
    read_default("-g", key)
}

/// Reads a key of a defaults domain (`defaults read <domain> <key>`).
#[cfg(target_os = "macos")]
pub fn read_default(domain: &str, key: &str) -> Option<String> {
    let output = std::process::Command::new("defaults")
        .args(["read", domain, key])
        .output()
        .ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

#[cfg(not(target_os = "macos"))]
pub fn read_default(_domain: &str, _key: &str) -> Option<String> {
    None
}

/// `AppleAccentColor` (-1 graphite, 0 red, 1 orange, 2 yellow, 3 green,
/// 4 blue, 5 purple, 6 pink; missing = multicolour, blue) as the nearest of
/// Cove's accents, which are checked for contrast.
pub fn nearest_accent(value: Option<&str>) -> &'static str {
    match value.map(str::trim) {
        Some("0" | "1" | "2") => "clay",
        Some("3") => "sage",
        Some("5" | "6") => "plum",
        _ => "blue",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_system_accent_maps_to_the_nearest_cove_accent() {
        assert_eq!(nearest_accent(None), "blue");
        assert_eq!(nearest_accent(Some("4\n")), "blue");
        assert_eq!(nearest_accent(Some("-1")), "blue");
        assert_eq!(nearest_accent(Some("1")), "clay");
        assert_eq!(nearest_accent(Some("3")), "sage");
        assert_eq!(nearest_accent(Some("6")), "plum");
    }

    #[test]
    fn menu_entries_go_to_the_webview_or_open_a_link() {
        assert_eq!(
            menu_action("app:nav-home"),
            Some(MenuAction::Webview("nav-home"))
        );
        assert_eq!(
            menu_action(MENU_WEBSITE),
            Some(MenuAction::Open(WEBSITE_URL))
        );
        assert_eq!(menu_action(MENU_REPORT), Some(MenuAction::Open(ISSUES_URL)));
        // Tray entries are not ours.
        assert_eq!(menu_action("tray:quit"), None);
    }

    #[test]
    fn the_menu_bar_builds_with_seven_menus() {
        let app = tauri::test::mock_app();
        let menu = app_menu(&app).unwrap();
        assert_eq!(menu.items().unwrap().len(), 7);
    }

    #[test]
    fn the_double_click_follows_the_system_setting() {
        assert_eq!(title_double_click_action(None), TitleDoubleClick::Zoom);
        assert_eq!(
            title_double_click_action(Some("Maximize\n")),
            TitleDoubleClick::Zoom
        );
        assert_eq!(
            title_double_click_action(Some("Fill")),
            TitleDoubleClick::Zoom
        );
        assert_eq!(
            title_double_click_action(Some("Minimize")),
            TitleDoubleClick::Minimize
        );
        assert_eq!(
            title_double_click_action(Some("None")),
            TitleDoubleClick::Nothing
        );
    }
}

/// The menu bar's own entries; the webview gets them as `menu-action` events.
/// Prefixed so tray entries (same app-wide menu events) are left alone.
pub const MENU_PREFIX: &str = "app:";
pub const MENU_ACTION_EVENT: &str = "menu-action";

/// Entries the core handles itself (the rest go to the webview).
pub const MENU_WEBSITE: &str = "app:website";
pub const MENU_REPORT: &str = "app:report-issue";
pub const WEBSITE_URL: &str = "https://getcove.dev";
pub const ISSUES_URL: &str = "https://github.com/bjoernhar10/Cove-Launcher/issues";

/// The macOS menu bar: Cove, Ablage, Bearbeiten, Darstellung, Bibliothek,
/// Fenster, Hilfe, in the UI language. Built on every platform (so it is
/// compiled and tested everywhere) but only set on macOS.
#[allow(clippy::too_many_lines)] // one flat list of entries, clearer in one place
pub fn app_menu<R: tauri::Runtime, M: tauri::Manager<R>>(
    app: &M,
) -> tauri::Result<tauri::menu::Menu<R>> {
    use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
    let item = |id: &str, text: String, accelerator: Option<&str>| {
        MenuItem::with_id(app, format!("{MENU_PREFIX}{id}"), text, true, accelerator)
    };
    let separator = || PredefinedMenuItem::separator(app);
    let about = AboutMetadata {
        name: Some("Cove".into()),
        version: Some(env!("CARGO_PKG_VERSION").into()),
        website: Some(WEBSITE_URL.into()),
        ..AboutMetadata::default()
    };

    let cove = Submenu::with_items(
        app,
        "Cove",
        true,
        &[
            &PredefinedMenuItem::about(app, Some(&tr!("Über Cove", "About Cove")), Some(about))?,
            &separator()?,
            &item(
                "settings",
                tr!("Einstellungen …", "Settings …"),
                Some("CmdOrCtrl+,"),
            )?,
            &item(
                "check-updates",
                tr!("Nach Updates suchen …", "Check for Updates …"),
                None,
            )?,
            &separator()?,
            &PredefinedMenuItem::services(app, Some(&tr!("Dienste", "Services")))?,
            &separator()?,
            &PredefinedMenuItem::hide(app, Some(&tr!("Cove ausblenden", "Hide Cove")))?,
            &PredefinedMenuItem::hide_others(app, Some(&tr!("Andere ausblenden", "Hide Others")))?,
            &PredefinedMenuItem::show_all(app, Some(&tr!("Alle einblenden", "Show All")))?,
            &separator()?,
            // Not the predefined quit: running downloads ask first.
            &item(
                "quit",
                tr!("Cove beenden", "Quit Cove"),
                Some("CmdOrCtrl+Q"),
            )?,
        ],
    )?;
    let file = Submenu::with_items(
        app,
        tr!("Ablage", "File"),
        true,
        &[
            &item(
                "add-game",
                tr!("Spiel hinzufügen …", "Add Game …"),
                Some("CmdOrCtrl+N"),
            )?,
            &item(
                "scan-folder",
                tr!("Ordner scannen …", "Scan Folder …"),
                None,
            )?,
            &separator()?,
            &PredefinedMenuItem::close_window(
                app,
                Some(&tr!("Fenster schließen", "Close Window")),
            )?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        tr!("Bearbeiten", "Edit"),
        true,
        &[
            &PredefinedMenuItem::undo(app, Some(&tr!("Widerrufen", "Undo")))?,
            &PredefinedMenuItem::redo(app, Some(&tr!("Wiederholen", "Redo")))?,
            &separator()?,
            &PredefinedMenuItem::cut(app, Some(&tr!("Ausschneiden", "Cut")))?,
            &PredefinedMenuItem::copy(app, Some(&tr!("Kopieren", "Copy")))?,
            &PredefinedMenuItem::paste(app, Some(&tr!("Einsetzen", "Paste")))?,
            &PredefinedMenuItem::select_all(app, Some(&tr!("Alles auswählen", "Select All")))?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        tr!("Darstellung", "View"),
        true,
        &[
            &item(
                "toggle-sidebar",
                tr!("Seitenleiste ein-/ausblenden", "Toggle Sidebar"),
                // `CmdOrCtrl`: the menu is also built (tested) on Windows, which has no Cmd key.
                Some("Ctrl+CmdOrCtrl+S"),
            )?,
            &item("search", tr!("Suchen …", "Search …"), Some("CmdOrCtrl+K"))?,
            &separator()?,
            &item("reload", tr!("Neu laden", "Reload"), Some("CmdOrCtrl+R"))?,
            &PredefinedMenuItem::fullscreen(app, Some(&tr!("Vollbild", "Enter Full Screen")))?,
        ],
    )?;
    let library = Submenu::with_items(
        app,
        tr!("Bibliothek", "Library"),
        true,
        &[
            &item("nav-home", "Home".into(), Some("CmdOrCtrl+1"))?,
            &item("nav-catalogue", "Catalogue".into(), Some("CmdOrCtrl+2"))?,
            &item("nav-library", "My Library".into(), Some("CmdOrCtrl+3"))?,
            &item("nav-downloads", "Downloads".into(), Some("CmdOrCtrl+4"))?,
        ],
    )?;
    let window = Submenu::with_id_and_items(
        app,
        tauri::menu::WINDOW_SUBMENU_ID,
        tr!("Fenster", "Window"),
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some(&tr!("Im Dock ablegen", "Minimize")))?,
            &PredefinedMenuItem::maximize(app, Some(&tr!("Zoomen", "Zoom")))?,
            &separator()?,
            &PredefinedMenuItem::bring_all_to_front(
                app,
                Some(&tr!("Alle nach vorne bringen", "Bring All to Front")),
            )?,
        ],
    )?;
    let help = Submenu::with_id_and_items(
        app,
        tauri::menu::HELP_SUBMENU_ID,
        tr!("Hilfe", "Help"),
        true,
        &[
            &item("website", tr!("Cove-Website", "Cove Website"), None)?,
            &item(
                "report-issue",
                tr!("Problem melden …", "Report a Problem …"),
                None,
            )?,
        ],
    )?;
    Menu::with_items(app, &[&cove, &file, &edit, &view, &library, &window, &help])
}

/// Sets the menu bar (macOS) and keeps it in the UI language.
pub fn install_menu(app: &tauri::AppHandle) {
    if !cfg!(target_os = "macos") {
        return;
    }
    match app_menu(app) {
        Ok(menu) => {
            if let Err(e) = app.set_menu(menu) {
                eprintln!("[cove] Menüleiste: {e}");
            }
        }
        Err(e) => eprintln!("[cove] Menüleiste: {e}"),
    }
}

/// What a menu entry does: handled here (links), or the webview's action name.
pub fn menu_action(id: &str) -> Option<MenuAction<'_>> {
    let name = id.strip_prefix(MENU_PREFIX)?;
    Some(match id {
        MENU_WEBSITE => MenuAction::Open(WEBSITE_URL),
        MENU_REPORT => MenuAction::Open(ISSUES_URL),
        _ => MenuAction::Webview(name),
    })
}

#[derive(Debug, PartialEq, Eq)]
pub enum MenuAction<'a> {
    Open(&'static str),
    Webview(&'a str),
}
