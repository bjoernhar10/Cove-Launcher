import { useMessages } from "../i18n/index.ts";
import type { LibraryItem } from "@cove/shared";
import { Compass, Dices, ExternalLink, Library, Medal, Plus, Search, Star, Trophy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { api } from "../api/index.ts";
import { GameCard, GameCardSkeleton } from "../components/game/GameCard.tsx";
import { GameCover } from "../components/game/GameCover.tsx";
import { PlayButton } from "../components/game/PlayButton.tsx";
import { PatchBadge } from "../features/GameNews.tsx";
import { ScrollItem, ScrollRow } from "../components/game/ScrollRow.tsx";
import { Button, ButtonLink } from "../components/ui/Button.tsx";
import { Badge, EmptyState, ErrorState, LoadingRegion, ProgressBar, Skeleton } from "../components/ui/Feedback.tsx";
import { Page, Section } from "../components/ui/Page.tsx";
import { useQuery } from "../hooks/useQuery.ts";
import { formatDateShort, formatMoney, formatPercent, formatPlaytime, formatRelative } from "../lib/format.ts";
import { SOURCE_LABELS } from "../lib/labels.ts";
import { useDesign } from "../stores/preferences.ts";
import { invalidateQueries } from "../stores/query.ts";
import { errorMessage, toast } from "../stores/toasts.ts";
import { useUi } from "../stores/ui.ts";

function ContinueCard({ item }: { item: LibraryItem }) {
  const t = useMessages();
  const { game, entry } = item;
  return (
    <article className="group overflow-hidden rounded-lg border border-border bg-surface transition-colors duration-150 ease-out hover:border-border-strong">
      <Link to={`/library/${game.id}`} className="block focus-visible:-outline-offset-2" aria-label={t.home.openGame(game.title)}>
        <GameCover game={game} kind="header" aspect="landscape" titleSize="xl" className="rounded-none" />
      </Link>
      <div className="flex items-center gap-4 p-4">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-medium text-fg">{game.title}</h3>
          <p className="mt-1 truncate text-sm text-fg-muted">
            <span className="num">{formatPlaytime(entry.playtimeMinutes)}</span>
            {entry.lastPlayedAt && <> · {formatRelative(entry.lastPlayedAt)}</>}
          </p>
        </div>
        <PlayButton item={item} />
      </div>
    </article>
  );
}

/** Liquid Glass: the game played last, big, with a glass panel bottom left. */
function GlassHero({ item }: { item: LibraryItem }) {
  const t = useMessages();
  const { game, entry } = item;
  const [favorite, setFavorite] = useState(entry.favorite);
  const meta = [game.summary, formatPlaytime(entry.playtimeMinutes), entry.lastPlayedAt ? formatRelative(entry.lastPlayedAt) : null].filter(Boolean);

  async function toggleFavorite(): Promise<void> {
    const next = !favorite;
    setFavorite(next);
    try {
      await api.library.setFavorite(game.id, next);
      invalidateQueries();
    } catch (error: unknown) {
      setFavorite(!next);
      toast(errorMessage(error), "danger");
    }
  }

  return (
    <section data-glass-hero aria-label={game.title} className="mb-12">
      <div className="absolute inset-0">
        <GameCover game={game} kind="header" aspect="landscape" showTitle={false} className="h-full rounded-none" />
      </div>
      <div data-glass="panel" className="absolute bottom-8 left-8 w-[min(600px,calc(100%-64px))] p-6">
        <div className="flex gap-2">
          <Badge>{t.home.continueTitle}</Badge>
          <Badge>{SOURCE_LABELS[entry.source]}</Badge>
        </div>
        <h2 className="glass-hero-title mt-3 truncate text-fg">
          <Link to={`/library/${game.id}`} className="rounded-md">
            {game.title}
          </Link>
        </h2>
        <p className="num mt-2 line-clamp-2 text-sm text-fg-muted">{meta.join(" · ")}</p>
        <div className="mt-5 flex items-center gap-3">
          <PlayButton item={item} />
          <Button
            aria-pressed={favorite}
            icon={Star}
            iconOnly
            label={favorite ? t.game.favorite : t.library.favorite}
            onClick={() => void toggleFavorite()}
            className={favorite ? "[&_svg]:fill-current" : undefined}
          />
          <span className="flex-1" />
          {entry.achievements.total > 0 && (
            <span className="num text-sm text-fg-muted">
              Achievements {entry.achievements.unlocked} / {entry.achievements.total}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

/** Liquid Glass: the artwork with a glass bar at the bottom. */
function GlassContinueCard({ item }: { item: LibraryItem }) {
  const t = useMessages();
  const { game, entry } = item;
  return (
    <article data-glass-card>
      <Link to={`/library/${game.id}`} className="block focus-visible:-outline-offset-2" aria-label={t.home.openGame(game.title)}>
        <GameCover game={game} kind="header" aspect="square" titleSize="xl" className="rounded-none" />
      </Link>
      <div data-glass="panel" className="absolute inset-x-3 bottom-3 flex items-center gap-3 py-3 pr-3 pl-4">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-fg">{game.title}</h3>
          <p className="num truncate text-xs text-fg-muted">
            {formatPlaytime(entry.playtimeMinutes)}
            {entry.lastPlayedAt && <> · {formatRelative(entry.lastPlayedAt)}</>}
          </p>
        </div>
        <PlayButton item={item} iconOnly />
      </div>
    </article>
  );
}

function ContinuePlaying() {
  const t = useMessages();
  const query = useQuery("home/continue", api.home.getContinuePlaying);
  const glass = useDesign() === "glass";
  const openAddGame = useUi((s) => s.openAddGame);
  const setPickerOpen = useUi((s) => s.setPickerOpen);

  const hero = glass && query.status === "success" ? query.data[0] : undefined;
  // Liquid Glass shows the first game as the hero; the section holds the next ones.
  if (hero && query.status === "success" && query.data.length === 1) return <GlassHero item={hero} />;

  return (
    <>
    {hero && <GlassHero item={hero} />}
    <Section
      title={t.home.continueTitle}
      actions={
        query.status === "success" && query.data.length > 0 && !glass ? (
          <Button
            variant="ghost"
            size="sm"
            icon={Dices}
            onClick={() => {
              setPickerOpen(true);
            }}
          >
            {t.picker.button}
          </Button>
        ) : undefined
      }
    >
      {query.status === "loading" && (
        <LoadingRegion label={t.home.continueLoading} className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="overflow-hidden rounded-lg border border-border">
              <Skeleton className="aspect-video rounded-none" />
              <div className="flex items-center gap-4 p-4">
                <div className="flex-1">
                  <Skeleton className="h-5 w-2/3" />
                  <Skeleton className="mt-2 h-4 w-1/2" />
                </div>
                <Skeleton className="h-9 w-24" />
              </div>
            </div>
          ))}
        </LoadingRegion>
      )}
      {query.status === "error" && <ErrorState message={query.error} onRetry={query.retry} />}
      {query.status === "success" && query.data.length === 0 && (
        <div className="rounded-lg border border-border">
          <EmptyState
            icon={Library}
            title={t.home.welcomeTitle}
            description={t.home.welcomeText}
            actions={
              <>
                <ButtonLink to="/setup" icon={Search}>
                  {t.setup.findGames}
                </ButtonLink>
                <ButtonLink to="/settings/accounts">{t.home.connectStore}</ButtonLink>
                <Button
                  variant="primary"
                  icon={Plus}
                  onClick={() => {
                    openAddGame();
                  }}
                >
                  {t.palette.addGame}
                </Button>
              </>
            }
          />
        </div>
      )}
      {query.status === "success" && query.data.length > 0 && glass && (
        <div className="grid grid-cols-2 gap-5 xl:grid-cols-4">
          {query.data.slice(1, 5).map((item) => (
            <GlassContinueCard key={item.game.id} item={item} />
          ))}
        </div>
      )}
      {query.status === "success" && query.data.length > 0 && !glass && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {query.data.map((item) => (
            <ContinueCard key={item.game.id} item={item} />
          ))}
        </div>
      )}
    </Section>
    </>
  );
}

/** Liquid Glass: a dark glass panel around a home section. */
function GlassPanel({ children }: { children: ReactNode }) {
  return (
    <div data-glass="content" className="min-w-0 p-6">
      {children}
    </div>
  );
}

/** Recent announcements and patch notes of the games played last; nothing when there are none. */
function RecentNews({ panel = false }: { panel?: boolean }) {
  const t = useMessages();
  const news = useQuery("news/recent", api.library.recentNews);
  const library = useQuery("library", api.library.listLibrary);
  if (news.status !== "success" || library.status !== "success" || news.data.length === 0) return null;
  const games = new Map(library.data.map((item) => [item.game.id, item.game]));
  const section = (
    <Section title={t.news.homeTitle} description={t.news.homeText}>
      <ul className={panel ? "grid grid-cols-1" : "grid grid-cols-1 gap-x-8 md:grid-cols-2"}>
        {news.data.flatMap(({ gameId, item }) => {
          const game = games.get(gameId);
          if (!game) return [];
          return [
            <li key={`${gameId}/${item.id}`}>
              <Link
                to={`/library/${gameId}?tab=news&post=${encodeURIComponent(item.id)}`}
                className="flex items-center gap-3 border-b border-border py-3 transition-colors duration-150 ease-out hover:bg-hover focus-visible:outline-offset-0 md:-mx-2 md:px-2"
              >
                <GameCover game={game} aspect="square" showTitle={false} className="w-10 shrink-0 rounded-md" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-fg">{item.title}</span>
                    {item.patchNotes && <PatchBadge />}
                  </p>
                  <p className="truncate text-xs text-fg-muted">{game.title}</p>
                </div>
                <time dateTime={item.publishedAt} className="shrink-0 text-xs text-fg-subtle">
                  {formatRelative(item.publishedAt)}
                </time>
              </Link>
            </li>,
          ];
        })}
      </ul>
    </Section>
  );
  return panel ? <GlassPanel>{section}</GlassPanel> : section;
}

function RowSkeleton({ label }: { label: string }) {
  return (
    <LoadingRegion label={label} className="flex gap-5 overflow-hidden">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="w-40 shrink-0">
          <GameCardSkeleton />
        </div>
      ))}
    </LoadingRegion>
  );
}

function Recommended() {
  const t = useMessages();
  const query = useQuery("home/recommended", api.home.getRecommendations);
  return (
    <ScrollRow title={t.home.recommendedTitle} description={t.home.recommendedText}>
      {query.status === "loading" && <RowSkeleton label={t.home.recommendedLoading} />}
      {query.status === "error" && <ErrorState message={query.error} onRetry={query.retry} />}
      {query.status === "success" && query.data.length === 0 && (
        <div className="w-full rounded-lg border border-border">
          <EmptyState
            compact
            icon={Compass}
            title={t.home.recommendedEmpty}
            description={t.home.recommendedEmptyText}
            actions={<ButtonLink to="/catalogue">{t.home.browseCatalogue}</ButtonLink>}
          />
        </div>
      )}
      {query.status === "success" &&
        query.data.map((rec) => (
          <ScrollItem key={rec.game.id}>
            <GameCard game={rec.game} to={`/catalogue/${rec.game.id}`} meta={rec.reason} />
          </ScrollItem>
        ))}
    </ScrollRow>
  );
}

function Discover() {
  const t = useMessages();
  const query = useQuery("home/discover", api.home.getDiscover);
  return (
    <ScrollRow title={t.home.discoverTitle} description={t.home.discoverText}>
      {query.status === "loading" && <RowSkeleton label={t.home.discoverLoading} />}
      {query.status === "error" && <ErrorState message={query.error} onRetry={query.retry} />}
      {query.status === "success" && query.data.length === 0 && (
        <p className="py-6 text-sm text-fg-muted">{t.home.discoverEmpty}</p>
      )}
      {query.status === "success" &&
        query.data.map((rec) => (
          <ScrollItem key={rec.game.id}>
            <GameCard game={rec.game} to={`/catalogue/${rec.game.id}`} meta={rec.reason} />
          </ScrollItem>
        ))}
    </ScrollRow>
  );
}

/** Discounted games from the wishlist; nothing when there are none (or prices can't be had). */
function WishlistDeals() {
  const t = useMessages();
  const query = useQuery("wishlist", api.wishlist.list);
  if (query.status !== "success") return null;
  const deals = query.data.filter((item) => (item.price?.best?.cut ?? 0) > 0);
  if (deals.length === 0) return null;
  return (
    <ScrollRow title={t.home.dealsTitle} description={t.home.dealsText}>
      {deals.map(({ game, price }) => {
        const best = price?.best;
        return (
          <ScrollItem key={game.id}>
            <GameCard
              game={game}
              to={`/catalogue/${game.id}`}
              meta={best ? `−${formatPercent(best.cut / 100)} · ${formatMoney(best.price.amount, best.price.currency)}` : undefined}
            />
          </ScrollItem>
        );
      })}
    </ScrollRow>
  );
}

/** Liquid Glass: the wishlist deals as a list in a glass panel; nothing when there are none. */
function GlassDeals() {
  const t = useMessages();
  const query = useQuery("wishlist", api.wishlist.list);
  if (query.status !== "success") return null;
  const deals = query.data.filter((item) => (item.price?.best?.cut ?? 0) > 0);
  if (deals.length === 0) return null;
  return (
    <GlassPanel>
      <Section title={t.home.dealsTitle} description={t.home.dealsText}>
        <ul>
          {deals.slice(0, 5).map(({ game, price }) => {
            const best = price?.best;
            if (!best) return null;
            return (
              <li key={game.id}>
                <Link
                  to={`/catalogue/${game.id}`}
                  className="flex items-center gap-4 border-b border-border py-3 transition-colors duration-150 ease-out last:border-b-0 hover:bg-hover focus-visible:outline-offset-0"
                >
                  <GameCover game={game} aspect="square" showTitle={false} className="w-12 shrink-0 rounded-md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-fg">{game.title}</p>
                    <p className="num truncate text-xs text-fg-muted">
                      {t.home.dealInstead(formatMoney(best.regular.amount, best.regular.currency), best.shop)}
                    </p>
                  </div>
                  <Badge>−{formatPercent(best.cut / 100)}</Badge>
                  <span className="num text-base font-semibold text-fg">{formatMoney(best.price.amount, best.price.currency)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Section>
    </GlassPanel>
  );
}

const GAMERPOWER_URL = "https://www.gamerpower.com";

/** Games free to keep for a while (Epic, GOG, others through GamerPower); opens the page to claim them. */
function FreeGames() {
  const t = useMessages();
  const query = useQuery("free-games", api.wishlist.freeGames);
  if (query.status !== "success" || query.data.length === 0) return null;
  return (
    <ScrollRow
      title={t.home.freeTitle}
      description={t.home.freeText}
      extraActions={
        query.data.some((free) => free.id.startsWith("gp:")) ? (
          <Button variant="ghost" size="sm" icon={ExternalLink} onClick={() => void api.system.openExternal(GAMERPOWER_URL)}>
            {t.home.freeCredit}
          </Button>
        ) : undefined
      }
    >
      {query.data.map((free) => {
        const store = free.shop;
        const when = free.upcoming
          ? free.startsAt
            ? t.home.freeFrom(store, formatDateShort(free.startsAt))
            : store
          : free.endsAt
            ? t.home.freeUntil(store, formatDateShort(free.endsAt))
            : t.home.freeNow(store);
        return (
          <ScrollItem key={free.id}>
            <button
              type="button"
              onClick={() => void api.system.openExternal(free.url)}
              aria-label={t.home.freeOpen(free.title, store)}
              className="group block w-full rounded-lg text-left focus-visible:outline-offset-4"
            >
              <GameCover
                game={{ id: free.id, title: free.title, artwork: { cover: free.cover, header: { url: null, alt: "" }, screenshots: [] } }}
                className="border border-border transition-colors duration-150 ease-out group-hover:border-border-strong"
              />
              <span className="mt-3 block min-w-0">
                <span className="block truncate text-sm font-medium text-fg">{free.title}</span>
                <span className="mt-1 block truncate text-xs text-fg-muted">{when}</span>
              </span>
            </button>
          </ScrollItem>
        );
      })}
    </ScrollRow>
  );
}

function RecentAchievements() {
  const t = useMessages();
  const query = useQuery("home/achievements", api.home.getRecentAchievements);
  return (
    <Section title={t.home.achievementsTitle}>
      {query.status === "loading" && (
        <LoadingRegion label={t.home.achievementsLoading} className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 border-b border-border py-3">
              <Skeleton className="size-10" />
              <div className="flex-1">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="mt-2 h-3 w-1/3" />
              </div>
            </div>
          ))}
        </LoadingRegion>
      )}
      {query.status === "error" && <ErrorState message={query.error} onRetry={query.retry} />}
      {query.status === "success" && query.data.length === 0 && (
        <div className="rounded-lg border border-border">
          <EmptyState compact icon={Trophy} title={t.home.achievementsEmpty} description={t.home.achievementsEmptyText} />
        </div>
      )}
      {query.status === "success" && query.data.length > 0 && (
        <ul className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
          {query.data.map(({ achievement, game }) => (
            <li key={achievement.id}>
              <Link
                to={`/library/${game.id}?tab=achievements`}
                className="flex items-center gap-3 border-b border-border py-3 transition-colors duration-150 ease-out hover:bg-hover focus-visible:outline-offset-0 md:-mx-2 md:px-2"
              >
                <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-accent-text">
                  <Trophy aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-fg">{achievement.title}</p>
                  <p className="truncate text-xs text-fg-muted">{game.title}</p>
                </div>
                {achievement.unlockedAt && (
                  <time dateTime={achievement.unlockedAt} className="shrink-0 text-xs text-fg-subtle">
                    {formatRelative(achievement.unlockedAt)}
                  </time>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function CoveAchievements() {
  const t = useMessages();
  const query = useQuery("home/cove-achievements", api.accounts.listCoveAchievements);
  return (
    <Section title={t.home.coveTitle}>
      {query.status === "loading" && (
        <LoadingRegion label={t.home.coveLoading} className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </LoadingRegion>
      )}
      {query.status === "error" && <ErrorState message={query.error} onRetry={query.retry} />}
      {query.status === "success" && query.data.length === 0 && (
        <div className="rounded-lg border border-border">
          <EmptyState compact icon={Medal} title={t.home.coveEmpty} description={t.home.coveEmptyText} />
        </div>
      )}
      {query.status === "success" && query.data.length > 0 && (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {query.data.map((a) => (
            <li key={a.id} className="rounded-xl border border-border bg-surface p-4">
              <div className="flex items-start gap-3">
                <Medal aria-hidden className={a.unlockedAt ? "shrink-0 text-accent-text" : "shrink-0 text-fg-subtle"} />
                <div className="min-w-0 flex-1">
                  <p className={a.unlockedAt ? "truncate text-sm font-medium text-fg" : "truncate text-sm font-medium text-fg-muted"}>{a.title}</p>
                  <p className="text-xs text-fg-subtle">{a.description}</p>
                </div>
              </div>
              {a.unlockedAt ? (
                <p className="mt-3 text-xs text-fg-muted">
                  {t.home.unlocked} <time dateTime={a.unlockedAt}>{formatRelative(a.unlockedAt)}</time>
                </p>
              ) : (
                <div className="mt-3">
                  <p className="num text-xs text-fg-muted">
                    {a.current} / {a.target}
                  </p>
                  <ProgressBar value={a.current} max={a.target} label={t.home.progressOf(a.title)} className="mt-2" />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function HomePage() {
  const glass = useDesign() === "glass";
  return (
    <Page>
      <h1 className="sr-only">Home</h1>
      <ContinuePlaying />
      {glass ? (
        <div className="mt-12 grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
          <GlassDeals />
          <RecentNews panel />
        </div>
      ) : (
        <>
          <RecentNews />
          <WishlistDeals />
        </>
      )}
      <FreeGames />
      <Recommended />
      <Discover />
      <RecentAchievements />
      <CoveAchievements />
    </Page>
  );
}
