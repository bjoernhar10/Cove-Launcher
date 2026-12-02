//! Playtime, favourites, collections and status from Playnite and GOG Galaxy.
//!
//! Cove only fills what is still empty and never lowers playtime. Games the
//! other launcher hides are left out. Store games Cove does not have yet are
//! added when their store id is known; everything else needs a library game
//! with the same title.

mod apply;
pub mod galaxy;
pub mod playnite;

use std::path::Path;

use crate::error::AppResult;
use crate::models::{LibraryImportKind, PlayStatus};

pub use apply::{apply, preview};

/// Playnite and GOG Galaxy at their usual places, with what an import would do.
/// A launcher that isn't there or can't be read is left out.
pub async fn detect(pool: &sqlx::SqlitePool) -> Vec<crate::models::LibraryImportPreview> {
    let found = [
        (LibraryImportKind::Playnite, playnite::default_dir()),
        (LibraryImportKind::GogGalaxy, galaxy::default_file()),
    ];
    let mut previews = Vec::new();
    for (kind, path) in found {
        let Some(path) = path else { continue };
        match preview(pool, &path, kind).await {
            Ok(found) if found.found > 0 => previews.push(found),
            Ok(_) => {}
            Err(error) => eprintln!("[cove] {kind:?} ließ sich nicht lesen: {error}"),
        }
    }
    previews
}

/// One game read from the other launcher, before it is matched to Cove.
#[derive(Debug, Clone, PartialEq, Eq)]
struct ForeignGame {
    title: String,
    store: Option<crate::models::StoreSource>,
    store_id: Option<String>,
    minutes: i64,
    favorite: bool,
    status: Option<PlayStatus>,
    rating: Option<i64>,
    collections: Vec<String>,
    last_played_at: Option<String>,
}

async fn load(path: &Path, kind: LibraryImportKind) -> AppResult<Vec<ForeignGame>> {
    match kind {
        LibraryImportKind::Playnite => {
            let path = path.to_path_buf();
            tokio::task::spawn_blocking(move || playnite::read(&path))
                .await
                .map_err(|_| unreadable())?
        }
        LibraryImportKind::GogGalaxy => galaxy::read(path).await,
    }
}

fn unreadable() -> crate::error::AppError {
    crate::error::AppError::InvalidInput(tr!(
        "Die Bibliothek ließ sich nicht lesen. Schließe den anderen Launcher und wähle sie noch einmal.",
        "The library could not be read. Close the other launcher and choose it again."
    ))
}

/// Playnite's default names, and the same words as tags in GOG Galaxy.
fn status_of(name: &str) -> Option<PlayStatus> {
    match name.trim().to_lowercase().as_str() {
        "beaten" | "completed" | "finished" | "complete" | "durchgespielt" | "abgeschlossen"
        | "beendet" => Some(PlayStatus::Finished),
        "abandoned" | "dropped" | "abgebrochen" => Some(PlayStatus::Abandoned),
        "playing" | "on hold" | "spiele gerade" | "am spielen" | "pausiert" | "zurueckgestellt"
        | "zurückgestellt" => Some(PlayStatus::Playing),
        "plan to play" | "planned" | "want to play" | "wishlist" | "moechte spielen"
        | "möchte spielen" | "geplant" => Some(PlayStatus::WantToPlay),
        _ => None,
    }
}

fn prefer_status(current: Option<PlayStatus>, next: PlayStatus) -> PlayStatus {
    fn rank(status: PlayStatus) -> u8 {
        match status {
            PlayStatus::Finished => 4,
            PlayStatus::Abandoned => 3,
            PlayStatus::Playing => 2,
            PlayStatus::WantToPlay => 1,
        }
    }
    match current {
        Some(status) if rank(status) >= rank(next) => status,
        _ => next,
    }
}

fn collection_name(name: &str) -> Option<String> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() || name.chars().count() > crate::db::collections::MAX_NAME_CHARS {
        None
    } else {
        Some(name)
    }
}

fn is_favorite_tag(name: &str) -> bool {
    matches!(
        name.trim().to_lowercase().as_str(),
        "favorite" | "favourite" | "favorites" | "favourites" | "favorit" | "favoriten"
    )
}

/// GOG Galaxy's own rating is 1 to 5 stars.
fn stars(score: i64) -> Option<i64> {
    (1..=5).contains(&score).then_some(score)
}

fn iso_from_millis(millis: i64) -> Option<String> {
    chrono::DateTime::from_timestamp_millis(millis)
        .map(|time| time.format("%Y-%m-%dT%H:%M:%SZ").to_string())
}
