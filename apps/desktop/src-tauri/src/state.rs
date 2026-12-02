//! Shared application state managed by Tauri.

use std::path::PathBuf;

use sqlx::SqlitePool;

use std::sync::Arc;

use crate::catalog::CatalogService;
use crate::cove_achievements::CoveAchievements;
use crate::downloads::DownloadManager;
use crate::launcher::{HostEnv, Launcher};
use crate::models::{
    AppSettings, AppearanceSettings, CatalogSettings, DownloadSettings, GeneralSettings,
    LibrarySettings,
};
use crate::recommend::Recommender;
use crate::stores::login::{LoginFlows, OpenUrl};
use crate::stores::StoreService;

pub struct AppState {
    pub pool: SqlitePool,
    pub launcher: Launcher,
    pub host: HostEnv,
    pub defaults: AppSettings,
    pub catalog: Arc<CatalogService>,
    pub recommender: Arc<Recommender>,
    /// Installed plugins, their permissions and data.
    pub plugins: Arc<crate::plugins::Plugins>,
    pub stores: Arc<StoreService>,
    pub login_flows: Arc<LoginFlows>,
    pub cove_achievements: Arc<CoveAchievements>,
    pub downloads: Arc<DownloadManager>,
    /// "Spiel verschieben" in the background.
    pub mover: Arc<crate::mover::Mover>,
    /// Opens a URL in the system browser.
    pub open_url: OpenUrl,
    /// Linux compatibility ratings.
    pub protondb: Arc<crate::protondb::ProtonDb>,
    /// Proton builds: GE-Proton downloads and updates, Steam's builds.
    pub proton: Arc<crate::proton::ProtonManager>,
    /// Save backups of every game.
    pub backups: Arc<crate::backups::BackupService>,
    /// Save sync through the user's own cloud.
    pub save_sync: Arc<crate::savesync::SaveSync>,
    pub library_sync: Arc<crate::librarysync::LibrarySync>,
    pub screenshots: Arc<crate::screenshots::Screenshots>,
    /// Wishlist prices and price alerts.
    pub prices: Arc<crate::prices::PriceService>,
    pub free_games: Arc<crate::free_games::FreeGames>,
    /// Mods per game.
    pub mods: Arc<crate::mods::Mods>,
    /// Frame rate history (`MangoHud` logs, Linux).
    pub fps: Arc<crate::fps::FpsLogs>,
    /// Game streaming: Cove's games in Sunshine's app list.
    pub sunshine: Arc<crate::sunshine::Sunshine>,
    /// Where Heroic and Lutris keep their data.
    pub launcher_dirs: crate::external::LauncherDirs,
    /// Desktop and app menu shortcuts.
    pub shortcuts: Arc<crate::shortcuts::Shortcuts>,
    /// Announcements and patch notes per game.
    pub news: Arc<crate::news::News>,
    pub discord: Arc<crate::discord::Discord>,
    /// Connected controllers (TV mode).
    pub gamepads: Arc<crate::gamepad::Gamepads>,
    /// Autostart and the tray icon.
    pub desktop: Arc<crate::desktop::Desktop>,
}

pub fn default_settings(home: Option<&PathBuf>) -> AppSettings {
    let games_dir = home.map_or_else(|| PathBuf::from("Games"), |h| h.join("Games"));
    AppSettings {
        general: GeneralSettings {
            start_in_tv_mode: false,
            language: "de".into(),
            launch_on_startup: false,
            minimize_to_tray: false,
            start_page: "home".into(),
            discord_status: false,
        },
        appearance: AppearanceSettings {
            theme: "system".into(),
            accent: "blue".into(),
            design: None,
            glass_intensity: "normal".into(),
            reduce_transparency: false,
            artwork_background: false,
        },
        library: LibrarySettings {
            scan_folders: Vec::new(),
            scan_on_startup: false,
            game_folders: vec![games_dir.to_string_lossy().into_owned()],
            steam_silent_start: true,
            epic_cloud_saves: true,
            gog_cloud_saves: true,
            default_proton: crate::proton::LATEST.to_owned(),
            use_umu: true,
        },
        downloads: DownloadSettings {
            directory: games_dir.to_string_lossy().into_owned(),
            bandwidth_limit_bytes_per_second: None,
            max_concurrent: 1,
            schedule: crate::models::DownloadSchedule::default(),
            auto_update_games: true,
        },
        catalog: CatalogSettings {
            use_cove_service: true,
        },
        backups: crate::models::BackupSettings::default(),
        emulators: crate::models::EmulatorSettings::default(),
        wishlist: crate::models::WishlistSettings::default(),
    }
}
