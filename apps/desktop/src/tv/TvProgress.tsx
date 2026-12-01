import type { LibraryItem, PlayStatus } from "@cove/shared";
import { Star } from "lucide-react";
import { PLAY_STATUSES, playStatusLabel, useGameProgress } from "../features/GameProgress.tsx";
import { useMessages } from "../i18n/index.ts";
import { cx } from "../lib/cx.ts";

const CHOICE =
  "rounded-lg border px-4 py-3 text-base transition-colors duration-150 ease-out hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none";

/**
 * Status and stars on the TV game page: buttons instead of a select, so the
 * D-pad reaches every choice.
 */
export function TvProgress({ item }: { item: LibraryItem }) {
  const t = useMessages();
  const { status, rating, store } = useGameProgress(item);
  const choices: (PlayStatus | null)[] = [null, ...PLAY_STATUSES];

  return (
    <section aria-labelledby="tv-progress" className="flex flex-col gap-4">
      <h2 id="tv-progress" className="text-sm text-fg-muted">
        {t.progress.title}
      </h2>
      <div role="group" aria-label={t.progress.status} className="flex flex-wrap gap-3">
        {choices.map((choice) => (
          <button
            key={choice ?? "none"}
            type="button"
            aria-pressed={status === choice}
            onClick={() => void store(choice, rating)}
            className={cx(CHOICE, status === choice ? "border-accent bg-active text-fg" : "border-border text-fg-muted")}
          >
            {choice === null ? t.progress.none : playStatusLabel(t, choice)}
          </button>
        ))}
      </div>
      <div role="group" aria-label={t.progress.rating} className="flex items-center gap-2">
        {[1, 2, 3, 4, 5].map((n) => {
          const filled = rating !== null && n <= rating;
          return (
            <button
              key={n}
              type="button"
              aria-label={t.progress.stars(n)}
              aria-pressed={rating === n}
              onClick={() => void store(status, rating === n ? null : n)}
              className={cx(CHOICE, "border-border", filled ? "text-fg" : "text-fg-subtle")}
            >
              <Star aria-hidden fill={filled ? "currentColor" : "none"} />
            </button>
          );
        })}
        <span className="ml-2 text-base text-fg-muted">{rating === null ? t.progress.unrated : t.progress.stars(rating)}</span>
      </div>
    </section>
  );
}
