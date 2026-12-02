//! Matches foreign games onto the library and writes only what is still missing.

use std::collections::HashMap;
use std::path::Path;

use sqlx::SqlitePool;

use crate::catalog::matching::normalize;
use crate::db::{collections, progress, store_games};
use crate::error::AppResult;
use crate::models::{
    now_iso, GameProgress, LibraryImportKind, LibraryImportPreview, LibraryImportResult,
    PlayStatus, StoreSource,
};

use super::{load, ForeignGame};

struct LibraryGame {
    id: String,
    title: String,
    source: StoreSource,
    store_id: Option<String>,
    offset: i64,
    favorite: bool,
    last_played_at: Option<String>,
    status: Option<PlayStatus>,
    rating: Option<i64>,
    collections: Vec<String>,
}

struct Change {
    id: String,
    minutes: Option<i64>,
    favorite: bool,
    status: Option<PlayStatus>,
    rating: Option<i64>,
    collections: Vec<String>,
    last_played_at: Option<String>,
    /// When a newly finished game counts as finished: the last play date, if known.
    finished_at: Option<String>,
}

enum Decision {
    Skip,
    Add(ForeignGame),
    Update(Change),
}

pub async fn preview(
    pool: &SqlitePool,
    path: &Path,
    kind: LibraryImportKind,
) -> AppResult<LibraryImportPreview> {
    let games = load(path, kind).await?;
    let decisions = plan(pool, &games).await?;
    Ok(counts(kind, path, games.len(), &decisions))
}

pub async fn apply(
    pool: &SqlitePool,
    path: &Path,
    kind: LibraryImportKind,
) -> AppResult<LibraryImportResult> {
    let games = load(path, kind).await?;
    let decisions = plan(pool, &games).await?;
    let mut result = LibraryImportResult {
        skipped: decisions
            .iter()
            .filter(|decision| matches!(decision, Decision::Skip))
            .count(),
        ..LibraryImportResult::default()
    };
    let mut known = known_collections(pool).await?;
    for decision in decisions {
        match decision {
            Decision::Skip => {}
            Decision::Add(game) => {
                add(pool, &mut known, game).await?;
                result.added += 1;
            }
            Decision::Update(change) => {
                update(pool, &mut known, &change).await?;
                result.updated += 1;
            }
        }
    }
    Ok(result)
}

fn counts(
    kind: LibraryImportKind,
    path: &Path,
    found: usize,
    decisions: &[Decision],
) -> LibraryImportPreview {
    LibraryImportPreview {
        kind,
        path: path.to_string_lossy().into_owned(),
        found,
        updated: decisions
            .iter()
            .filter(|decision| matches!(decision, Decision::Update(_)))
            .count(),
        added: decisions
            .iter()
            .filter(|decision| matches!(decision, Decision::Add(_)))
            .count(),
        skipped: decisions
            .iter()
            .filter(|decision| matches!(decision, Decision::Skip))
            .count(),
    }
}

fn worth_adding(game: &ForeignGame) -> bool {
    game.minutes > 0
        || game.favorite
        || game.status.is_some()
        || game.rating.is_some()
        || !game.collections.is_empty()
        || game.last_played_at.is_some()
}

async fn plan(pool: &SqlitePool, games: &[ForeignGame]) -> AppResult<Vec<Decision>> {
    let library = library_games(pool).await?;
    let mut by_store: HashMap<(StoreSource, String), usize> = HashMap::new();
    let mut title_hits: HashMap<String, Vec<usize>> = HashMap::new();
    for (index, game) in library.iter().enumerate() {
        if let Some(store_id) = &game.store_id {
            by_store.insert((game.source, store_id.clone()), index);
        }
        title_hits
            .entry(normalize(&game.title))
            .or_default()
            .push(index);
    }
    let mut decisions = Vec::new();
    for game in games {
        let index = game
            .store
            .zip(game.store_id.clone())
            .and_then(|key| by_store.get(&key).copied())
            .or_else(|| {
                let hits = title_hits.get(&normalize(&game.title))?;
                (hits.len() == 1).then(|| hits[0])
            });
        let Some(index) = index else {
            decisions.push(
                if game.store.is_some() && game.store_id.is_some() && worth_adding(game) {
                    Decision::Add(game.clone())
                } else {
                    Decision::Skip
                },
            );
            continue;
        };
        decisions.push(update_of(&library[index], game));
    }
    Ok(decisions)
}

fn update_of(have: &LibraryGame, game: &ForeignGame) -> Decision {
    let minutes = (game.minutes > have.offset).then_some(game.minutes);
    let favorite = game.favorite && !have.favorite;
    let status = game.status.filter(|_| have.status.is_none());
    let rating = game.rating.filter(|_| have.rating.is_none());
    let collections: Vec<String> = game
        .collections
        .iter()
        .filter(|name| {
            !have
                .collections
                .iter()
                .any(|existing| existing.to_lowercase() == name.to_lowercase())
        })
        .cloned()
        .collect();
    let last_played_at = game.last_played_at.clone().filter(|imported| {
        have.last_played_at
            .as_ref()
            .is_none_or(|current| imported > current)
    });
    if minutes.is_none()
        && !favorite
        && status.is_none()
        && rating.is_none()
        && collections.is_empty()
        && last_played_at.is_none()
    {
        Decision::Skip
    } else {
        Decision::Update(Change {
            id: have.id.clone(),
            minutes,
            favorite,
            status,
            rating,
            collections,
            last_played_at,
            finished_at: game.last_played_at.clone(),
        })
    }
}

async fn library_games(pool: &SqlitePool) -> AppResult<Vec<LibraryGame>> {
    type LibraryRow = (
        String,
        String,
        String,
        Option<String>,
        i64,
        bool,
        Option<String>,
    );
    let rows: Vec<LibraryRow> = sqlx::query_as(
        "SELECT g.id, g.title, e.source_id, e.store_game_id, e.playtime_offset_minutes, e.favorite, \
           e.store_last_played_at \
         FROM library_entries e JOIN games g ON g.id = e.game_id",
    )
    .fetch_all(pool)
    .await?;
    let progress = progress::all(pool).await?;
    let progress: HashMap<String, _> = progress.into_iter().collect();
    let membership = collections::list(pool).await?;
    let mut games = Vec::new();
    for (id, title, source, store_id, offset, favorite, last_played_at) in rows {
        let Some(source) = StoreSource::parse(&source) else {
            continue;
        };
        let saved = progress.get(&id);
        let collections = membership
            .iter()
            .filter(|collection| collection.game_ids.iter().any(|game| game == &id))
            .map(|collection| collection.name.clone())
            .collect();
        games.push(LibraryGame {
            id,
            title,
            source,
            store_id,
            offset,
            favorite,
            last_played_at,
            status: saved.and_then(|saved| saved.status),
            rating: saved.and_then(|saved| saved.rating),
            collections,
        });
    }
    Ok(games)
}

async fn add(pool: &SqlitePool, known: &mut Known, game: ForeignGame) -> AppResult<()> {
    let Some(store) = game.store else {
        return Ok(());
    };
    let Some(store_id) = game.store_id.clone() else {
        return Ok(());
    };
    let upserted = store_games::upsert(
        pool,
        store,
        &store_games::StoreGameInput {
            store_game_id: store_id,
            title: game.title.clone(),
            playtime_minutes: Some(game.minutes.max(0)),
            last_played_at: game.last_played_at.clone(),
            ..store_games::StoreGameInput::default()
        },
    )
    .await?;
    let id = match upserted {
        store_games::Upsert::Added(id)
        | store_games::Upsert::Updated(id)
        | store_games::Upsert::Renamed(id) => id,
    };
    update(
        pool,
        known,
        &Change {
            id,
            minutes: None,
            favorite: game.favorite,
            status: game.status,
            rating: game.rating,
            collections: game.collections,
            last_played_at: None,
            finished_at: game.last_played_at,
        },
    )
    .await
}

async fn update(pool: &SqlitePool, known: &mut Known, change: &Change) -> AppResult<()> {
    if let Some(minutes) = change.minutes {
        sqlx::query(
            "UPDATE library_entries SET playtime_offset_minutes = ?1 \
             WHERE game_id = ?2 AND playtime_offset_minutes < ?1",
        )
        .bind(minutes)
        .bind(&change.id)
        .execute(pool)
        .await?;
    }
    if change.favorite {
        sqlx::query("UPDATE library_entries SET favorite = 1 WHERE game_id = ?1")
            .bind(&change.id)
            .execute(pool)
            .await?;
    }
    if let Some(last_played_at) = &change.last_played_at {
        sqlx::query(
            "UPDATE library_entries SET store_last_played_at = ?1 \
             WHERE game_id = ?2 AND (store_last_played_at IS NULL OR store_last_played_at < ?1)",
        )
        .bind(last_played_at)
        .bind(&change.id)
        .execute(pool)
        .await?;
    }
    if change.status.is_some() || change.rating.is_some() {
        let current = progress::get(pool, &change.id).await?;
        let kept = current.as_ref().and_then(|saved| saved.status);
        let status = kept.or(change.status);
        let rating = current
            .as_ref()
            .and_then(|saved| saved.rating)
            .or(change.rating);
        // The other launcher does not say when a game was finished. "Now" would put every
        // imported game into this year's review, so take the last play date, else none.
        let finished_at = match (kept, status) {
            (Some(PlayStatus::Finished), _) => current.and_then(|saved| saved.finished_at),
            (None, Some(PlayStatus::Finished)) => change.finished_at.clone(),
            _ => None,
        };
        progress::write(
            pool,
            &change.id,
            &GameProgress {
                status,
                rating,
                finished_at,
                updated_at: now_iso(),
            },
        )
        .await?;
    }
    ensure_collections(pool, known, &change.id, &change.collections).await
}

/// Collections by lower-case name, loaded once per import (a big library has thousands of games).
type Known = HashMap<String, String>;

async fn known_collections(pool: &SqlitePool) -> AppResult<Known> {
    Ok(collections::list(pool)
        .await?
        .into_iter()
        .map(|collection| (collection.name.to_lowercase(), collection.id))
        .collect())
}

async fn ensure_collections(
    pool: &SqlitePool,
    known: &mut Known,
    game_id: &str,
    names: &[String],
) -> AppResult<()> {
    for name in names {
        let wanted = name.to_lowercase();
        let id = if let Some(id) = known.get(&wanted) {
            id.clone()
        } else {
            // Over the limit or an invalid name: that collection is left out.
            let Ok(collection) = collections::create(pool, name).await else {
                continue;
            };
            known.insert(wanted, collection.id.clone());
            collection.id
        };
        collections::set_game(pool, &id, game_id, true).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::library::{self, add_manual};
    use crate::db::open_in_memory;
    use crate::models::{ManualGameInput, PlayStatus};

    fn foreign(title: &str) -> ForeignGame {
        ForeignGame {
            title: title.into(),
            store: None,
            store_id: None,
            minutes: 200,
            favorite: true,
            status: Some(PlayStatus::Finished),
            rating: Some(5),
            collections: vec!["Rogue".into()],
            last_played_at: Some("2024-01-02T00:00:00Z".into()),
        }
    }

    #[tokio::test]
    async fn fills_empty_fields_and_does_not_shrink_playtime() {
        let pool = open_in_memory().await.unwrap();
        let item = add_manual(
            &pool,
            &ManualGameInput {
                title: "Hades".into(),
                executable_path: "/games/Hades".into(),
                size_bytes: None,
            },
        )
        .await
        .unwrap();
        let mut game = foreign("Hades");
        let decisions = plan(&pool, &[game.clone()]).await.unwrap();
        assert!(matches!(decisions[0], Decision::Update { .. }));
        apply_decisions(&pool, decisions).await.unwrap();

        let again = library::require(&pool, &item.game.id).await.unwrap();
        assert!(again.entry.favorite);
        assert_eq!(again.entry.playtime_minutes, 200);
        assert_eq!(again.entry.play_status, Some(PlayStatus::Finished));
        assert_eq!(again.entry.rating, Some(5));
        // Finished when last played, not on the day of the import.
        let progress = progress::get(&pool, &item.game.id).await.unwrap().unwrap();
        assert_eq!(
            progress.finished_at.as_deref(),
            Some("2024-01-02T00:00:00Z")
        );
        let groups = collections::list(&pool).await.unwrap();
        assert_eq!(groups[0].name, "Rogue");
        assert_eq!(groups[0].game_ids, std::slice::from_ref(&item.game.id));

        game.minutes = 10;
        game.favorite = false;
        game.status = Some(PlayStatus::Abandoned);
        let decisions = plan(&pool, &[game]).await.unwrap();
        assert!(matches!(decisions[0], Decision::Skip));
    }

    #[tokio::test]
    async fn adds_a_missing_store_game() {
        let pool = open_in_memory().await.unwrap();
        let game = ForeignGame {
            store: Some(StoreSource::Steam),
            store_id: Some("10".into()),
            ..foreign("Portal")
        };
        apply_decisions(&pool, plan(&pool, &[game]).await.unwrap())
            .await
            .unwrap();
        let library = library::list(&pool).await.unwrap();
        assert_eq!(library.len(), 1);
        assert_eq!(library[0].entry.source, StoreSource::Steam);
        assert_eq!(library[0].entry.store_game_id.as_deref(), Some("10"));
        assert_eq!(library[0].entry.playtime_minutes, 200);
    }

    async fn apply_decisions(pool: &SqlitePool, decisions: Vec<Decision>) -> AppResult<()> {
        let mut known = known_collections(pool).await?;
        for decision in decisions {
            match decision {
                Decision::Skip => {}
                Decision::Add(game) => add(pool, &mut known, game).await?,
                Decision::Update(change) => update(pool, &mut known, &change).await?,
            }
        }
        Ok(())
    }
}
