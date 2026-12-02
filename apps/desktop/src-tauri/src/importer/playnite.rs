//! Playnite keeps each collection in a `LiteDB` file next to its library folder:
//! `library/games.db`, `categories.db`, `completionstatuses.db`.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::error::AppResult;
use crate::litedb::{documents, Bson, Document};
use crate::models::StoreSource;

use super::{collection_name, iso_from_millis, status_of, unreadable, ForeignGame};

const STEAM: &str = "cb91dfc9-b977-43bf-8e70-55f46e410fab";
const GOG: &str = "aebe8b7c-6dc3-4a66-af31-e7375c6b5e9e";
const EPIC: &str = "00000002-dbd1-46c6-b5d0-b1ba559d10e4";
const AMAZON: &str = "402674cd-4af6-4886-b6ec-0e695bfa0688";

/// `%AppData%/Playnite/library` when `games.db` is there.
pub fn default_dir() -> Option<PathBuf> {
    let dir = PathBuf::from(std::env::var_os("APPDATA")?)
        .join("Playnite")
        .join("library");
    dir.join("games.db").is_file().then_some(dir)
}

pub(super) fn read(path: &Path) -> AppResult<Vec<ForeignGame>> {
    let games_db = locate(path)?;
    let bytes = std::fs::read(&games_db).map_err(|_| unreadable())?;
    let docs = documents(&bytes).ok_or_else(unreadable)?;
    let folder = games_db.parent().unwrap_or(path);
    let categories = names(&folder.join("categories.db"));
    let statuses = names(&folder.join("completionstatuses.db"));
    Ok(games_from(&docs, &categories, &statuses))
}

fn locate(path: &Path) -> AppResult<PathBuf> {
    let named = path.is_file() && path.file_name().is_some_and(|name| name == "games.db");
    let candidates = [
        named.then(|| path.to_path_buf()),
        Some(path.join("games.db")),
        Some(path.join("library").join("games.db")),
    ];
    candidates
        .into_iter()
        .flatten()
        .find(|candidate| candidate.is_file())
        .ok_or_else(unreadable)
}

fn names(path: &Path) -> HashMap<String, String> {
    let Ok(bytes) = std::fs::read(path) else {
        return HashMap::new();
    };
    let mut names = HashMap::new();
    for doc in documents(&bytes).unwrap_or_default() {
        if let (Some(id), Some(name)) = (guid(&doc, "_id"), text(&doc, "Name")) {
            names.insert(id, name);
        }
    }
    names
}

fn games_from(
    docs: &[Document],
    categories: &HashMap<String, String>,
    statuses: &HashMap<String, String>,
) -> Vec<ForeignGame> {
    docs.iter()
        .filter_map(|doc| game_from(doc, categories, statuses))
        .collect()
}

fn game_from(
    doc: &Document,
    categories: &HashMap<String, String>,
    statuses: &HashMap<String, String>,
) -> Option<ForeignGame> {
    let title = text(doc, "Name").filter(|title| !title.trim().is_empty())?;
    if flag(doc, "Hidden") {
        return None;
    }
    if text(doc, "Playtime").is_none()
        && int(doc, "Playtime").is_none()
        && guid(doc, "PluginId").is_none()
        && text(doc, "GameId").is_none()
    {
        return None;
    }
    let (store, store_id) = plugin_store(guid(doc, "PluginId").as_deref(), text(doc, "GameId"));
    let minutes = int(doc, "Playtime").unwrap_or(0).max(0) / 60;
    let status = guid(doc, "CompletionStatusId")
        .as_deref()
        .and_then(|id| statuses.get(id))
        .and_then(|name| status_of(name));
    let mut collections = Vec::new();
    if let Some(Bson::Array(ids)) = doc.get("CategoryIds") {
        for id in ids {
            if let Bson::Guid(id) = id {
                if let Some(name) = categories.get(id).and_then(|name| collection_name(name)) {
                    if !collections.iter().any(|existing| existing == &name) {
                        collections.push(name);
                    }
                }
            }
        }
    }
    Some(ForeignGame {
        title: title.trim().to_owned(),
        store,
        store_id,
        minutes,
        favorite: flag(doc, "Favorite"),
        status,
        rating: int(doc, "UserScore").and_then(stars_from_score),
        collections,
        last_played_at: int(doc, "LastActivity").and_then(iso_from_millis),
    })
}

/// Playnite's user score goes from 0 to 100; 0 is "no score".
fn stars_from_score(score: i64) -> Option<i64> {
    if !(1..=100).contains(&score) {
        return None;
    }
    Some(((score * 5 + 50) / 100).clamp(1, 5))
}

fn plugin_store(
    plugin: Option<&str>,
    game_id: Option<String>,
) -> (Option<StoreSource>, Option<String>) {
    let Some(id) = game_id.filter(|id| !id.trim().is_empty()) else {
        return (None, None);
    };
    let store = match plugin.unwrap_or("").to_lowercase().as_str() {
        STEAM => Some(StoreSource::Steam),
        GOG => Some(StoreSource::Gog),
        EPIC => Some(StoreSource::Epic),
        AMAZON => Some(StoreSource::Amazon),
        _ => None,
    };
    if store.is_none() {
        (None, None)
    } else {
        (store, Some(id.trim().to_owned()))
    }
}

fn text(doc: &Document, key: &str) -> Option<String> {
    match doc.get(key) {
        Some(Bson::String(value)) if !value.is_empty() => Some(value.clone()),
        _ => None,
    }
}

fn int(doc: &Document, key: &str) -> Option<i64> {
    match doc.get(key) {
        Some(Bson::Int(value) | Bson::DateTime(value)) => Some(*value),
        _ => None,
    }
}

fn guid(doc: &Document, key: &str) -> Option<String> {
    match doc.get(key) {
        Some(Bson::Guid(value)) => Some(value.clone()),
        _ => None,
    }
}

fn flag(doc: &Document, key: &str) -> bool {
    matches!(doc.get(key), Some(Bson::Bool(true)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc(entries: Vec<(&str, Bson)>) -> Document {
        entries
            .into_iter()
            .map(|(key, value)| (key.to_owned(), value))
            .collect()
    }

    #[test]
    fn reads_playtime_status_and_a_category() {
        let mut statuses = HashMap::new();
        statuses.insert(
            "11111111-1111-1111-1111-111111111111".into(),
            "Beaten".into(),
        );
        let mut categories = HashMap::new();
        categories.insert(
            "22222222-2222-2222-2222-222222222222".into(),
            "Rogue".into(),
        );
        let game = doc(vec![
            ("Name", Bson::String("Hades".into())),
            ("Playtime", Bson::Int(5400)),
            ("Favorite", Bson::Bool(true)),
            ("PluginId", Bson::Guid(STEAM.into())),
            ("GameId", Bson::String("1145360".into())),
            (
                "CompletionStatusId",
                Bson::Guid("11111111-1111-1111-1111-111111111111".into()),
            ),
            (
                "CategoryIds",
                Bson::Array(vec![Bson::Guid(
                    "22222222-2222-2222-2222-222222222222".into(),
                )]),
            ),
            ("UserScore", Bson::Int(80)),
        ]);
        let hidden = doc(vec![
            ("Name", Bson::String("Secret".into())),
            ("Playtime", Bson::Int(60)),
            ("Hidden", Bson::Bool(true)),
        ]);
        let games = games_from(&[game, hidden], &categories, &statuses);
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].title, "Hades");
        assert_eq!(games[0].store, Some(StoreSource::Steam));
        assert_eq!(games[0].store_id.as_deref(), Some("1145360"));
        assert_eq!(games[0].minutes, 90);
        assert!(games[0].favorite);
        assert_eq!(games[0].status, Some(crate::models::PlayStatus::Finished));
        assert_eq!(games[0].rating, Some(4));
        assert_eq!(games[0].collections, ["Rogue"]);
    }

    #[test]
    fn scores_are_percentages() {
        assert_eq!(stars_from_score(0), None);
        assert_eq!(stars_from_score(3), Some(1));
        assert_eq!(stars_from_score(50), Some(3));
        assert_eq!(stars_from_score(100), Some(5));
        assert_eq!(stars_from_score(101), None);
    }
}
