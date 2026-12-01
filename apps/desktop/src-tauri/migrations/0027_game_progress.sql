-- The user's own progress and rating per game. Rows point at games (like
-- notes), so they stay when a game leaves the library and comes back.
CREATE TABLE game_progress (
    game_id     TEXT PRIMARY KEY REFERENCES games (id) ON DELETE CASCADE,
    -- wantToPlay, playing, finished, abandoned; NULL = no status
    status      TEXT CHECK (status IN ('wantToPlay', 'playing', 'finished', 'abandoned')),
    -- 1 to 5 stars; NULL = not rated
    rating      INTEGER CHECK (rating BETWEEN 1 AND 5),
    -- When the game was marked finished (statistics: finished this year)
    finished_at TEXT,
    updated_at  TEXT NOT NULL
);
