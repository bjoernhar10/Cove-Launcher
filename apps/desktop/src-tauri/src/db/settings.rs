//! Settings: one JSON document per section in the key/value `settings` table.

use serde::de::DeserializeOwned;
use serde::Serialize;
use sqlx::SqlitePool;

use crate::error::{AppError, AppResult};
use crate::models::AppSettings;

pub async fn get_json<T: DeserializeOwned>(pool: &SqlitePool, key: &str) -> AppResult<Option<T>> {
    let raw: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?")
        .bind(key)
        .fetch_optional(pool)
        .await?;
    // A section that no longer parses (e.g. after a schema change) falls back to defaults.
    Ok(raw.and_then(|r| serde_json::from_str(&r).ok()))
}

pub async fn set_json<T: Serialize + Sync>(
    pool: &SqlitePool,
    key: &str,
    value: &T,
) -> AppResult<()> {
    sqlx::query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
        .bind(key)
        .bind(serde_json::to_string(value)?)
        .execute(pool)
        .await?;
    Ok(())
}

/// Stored settings, section by section, falling back to `defaults`.
pub async fn load(pool: &SqlitePool, defaults: &AppSettings) -> AppResult<AppSettings> {
    let mut settings = AppSettings {
        general: get_json(pool, "general")
            .await?
            .unwrap_or_else(|| defaults.general.clone()),
        appearance: get_json(pool, "appearance")
            .await?
            .unwrap_or_else(|| defaults.appearance.clone()),
        library: get_json(pool, "library")
            .await?
            .unwrap_or_else(|| defaults.library.clone()),
        downloads: get_json(pool, "downloads")
            .await?
            .unwrap_or_else(|| defaults.downloads.clone()),
        catalog: get_json(pool, "catalog")
            .await?
            .unwrap_or_else(|| defaults.catalog.clone()),
        backups: get_json(pool, "backups")
            .await?
            .unwrap_or_else(|| defaults.backups.clone()),
        emulators: get_json(pool, "emulators")
            .await?
            .unwrap_or_else(|| defaults.emulators.clone()),
        wishlist: get_json(pool, "wishlist")
            .await?
            .unwrap_or_else(|| defaults.wishlist.clone()),
    };
    normalize(&mut settings);
    Ok(settings)
}

/// The default games folder (`downloads.directory`) is always the first games
/// folder; empty and duplicate entries are dropped.
pub fn normalize(settings: &mut AppSettings) {
    let default = settings.downloads.directory.trim().to_owned();
    let mut folders: Vec<String> = Vec::with_capacity(settings.library.game_folders.len() + 1);
    for folder in std::iter::once(default).chain(settings.library.game_folders.drain(..)) {
        let folder = folder.trim().to_owned();
        if !folder.is_empty() && !folders.contains(&folder) {
            folders.push(folder);
        }
    }
    settings.library.game_folders = folders;
    settings.library.scan_folders.dedup();
}

pub fn validate(settings: &AppSettings) -> AppResult<()> {
    let invalid = |m: String| Err(AppError::InvalidInput(m));
    if !["system", "light", "dark"].contains(&settings.appearance.theme.as_str()) {
        return invalid(tr!("Unbekanntes Design.", "Unknown theme."));
    }
    if !["blue", "teal", "sage", "plum", "clay", "system"]
        .contains(&settings.appearance.accent.as_str())
    {
        return invalid(tr!("Unbekannte Akzentfarbe.", "Unknown accent colour."));
    }
    let appearance = &settings.appearance;
    if !matches!(
        appearance.design.as_deref(),
        None | Some("classic" | "glass")
    ) || !["subtle", "normal"].contains(&appearance.glass_intensity.as_str())
    {
        return invalid(tr!("Unbekanntes Design.", "Unknown theme."));
    }
    if !["de", "en"].contains(&settings.general.language.as_str()) {
        return invalid(tr!("Unbekannte Sprache.", "Unknown language."));
    }
    if !["home", "library"].contains(&settings.general.start_page.as_str()) {
        return invalid(tr!("Unbekannte Startseite.", "Unknown start page."));
    }
    if !(1..=3).contains(&settings.downloads.max_concurrent) {
        return invalid(tr!(
            "Gleichzeitige Downloads: 1 bis 3.",
            "Parallel downloads: 1 to 3."
        ));
    }
    if settings
        .downloads
        .bandwidth_limit_bytes_per_second
        .is_some_and(|b| b <= 0)
    {
        return invalid(tr!(
            "Das Bandbreitenlimit muss größer als 0 sein.",
            "The bandwidth limit must be greater than 0."
        ));
    }
    if settings.downloads.directory.trim().is_empty() {
        return invalid(tr!(
            "Bitte gib einen Zielordner an.",
            "Please enter a target folder."
        ));
    }
    if settings
        .library
        .scan_folders
        .iter()
        .any(|f| f.trim().is_empty())
    {
        return invalid(tr!(
            "Leere Scan-Ordner sind nicht erlaubt.",
            "Empty scan folders aren't allowed."
        ));
    }
    if !(1..=100).contains(&settings.backups.keep) {
        return invalid(tr!(
            "Aufbewahrte Backups: 1 bis 100.",
            "Backups kept: 1 to 100."
        ));
    }
    crate::downloads::schedule::validate(&settings.downloads.schedule)?;
    crate::emulators::validate(&settings.emulators)?;
    let country = &settings.wishlist.country;
    if country.len() != 2 || !country.chars().all(|c| c.is_ascii_uppercase()) {
        return invalid(tr!(
            "Das Land für Preise ist ein Ländercode aus zwei Buchstaben, z. B. DE.",
            "The country for prices is a two-letter country code, e.g. DE."
        ));
    }
    Ok(())
}

pub async fn save(pool: &SqlitePool, settings: &AppSettings) -> AppResult<()> {
    validate(settings)?;
    let mut settings = settings.clone();
    normalize(&mut settings);
    set_json(pool, "general", &settings.general).await?;
    set_json(pool, "appearance", &settings.appearance).await?;
    set_json(pool, "library", &settings.library).await?;
    set_json(pool, "downloads", &settings.downloads).await?;
    set_json(pool, "catalog", &settings.catalog).await?;
    set_json(pool, "backups", &settings.backups).await?;
    set_json(pool, "emulators", &settings.emulators).await?;
    set_json(pool, "wishlist", &settings.wishlist).await?;
    Ok(())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::models::{
        AppearanceSettings, CatalogSettings, DownloadSettings, GeneralSettings, LibrarySettings,
    };

    pub(crate) fn defaults() -> AppSettings {
        AppSettings {
            general: GeneralSettings {
                start_in_tv_mode: false,
                language: "de".into(),
                launch_on_startup: false,
                minimize_to_tray: true,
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
                scan_folders: vec![],
                scan_on_startup: true,
                game_folders: vec!["/home/u/Games".into()],
                steam_silent_start: true,
                epic_cloud_saves: true,
                gog_cloud_saves: true,
                default_proton: crate::proton::LATEST.to_owned(),
                use_umu: true,
            },
            downloads: DownloadSettings {
                directory: "/home/u/Games".into(),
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

    #[tokio::test]
    async fn defaults_then_roundtrip() {
        let pool = open_in_memory().await.unwrap();
        assert_eq!(load(&pool, &defaults()).await.unwrap(), defaults());

        let mut changed = defaults();
        changed.appearance.theme = "dark".into();
        changed.library.scan_folders = vec!["/a".into(), "/b".into()];
        changed.downloads.directory = "/mnt/games".into();
        changed.library.game_folders = vec!["/home/u/Games".into(), "/mnt/games".into()];
        save(&pool, &changed).await.unwrap();
        let loaded = load(&pool, &defaults()).await.unwrap();
        // The default folder moves to the front.
        assert_eq!(loaded.library.game_folders, ["/mnt/games", "/home/u/Games"]);
        assert_eq!(loaded.downloads, changed.downloads);
    }

    #[tokio::test]
    async fn older_library_settings_get_games_folders_and_silent_steam() {
        let pool = open_in_memory().await.unwrap();
        sqlx::query(
            "INSERT INTO settings VALUES ('library', '{\"scanFolders\": [], \"scanOnStartup\": false}')",
        )
        .execute(&pool)
        .await
        .unwrap();
        let loaded = load(&pool, &defaults()).await.unwrap();
        assert_eq!(loaded.library.game_folders, ["/home/u/Games"]);
        assert!(loaded.library.steam_silent_start);
        assert!(!loaded.library.scan_on_startup);
    }

    #[tokio::test]
    async fn rejects_invalid_values() {
        let pool = open_in_memory().await.unwrap();
        let mut bad = defaults();
        bad.appearance.theme = "neon".into();
        assert!(matches!(
            save(&pool, &bad).await,
            Err(AppError::InvalidInput(_))
        ));
        let mut bad = defaults();
        bad.appearance.design = Some("neon".into());
        assert!(save(&pool, &bad).await.is_err());
        let mut bad = defaults();
        bad.appearance.glass_intensity = "max".into();
        assert!(save(&pool, &bad).await.is_err());
        let mut bad = defaults();
        bad.downloads.max_concurrent = 9;
        assert!(save(&pool, &bad).await.is_err());
    }

    #[tokio::test]
    async fn an_appearance_from_before_the_designs_has_no_look_chosen() {
        let pool = open_in_memory().await.unwrap();
        sqlx::query(
            "INSERT INTO settings VALUES ('appearance', '{\"theme\": \"dark\", \"accent\": \"teal\"}')",
        )
        .execute(&pool)
        .await
        .unwrap();
        let loaded = load(&pool, &defaults()).await.unwrap().appearance;
        assert_eq!(loaded.accent, "teal");
        assert_eq!(loaded.design, None);
        assert_eq!(loaded.glass_intensity, "normal");
        let mut glass = defaults();
        glass.appearance.design = Some("glass".into());
        glass.appearance.artwork_background = true;
        save(&pool, &glass).await.unwrap();
        assert_eq!(
            load(&pool, &defaults()).await.unwrap().appearance,
            glass.appearance
        );
    }

    #[tokio::test]
    async fn corrupt_section_falls_back_to_default() {
        let pool = open_in_memory().await.unwrap();
        sqlx::query("INSERT INTO settings VALUES ('appearance', '{\"theme\": 42}')")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(
            load(&pool, &defaults()).await.unwrap().appearance,
            defaults().appearance
        );
    }
}
