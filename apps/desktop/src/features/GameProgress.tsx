import type { LibraryItem, PlayStatus } from "@cove/shared";
import { Star } from "lucide-react";
import { useState } from "react";
import { api } from "../api/index.ts";
import { Select } from "../components/ui/Field.tsx";
import { useMessages, type Messages } from "../i18n/index.ts";
import { cx } from "../lib/cx.ts";
import { invalidateQueries } from "../stores/query.ts";
import { errorMessage, toast } from "../stores/toasts.ts";

export const PLAY_STATUSES: readonly PlayStatus[] = ["wantToPlay", "playing", "finished", "abandoned"];

export function playStatusLabel(t: Messages, status: PlayStatus): string {
  return t.progress[status];
}

export interface ProgressState {
  status: PlayStatus | null;
  rating: number | null;
  store: (status: PlayStatus | null, rating: number | null) => Promise<void>;
}

interface Pending {
  gameId: string;
  status: PlayStatus | null;
  rating: number | null;
  /** What the item said when this was chosen. */
  baseStatus: PlayStatus | null;
  baseRating: number | null;
}

/**
 * The user's status and rating of a game, shown at once when changed. The
 * choice is only shown while the item still says what it said before; once
 * the item changes (the saved value, or one from the library sync) the item
 * wins. No remount, so the focus stays on the button that was pressed.
 */
export function useGameProgress(item: LibraryItem): ProgressState {
  const gameId = item.game.id;
  const { playStatus, rating: itemRating } = item.entry;
  const [pending, setPending] = useState<Pending | null>(null);
  const current = pending?.gameId === gameId && pending.baseStatus === playStatus && pending.baseRating === itemRating ? pending : null;
  const status = current ? current.status : playStatus;
  const rating = current ? current.rating : itemRating;

  async function store(nextStatus: PlayStatus | null, nextRating: number | null): Promise<void> {
    setPending({ gameId, status: nextStatus, rating: nextRating, baseStatus: playStatus, baseRating: itemRating });
    try {
      await api.library.setProgress(gameId, nextStatus, nextRating);
      invalidateQueries();
    } catch (error: unknown) {
      setPending(null);
      toast(errorMessage(error), "danger");
    }
  }

  return { status, rating, store };
}

/** "Fortschritt" on the overview tab: the user's own status and 1 to 5 stars. */
export function GameProgress({ item }: { item: LibraryItem }) {
  const t = useMessages();
  const { status, rating, store } = useGameProgress(item);

  return (
    <section aria-labelledby="progress-title">
      <h2 id="progress-title" className="text-base font-semibold text-fg">
        {t.progress.title}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">{t.progress.hint}</p>
      <div className="mt-3 flex flex-col gap-3">
        <Select<PlayStatus | "none">
          aria-label={t.progress.status}
          value={status ?? "none"}
          options={[
            { value: "none", label: t.progress.none },
            ...PLAY_STATUSES.map((s) => ({ value: s, label: playStatusLabel(t, s) })),
          ]}
          onChange={(value) => void store(value === "none" ? null : value, rating)}
        />
        <div role="group" aria-label={t.progress.rating} className="flex items-center gap-1" title={t.progress.starsHint}>
          {[1, 2, 3, 4, 5].map((n) => {
            const filled = rating !== null && n <= rating;
            return (
              <button
                key={n}
                type="button"
                aria-label={t.progress.stars(n)}
                aria-pressed={rating === n}
                onClick={() => void store(status, rating === n ? null : n)}
                className={cx(
                  "rounded-md p-1 transition-colors duration-150 ease-out hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none",
                  filled ? "text-fg" : "text-fg-subtle",
                )}
              >
                <Star aria-hidden fill={filled ? "currentColor" : "none"} />
              </button>
            );
          })}
          <span className="ml-2 text-sm text-fg-muted">{rating === null ? t.progress.unrated : t.progress.stars(rating)}</span>
        </div>
      </div>
    </section>
  );
}
