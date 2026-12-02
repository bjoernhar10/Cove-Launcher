//! GOG Galaxy 2.0 stores the library in `galaxy-2.0.db` (SQLite).
//! Titles live in `GamePieces`, playtime in `GameTimes`, tags in `UserReleaseTags`.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::{Row, SqlitePool};

use crate::error::AppResult;
use crate::models::StoreSource;

use super::{
    collection_name, is_favorite_tag, prefer_status, stars, status_of, unreadable, ForeignGame,
};

/// Galaxy's database on Windows (`ProgramData`) or the shared macOS folder.
pub fn default_file() -> Option<std::path::PathBuf> {
    if let Some(program) = std::env::var_os("ProgramData") {
        let path = std::path::PathBuf::from(program)
            .join("GOG.com")
            .join("Galaxy")
            .join("storage")
            .join("galaxy-2.0.db");
        if path.is_file() {
            return Some(path);
        }
    }
    let mac = std::path::PathBuf::from("/Users/Shared/GOG.com/Galaxy/Storage/galaxy-2.0.db");
    mac.is_file().then_some(mac)
}

pub(super) async fn read(path: &Path) -> AppResult<Vec<ForeignGame>> {
    if !path.is_file() {
        return Err(unreadable());
    }
    let options = SqliteConnectOptions::new().filename(path).read_only(true);
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(options)
        .await
        .map_err(|_| unreadable())?;
    if !table_exists(&pool, "GamePieces").await? || !table_exists(&pool, "GamePieceTypes").await? {
        return Err(unreadable());
    }
    let types = piece_types(&pool).await?;
    let titles = titles(&pool, types.get("title"), types.get("originalTitle")).await?;
    let minutes = if table_exists(&pool, "GameTimes").await? {
        playtime(&pool).await?
    } else {
        HashMap::new()
    };
    let ratings = ratings(&pool, types.get("myRating")).await?;
    let tags = if table_exists(&pool, "UserReleaseTags").await? {
        tags(&pool).await?
    } else {
        HashMap::new()
    };
    let hidden = flags(&pool, "UserReleaseProperties", "isHidden").await?;
    let dlc = flags(&pool, "ReleaseProperties", "isDlc").await?;
    // GamePieces also knows games the account does not own (friends', the store's).
    let owned = owned(&pool).await?;

    let mut games = Vec::new();
    for (key, title) in titles {
        if hidden.contains(&key)
            || dlc.contains(&key)
            || owned.as_ref().is_some_and(|owned| !owned.contains(&key))
        {
            continue;
        }
        let (store, store_id) = store_of(&key);
        let mut favorite = false;
        let mut status = None;
        let mut collections = Vec::new();
        for tag in tags.get(&key).into_iter().flatten() {
            if is_favorite_tag(tag) {
                favorite = true;
            } else if let Some(parsed) = status_of(tag) {
                status = Some(prefer_status(status, parsed));
            } else if let Some(name) = collection_name(tag) {
                if !collections
                    .iter()
                    .any(|existing: &String| existing == &name)
                {
                    collections.push(name);
                }
            }
        }
        games.push(ForeignGame {
            title,
            store,
            store_id,
            minutes: minutes.get(&key).copied().unwrap_or(0).max(0),
            favorite,
            status,
            rating: ratings.get(&key).copied().and_then(stars),
            collections,
            last_played_at: None,
        });
    }
    games.sort_by(|a, b| a.title.cmp(&b.title).then(a.store_id.cmp(&b.store_id)));
    Ok(games)
}

fn store_of(key: &str) -> (Option<StoreSource>, Option<String>) {
    let Some((prefix, id)) = key.split_once('_') else {
        return (None, None);
    };
    if id.is_empty() {
        return (None, None);
    }
    let store = match prefix {
        "steam" => Some(StoreSource::Steam),
        "gog" => Some(StoreSource::Gog),
        "epic" => Some(StoreSource::Epic),
        "amazon" => Some(StoreSource::Amazon),
        _ => None,
    };
    if store.is_none() {
        (None, None)
    } else {
        (store, Some(id.to_owned()))
    }
}

/// The account's games (`LibraryReleases`); `None` on an old database without it.
async fn owned(pool: &SqlitePool) -> AppResult<Option<HashSet<String>>> {
    if !table_exists(pool, "LibraryReleases").await? {
        return Ok(None);
    }
    let keys: Vec<String> = sqlx::query_scalar("SELECT releaseKey FROM LibraryReleases")
        .fetch_all(pool)
        .await
        .map_err(|_| unreadable())?;
    Ok(Some(keys.into_iter().collect()))
}

async fn table_exists(pool: &SqlitePool, name: &str) -> AppResult<bool> {
    let found: Option<String> =
        sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?1")
            .bind(name)
            .fetch_optional(pool)
            .await
            .map_err(|_| unreadable())?;
    Ok(found.is_some())
}

async fn piece_types(pool: &SqlitePool) -> AppResult<HashMap<String, i64>> {
    let rows = sqlx::query("SELECT id, type FROM GamePieceTypes")
        .fetch_all(pool)
        .await
        .map_err(|_| unreadable())?;
    let mut types = HashMap::new();
    for row in rows {
        let id: i64 = row.try_get(0).map_err(|_| unreadable())?;
        let kind: String = row.try_get(1).map_err(|_| unreadable())?;
        types.insert(kind, id);
    }
    Ok(types)
}

async fn titles(
    pool: &SqlitePool,
    title_type: Option<&i64>,
    original_type: Option<&i64>,
) -> AppResult<HashMap<String, String>> {
    let rows = sqlx::query("SELECT releaseKey, gamePieceTypeId, value FROM GamePieces")
        .fetch_all(pool)
        .await
        .map_err(|_| unreadable())?;
    let mut titles = HashMap::new();
    let mut originals = HashMap::new();
    for row in rows {
        let key: String = row.try_get(0).map_err(|_| unreadable())?;
        let kind: i64 = row.try_get(1).map_err(|_| unreadable())?;
        let value: String = row.try_get(2).map_err(|_| unreadable())?;
        let Some(title) = json_title(&value) else {
            continue;
        };
        if title_type == Some(&kind) {
            titles.insert(key, title);
        } else if original_type == Some(&kind) {
            originals.entry(key).or_insert(title);
        }
    }
    for (key, title) in originals {
        titles.entry(key).or_insert(title);
    }
    Ok(titles)
}

fn json_title(value: &str) -> Option<String> {
    let json: serde_json::Value = serde_json::from_str(value).ok()?;
    let title = json
        .get("title")
        .and_then(serde_json::Value::as_str)
        .or_else(|| json.as_str())?;
    let title = title.trim();
    (!title.is_empty()).then(|| title.to_owned())
}

async fn playtime(pool: &SqlitePool) -> AppResult<HashMap<String, i64>> {
    if !column_exists(pool, "GameTimes", "minutesInGame").await? {
        return Ok(HashMap::new());
    }
    let rows =
        sqlx::query("SELECT releaseKey, MAX(minutesInGame) FROM GameTimes GROUP BY releaseKey")
            .fetch_all(pool)
            .await
            .map_err(|_| unreadable())?;
    let mut minutes = HashMap::new();
    for row in rows {
        let key: String = row.try_get(0).map_err(|_| unreadable())?;
        let value: i64 = row.try_get(1).unwrap_or(0);
        minutes.insert(key, value);
    }
    Ok(minutes)
}

async fn ratings(pool: &SqlitePool, rating_type: Option<&i64>) -> AppResult<HashMap<String, i64>> {
    let Some(kind) = rating_type else {
        return Ok(HashMap::new());
    };
    let rows = sqlx::query("SELECT releaseKey, value FROM GamePieces WHERE gamePieceTypeId = ?1")
        .bind(kind)
        .fetch_all(pool)
        .await
        .map_err(|_| unreadable())?;
    let mut ratings = HashMap::new();
    for row in rows {
        let key: String = row.try_get(0).map_err(|_| unreadable())?;
        let value: String = row.try_get(1).map_err(|_| unreadable())?;
        if let Some(score) = json_score(&value) {
            ratings.insert(key, score);
        }
    }
    Ok(ratings)
}

fn json_score(value: &str) -> Option<i64> {
    let json: serde_json::Value = serde_json::from_str(value).ok()?;
    json.as_i64().or_else(|| {
        json.get("myRating")
            .or_else(|| json.get("score"))
            .and_then(serde_json::Value::as_i64)
    })
}

async fn tags(pool: &SqlitePool) -> AppResult<HashMap<String, Vec<String>>> {
    let rows = sqlx::query("SELECT releaseKey, tag FROM UserReleaseTags")
        .fetch_all(pool)
        .await
        .map_err(|_| unreadable())?;
    let mut tags: HashMap<String, Vec<String>> = HashMap::new();
    for row in rows {
        let key: String = row.try_get(0).map_err(|_| unreadable())?;
        let tag: String = row.try_get(1).map_err(|_| unreadable())?;
        tags.entry(key).or_default().push(tag);
    }
    Ok(tags)
}

async fn flags(
    pool: &SqlitePool,
    table: &'static str,
    column: &'static str,
) -> AppResult<HashSet<String>> {
    if !table_exists(pool, table).await? || !column_exists(pool, table, column).await? {
        return Ok(HashSet::new());
    }
    let rows = sqlx::query(&format!(
        "SELECT releaseKey FROM {table} WHERE {column} = 1"
    ))
    .fetch_all(pool)
    .await
    .map_err(|_| unreadable())?;
    let mut keys = HashSet::new();
    for row in rows {
        if let Ok(key) = row.try_get::<String, _>(0) {
            keys.insert(key);
        }
    }
    Ok(keys)
}

async fn column_exists(pool: &SqlitePool, table: &'static str, column: &str) -> AppResult<bool> {
    let rows = sqlx::query(&format!("PRAGMA table_info({table})"))
        .fetch_all(pool)
        .await
        .map_err(|_| unreadable())?;
    for row in rows {
        if row.try_get::<String, _>(1).ok().as_deref() == Some(column) {
            return Ok(true);
        }
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn reads_playtime_tags_and_skips_hidden_and_dlc() {
        let file = tempfile::NamedTempFile::new().unwrap();
        let pool = SqlitePoolOptions::new()
            .connect_with(
                SqliteConnectOptions::new()
                    .filename(file.path())
                    .create_if_missing(true),
            )
            .await
            .unwrap();
        for statement in [
            "CREATE TABLE GamePieceTypes (id INTEGER PRIMARY KEY, type TEXT)",
            "CREATE TABLE GamePieces (releaseKey TEXT, gamePieceTypeId INTEGER, value TEXT)",
            "CREATE TABLE GameTimes (releaseKey TEXT, minutesInGame INTEGER)",
            "CREATE TABLE UserReleaseTags (releaseKey TEXT, tag TEXT)",
            "CREATE TABLE UserReleaseProperties (releaseKey TEXT, isHidden INTEGER)",
            "CREATE TABLE ReleaseProperties (releaseKey TEXT, isDlc INTEGER)",
            "CREATE TABLE LibraryReleases (id INTEGER PRIMARY KEY, releaseKey TEXT, userId INTEGER)",
            "INSERT INTO LibraryReleases (releaseKey, userId) VALUES ('steam_10', 1), ('gog_99', 1), ('gog_7', 1)",
            "INSERT INTO GamePieceTypes (id, type) VALUES (1, 'title'), (2, 'myRating')",
            "INSERT INTO GamePieces (releaseKey, gamePieceTypeId, value) VALUES ('steam_10', 1, '{\"title\":\"Portal\"}'), ('steam_10', 2, '{\"myRating\":5}'), ('gog_99', 1, '{\"title\":\"Hidden\"}'), ('gog_7', 1, '{\"title\":\"Extra\"}'), ('gog_5', 1, '{\"title\":\"Not mine\"}')",
            "INSERT INTO GameTimes (releaseKey, minutesInGame) VALUES ('steam_10', 40), ('steam_10', 15)",
            "INSERT INTO UserReleaseTags (releaseKey, tag) VALUES ('steam_10', 'Completed'), ('steam_10', 'Rogue')",
            "INSERT INTO UserReleaseProperties (releaseKey, isHidden) VALUES ('gog_99', 1)",
            "INSERT INTO ReleaseProperties (releaseKey, isDlc) VALUES ('gog_7', 1)",
        ] {
            sqlx::query(statement).execute(&pool).await.unwrap();
        }
        drop(pool);

        let games = read(file.path()).await.unwrap();
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].title, "Portal");
        assert_eq!(games[0].store, Some(StoreSource::Steam));
        assert_eq!(games[0].store_id.as_deref(), Some("10"));
        assert_eq!(games[0].minutes, 40);
        assert_eq!(games[0].status, Some(crate::models::PlayStatus::Finished));
        assert_eq!(games[0].rating, Some(5));
        assert_eq!(games[0].collections, ["Rogue"]);
    }
}
