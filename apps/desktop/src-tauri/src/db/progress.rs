//! The user's own status ("Will ich spielen", "Durchgespielt" …) and rating per game.

use sqlx::SqlitePool;

use crate::error::{AppError, AppResult};
use crate::models::{now_iso, GameProgress, PlayStatus};

/// `status`, `rating`, `finished_at`, `updated_at`
type Row = (Option<String>, Option<i64>, Option<String>, String);

pub async fn get(pool: &SqlitePool, game_id: &str) -> AppResult<Option<GameProgress>> {
    let row: Option<Row> = sqlx::query_as(
        "SELECT status, rating, finished_at, updated_at FROM game_progress WHERE game_id = ?",
    )
    .bind(game_id)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(from_row))
}

fn from_row(
    (status, rating, finished_at, updated_at): (
        Option<String>,
        Option<i64>,
        Option<String>,
        String,
    ),
) -> GameProgress {
    GameProgress {
        status: status.as_deref().and_then(PlayStatus::parse),
        rating,
        finished_at,
        updated_at,
    }
}

/// Sets status and rating; both empty removes the row. Marking a game
/// finished remembers when (kept while it stays finished).
pub async fn set(
    pool: &SqlitePool,
    game_id: &str,
    status: Option<PlayStatus>,
    rating: Option<i64>,
) -> AppResult<Option<GameProgress>> {
    if rating.is_some_and(|r| !(1..=5).contains(&r)) {
        return Err(AppError::InvalidInput(tr!(
            "Die Bewertung geht von 1 bis 5 Sternen.",
            "Ratings go from 1 to 5 stars."
        )));
    }
    let now = now_iso();
    let before = get(pool, game_id).await?;
    let finished_at = match status {
        Some(PlayStatus::Finished) => before
            .and_then(|b| {
                b.finished_at
                    .filter(|_| b.status == Some(PlayStatus::Finished))
            })
            .or_else(|| Some(now.clone())),
        _ => None,
    };
    write(
        pool,
        game_id,
        &GameProgress {
            status,
            rating,
            finished_at,
            updated_at: now,
        },
    )
    .await?;
    get(pool, game_id).await
}

/// Writes progress as given (imports and the library sync keep the original times).
pub async fn write(pool: &SqlitePool, game_id: &str, progress: &GameProgress) -> AppResult<()> {
    if progress.status.is_none() && progress.rating.is_none() {
        sqlx::query("DELETE FROM game_progress WHERE game_id = ?")
            .bind(game_id)
            .execute(pool)
            .await?;
        return Ok(());
    }
    sqlx::query(
        "INSERT INTO game_progress (game_id, status, rating, finished_at, updated_at) VALUES (?, ?, ?, ?, ?) \
         ON CONFLICT (game_id) DO UPDATE SET status = excluded.status, rating = excluded.rating, \
           finished_at = excluded.finished_at, updated_at = excluded.updated_at",
    )
    .bind(game_id)
    .bind(progress.status.map(PlayStatus::as_str))
    .bind(progress.rating.filter(|r| (1..=5).contains(r)))
    .bind(progress.finished_at.as_deref().filter(|_| progress.status == Some(PlayStatus::Finished)))
    .bind(&progress.updated_at)
    .execute(pool)
    .await?;
    Ok(())
}

/// Every game's progress, by game id.
pub async fn all(pool: &SqlitePool) -> AppResult<Vec<(String, GameProgress)>> {
    #[allow(clippy::type_complexity)] // the row plus its game id
    let rows: Vec<(String, Option<String>, Option<i64>, Option<String>, String)> = sqlx::query_as(
        "SELECT game_id, status, rating, finished_at, updated_at FROM game_progress ORDER BY game_id",
    )
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(id, status, rating, finished_at, updated_at)| {
            (id, from_row((status, rating, finished_at, updated_at)))
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{library, open_in_memory};
    use crate::models::ManualGameInput;

    #[tokio::test]
    async fn status_rating_and_finish_time() {
        let pool = open_in_memory().await.unwrap();
        let item = library::add_manual(
            &pool,
            &ManualGameInput {
                title: "Lantern".into(),
                executable_path: "/games/lantern/run".into(),
                size_bytes: None,
            },
        )
        .await
        .unwrap();
        let id = item.game.id.as_str();
        assert!(set(&pool, id, None, Some(6)).await.is_err());
        let wish = set(&pool, id, Some(PlayStatus::WantToPlay), None)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            (wish.status, wish.rating, wish.finished_at),
            (Some(PlayStatus::WantToPlay), None, None)
        );
        let done = set(&pool, id, Some(PlayStatus::Finished), Some(4))
            .await
            .unwrap()
            .unwrap();
        let finished_at = done.finished_at.clone().unwrap();
        // Rating again keeps when it was finished.
        let rated = set(&pool, id, Some(PlayStatus::Finished), Some(5))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            (rated.rating, rated.finished_at.as_deref()),
            (Some(5), Some(finished_at.as_str()))
        );
        let entry = library::require(&pool, id).await.unwrap().entry;
        assert_eq!(
            (entry.play_status, entry.rating),
            (Some(PlayStatus::Finished), Some(5))
        );
        // Playing again forgets it; nothing left removes the row.
        let again = set(&pool, id, Some(PlayStatus::Playing), Some(5))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(again.finished_at, None);
        assert_eq!(set(&pool, id, None, None).await.unwrap(), None);
        assert_eq!(all(&pool).await.unwrap(), Vec::new());
        let entry = library::require(&pool, id).await.unwrap().entry;
        assert_eq!((entry.play_status, entry.rating), (None, None));
    }
}
