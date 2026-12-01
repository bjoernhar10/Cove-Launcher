import type { PlayStats } from "@cove/shared";
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api/index.ts";
import { GameCover } from "../components/game/GameCover.tsx";
import { ButtonLink } from "../components/ui/Button.tsx";
import { EmptyState, ErrorState, LoadingRegion, Skeleton } from "../components/ui/Feedback.tsx";
import { Select } from "../components/ui/Field.tsx";
import { Page, PageHeader, Section } from "../components/ui/Page.tsx";
import { useQuery } from "../hooks/useQuery.ts";
import { useMessages } from "../i18n/index.ts";
import { formatDate, formatMonthLong, formatNumber, formatPlaytime } from "../lib/format.ts";

function Tile({ label, children }: { label: string; children: string }) {
  return (
    <div className="rounded-lg border border-border px-4 py-3">
      <p className="text-xs text-fg-subtle">{label}</p>
      <p className="num mt-1 text-base font-medium text-fg">{children}</p>
    </div>
  );
}

function Review({ stats }: { stats: PlayStats }) {
  const t = useMessages();
  const busiest = stats.months.reduce<(typeof stats.months)[number] | null>(
    (best, month) => (month.minutes > (best?.minutes ?? 0) ? month : best),
    null,
  );
  const topMax = stats.topGames[0]?.minutes ?? 0;

  return (
    <>
      <p className="num text-xl font-semibold text-fg">{formatPlaytime(stats.totalMinutes)}</p>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label={t.stats.gamesPlayed}>{formatNumber(stats.gamesPlayed)}</Tile>
        <Tile label={t.year.days}>{formatNumber(stats.daysPlayed)}</Tile>
        <Tile label={t.stats.streak}>{t.stats.days(stats.longestStreakDays)}</Tile>
        <Tile label={t.stats.finished}>{formatNumber(stats.gamesFinished)}</Tile>
      </div>
      <p className="mt-3 text-sm text-fg-muted">
        {stats.longestSession &&
          t.stats.longestSession(
            formatPlaytime(stats.longestSession.minutes),
            stats.longestSession.title,
            formatDate(stats.longestSession.startedAt),
          )}{" "}
        {busiest && busiest.minutes > 0 && t.year.busiest(formatMonthLong(busiest.month))}
      </p>

      {stats.topGames.length > 0 && (
        <Section title={t.stats.topGames}>
          <ol className="flex flex-col">
            {stats.topGames.map((entry, index) => (
              <li key={entry.game.id} className="flex items-center gap-4 border-b border-border py-3 last:border-b-0">
                <span className="num w-6 shrink-0 text-right text-sm text-fg-subtle">{index + 1}</span>
                <GameCover game={entry.game} showTitle={false} className="w-10 shrink-0 rounded-md" />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex items-baseline justify-between gap-4">
                    <Link to={`/library/${entry.game.id}`} className="min-w-0 truncate text-sm font-medium text-fg hover:underline">
                      {entry.game.title}
                    </Link>
                    <span className="num shrink-0 text-sm text-fg-muted">{formatPlaytime(entry.minutes)}</span>
                  </div>
                  <div className="h-1 rounded-full bg-border" aria-hidden>
                    <div
                      className="h-1 rounded-full bg-accent"
                      style={{ width: `${String(topMax > 0 ? Math.max((entry.minutes / topMax) * 100, 1) : 0)}%` }}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      )}

      {stats.finishedGames.length > 0 && (
        <Section title={t.year.finishedTitle}>
          <ul className="flex flex-col">
            {stats.finishedGames.map((entry) => (
              <li key={entry.game.id} className="flex items-center gap-4 border-b border-border py-3 last:border-b-0">
                <GameCover game={entry.game} showTitle={false} className="w-10 shrink-0 rounded-md" />
                <div className="min-w-0">
                  <Link to={`/library/${entry.game.id}`} className="block truncate text-sm font-medium text-fg hover:underline">
                    {entry.game.title}
                  </Link>
                  {entry.finishedAt && <p className="text-xs text-fg-subtle">{t.year.finishedOn(formatDate(entry.finishedAt))}</p>}
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

export function YearPage() {
  const t = useMessages();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const query = useQuery(`year/${String(year)}`, () => api.stats.overview(year));
  const years = query.data?.years ?? [];
  const choices = [...new Set([year, ...years])].sort((a, b) => b - a);
  const empty =
    query.status === "success" && query.data.totalMinutes === 0 && query.data.finishedGames.length === 0;

  return (
    <Page>
      <PageHeader
        title={t.year.title(year)}
        description={t.year.description}
        actions={
          <div className="flex items-center gap-2">
            <ButtonLink to="/stats" variant="ghost">
              {t.year.back}
            </ButtonLink>
            <Select
              className="w-28"
              aria-label={t.stats.range}
              value={String(year)}
              onChange={(value) => {
                setYear(Number(value));
              }}
              options={choices.map((choice) => ({ value: String(choice), label: String(choice) }))}
            />
          </div>
        }
      />
      {query.status === "loading" && (
        <LoadingRegion label={t.year.loading}>
          <Skeleton className="h-10 w-40 rounded-lg" />
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-16 rounded-lg" />
            ))}
          </div>
        </LoadingRegion>
      )}
      {query.status === "error" && <ErrorState message={query.error} onRetry={query.retry} />}
      {empty && (
        <EmptyState icon={CalendarDays} title={t.year.emptyTitle} description={t.year.emptyDescription(year)} />
      )}
      {query.status === "success" && !empty && <Review stats={query.data} />}
    </Page>
  );
}
