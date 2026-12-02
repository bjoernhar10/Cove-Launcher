import { localized, useMessages } from "../i18n/index.ts";
import type { Collection, LibraryItem, TimeToBeat } from "@cove/shared";
import { Dices, Folder, Hourglass, LayoutGrid, Library, List, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { memo, useCallback, useMemo, useRef, useState, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api/index.ts";
import { AchievementMeter } from "../components/game/AchievementMeter.tsx";
import { COVER_GRID, GameCardSkeleton } from "../components/game/GameCard.tsx";
import { GameCover } from "../components/game/GameCover.tsx";
import { PlayButton } from "../components/game/PlayButton.tsx";
import { VirtualGrid } from "../components/game/VirtualGrid.tsx";
import { Button, ButtonLink } from "../components/ui/Button.tsx";
import { EmptyState, ErrorState, LoadingRegion, Skeleton } from "../components/ui/Feedback.tsx";
import { Page, PageHeader } from "../components/ui/Page.tsx";
import { Popover, RadioOption } from "../components/ui/Popover.tsx";
import { Segmented } from "../components/ui/Segmented.tsx";
import { CollectionNameDialog, DeleteCollectionDialog } from "../features/CollectionDialogs.tsx";
import { CollectionMenu, type MenuAnchor } from "../features/CollectionMenu.tsx";
import { PLAY_STATUSES, playStatusLabel } from "../features/GameProgress.tsx";
import { inBand, LENGTHS } from "../lib/lengths.ts";
import { useMainVirtualizer, VIRTUALIZE_FROM } from "../hooks/useMainVirtualizer.ts";
import { useQuery } from "../hooks/useQuery.ts";
import { cx } from "../lib/cx.ts";
import { inTauri, isMac } from "../lib/env.ts";
import { popupNativeMenu } from "../components/layout/macWindow.ts";
import { formatNumber, formatPlaytime, formatRelative } from "../lib/format.ts";
import { SOURCE_LABELS } from "../lib/labels.ts";
import {
  collectionGroup,
  usePreferences,
  type BuiltinGroup,
  type LengthFilter,
  type ProgressFilter,
  type LibraryGroup,
} from "../stores/preferences.ts";
import { invalidateQueries } from "../stores/query.ts";
import { errorMessage, toast } from "../stores/toasts.ts";
import { useUi } from "../stores/ui.ts";

const STATUS_GROUPS: BuiltinGroup[] = ["all", "installed", "favorites"];
const STORE_GROUPS: BuiltinGroup[] = ["steam", "gog", "epic", "amazon", "manual"];
const GROUPS: BuiltinGroup[] = [...STATUS_GROUPS, ...STORE_GROUPS];

function isBuiltin(group: LibraryGroup): group is BuiltinGroup {
  return !group.startsWith("collection:");
}

function groupLabel(group: BuiltinGroup): string {
  return group === "all" || group === "installed" || group === "favorites" ? GROUP_LABELS[group] : SOURCE_LABELS[group];
}

const GROUP_LABELS = localized((m) => m.library.groups);

function matchesGroup(item: LibraryItem, group: BuiltinGroup): boolean {
  if (group === "all") return true;
  if (group === "installed") return item.entry.installed;
  if (group === "favorites") return item.entry.favorite;
  return item.entry.source === group;
}

const LENGTH_LABELS: Record<LengthFilter, string> = localized((m) => m.timeToBeat.lengths);

function LengthPopover({ value, onChange }: { value: LengthFilter; onChange: (value: LengthFilter) => void }) {
  const t = useMessages();
  return (
    <Popover label={t.timeToBeat.filter} value={value === "any" ? undefined : LENGTH_LABELS[value]} active={value !== "any"} align="end">
      <div className="flex flex-col gap-1 p-1">
        {(["any", ...LENGTHS.map((l) => l.value)] as const).map((option) => (
          <RadioOption
            key={option}
            name="library-length"
            label={LENGTH_LABELS[option]}
            checked={value === option}
            onSelect={() => {
              onChange(option);
            }}
          />
        ))}
        <p className="max-w-56 px-2 pt-2 pb-1 text-xs text-fg-muted">{t.timeToBeat.filterHint}</p>
      </div>
    </Popover>
  );
}

function ProgressPopover({ value, onChange }: { value: ProgressFilter; onChange: (value: ProgressFilter) => void }) {
  const t = useMessages();
  const label = (option: ProgressFilter): string =>
    option === "any" ? t.progress.anyStatus : option === "none" ? t.progress.none : playStatusLabel(t, option);
  return (
    <Popover label={t.progress.filter} value={value === "any" ? undefined : label(value)} active={value !== "any"} align="end">
      <div className="flex flex-col gap-1 p-1">
        {(["any", ...PLAY_STATUSES, "none"] as const).map((option) => (
          <RadioOption
            key={option}
            name="library-progress"
            label={label(option)}
            checked={value === option}
            onSelect={() => {
              onChange(option);
            }}
          />
        ))}
      </div>
    </Popover>
  );
}

const EMPTY_GROUP: Record<BuiltinGroup, { title: string; description: string }> = localized((m) => m.library.emptyGroup);

const CHIP = "inline-flex h-8 items-center gap-2 rounded-md px-3 text-sm transition-colors duration-150 ease-out";
const CHIP_IDLE = "text-fg-muted hover:bg-hover hover:text-fg";

type FavoriteHandler = (item: LibraryItem, favorite: boolean) => void;
/** Opens the collections menu of a game (right-click or the context-menu key). */
type MenuHandler = (item: LibraryItem, anchor: MenuAnchor) => void;

/** Where a context menu opens: at the pointer, or at the element when the keyboard asked for it. */
function menuAnchor(event: MouseEvent<HTMLElement>): MenuAnchor {
  if (event.clientX !== 0 || event.clientY !== 0) return { x: event.clientX, y: event.clientY };
  const target = event.target instanceof HTMLElement ? event.target : event.currentTarget;
  const rect = target.getBoundingClientRect();
  return { x: rect.left + 16, y: rect.top + 16 };
}

function FavoriteButton({ item, onToggle, quiet = false }: { item: LibraryItem; onToggle: FavoriteHandler; quiet?: boolean }) {
  const t = useMessages();
  const { favorite } = item.entry;
  return (
    <button
      type="button"
      aria-pressed={favorite}
      aria-label={favorite ? t.library.unfavoriteTitle(item.game.title) : t.library.favoriteTitle(item.game.title)}
      title={favorite ? t.library.unfavorite : t.library.favorite}
      onClick={() => {
        onToggle(item, !favorite);
      }}
      className={cx(
        "inline-flex size-8 items-center justify-center rounded-md transition-colors duration-150 ease-out hover:bg-hover",
        favorite ? "text-accent-text" : "text-fg-subtle hover:text-fg",
        // Grid cards show the star of a non-favourite only on hover or focus.
        quiet && !favorite && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100",
      )}
    >
      <Star aria-hidden className={favorite ? "fill-current" : undefined} />
    </button>
  );
}

interface GameRowProps {
  item: LibraryItem;
  onFavorite: FavoriteHandler;
  onMenu: MenuHandler;
}

const GridCard = memo(function GridCard({ item, onFavorite, onMenu }: GameRowProps) {
  const t = useMessages();
  const { game, entry } = item;
  return (
    <div
      className="group relative"
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(item, menuAnchor(event));
      }}
    >
      <Link to={`/library/${game.id}`} aria-label={game.title} className="block rounded-lg focus-visible:outline-offset-4">
        <GameCover game={game} className="border border-border transition-colors duration-150 ease-out group-hover:border-border-strong" />
      </Link>
      {/* Liquid Glass only (glass.css); the store is also in the list view. */}
      <span data-cover-badge aria-hidden>
        {SOURCE_LABELS[entry.source]}
      </span>
      <div className="absolute top-2 right-2 opacity-0 transition-opacity duration-150 ease-out group-focus-within:opacity-100 group-hover:opacity-100">
        <PlayButton item={item} size="sm" iconOnly />
      </div>
      <div className="mt-3 flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-fg">{game.title}</p>
          <p className="num mt-1 truncate text-xs text-fg-muted">
            {formatPlaytime(entry.playtimeMinutes)}
            {!entry.installed && ` · ${t.library.notInstalled}`}
            {entry.matchStatus === "pending" && ` · ${t.library.checkMatch}`}
          </p>
        </div>
        <FavoriteButton item={item} onToggle={onFavorite} quiet />
      </div>
    </div>
  );
});

/** Height of one list row in px (40px thumbnail + 2 × 8px padding + 1px border). */
const LIST_ROW_HEIGHT = 57;

const ListRow = memo(function ListRow({ item, onFavorite, onMenu, note }: GameRowProps & { note: boolean }) {
  const t = useMessages();
  const { game, entry } = item;
  return (
    <tr
      style={{ height: LIST_ROW_HEIGHT }}
      className="border-b border-border transition-colors duration-150 ease-out last:border-b-0 hover:bg-hover"
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(item, menuAnchor(event));
      }}
    >
      <td className="py-2 pr-4 pl-4">
        <Link to={`/library/${game.id}`} className="flex items-center gap-3 rounded-md">
          <GameCover game={game} aspect="square" showTitle={false} className="w-10 shrink-0 rounded-md" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-fg">{game.title}</span>
            <span className="block truncate text-xs text-fg-subtle">
              {entry.installed ? t.library.installed : t.library.notInstalled}
              {entry.playStatus && ` · ${playStatusLabel(t, entry.playStatus)}`}
              {entry.rating !== null && ` · ${t.progress.stars(entry.rating)}`}
              {note && ` · ${t.notes.marker}`}
            </span>
          </span>
        </Link>
      </td>
      <td className="px-4 text-sm whitespace-nowrap text-fg-muted">{SOURCE_LABELS[entry.source]}</td>
      <td className="num px-4 text-sm whitespace-nowrap text-fg-muted">{formatPlaytime(entry.playtimeMinutes)}</td>
      <td className="px-4 text-sm whitespace-nowrap text-fg-muted">{entry.lastPlayedAt ? formatRelative(entry.lastPlayedAt) : "—"}</td>
      <td className="w-44 px-4">
        <AchievementMeter progress={entry.achievements} />
      </td>
      <td className="py-2 pr-4 pl-2">
        <div className="flex items-center justify-end gap-1">
          <FavoriteButton item={item} onToggle={onFavorite} />
          <PlayButton item={item} size="sm" />
        </div>
      </td>
    </tr>
  );
});

function LibraryTable({
  items,
  notes,
  onFavorite,
  onMenu,
}: {
  items: LibraryItem[];
  /** Games with a note. */
  notes: ReadonlySet<string>;
  onFavorite: FavoriteHandler;
  onMenu: MenuHandler;
}) {
  const t = useMessages();
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const virtual = items.length > VIRTUALIZE_FROM;
  const virtualizer = useMainVirtualizer({ listRef: bodyRef, count: virtual ? items.length : 0, estimateSize: LIST_ROW_HEIGHT, overscan: 8 });
  const rows = virtualizer.getVirtualItems();
  const margin = virtualizer.options.scrollMargin;
  // Spacer rows keep the scroll height without rendering every game.
  const before = virtual ? (rows[0]?.start ?? margin) - margin : 0;
  const after = virtual ? virtualizer.getTotalSize() - ((rows.at(-1)?.end ?? margin) - margin) : 0;
  const visible = virtual ? rows.flatMap((row) => items[row.index] ?? []) : items;

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <table className="w-full border-collapse text-left" aria-rowcount={items.length + 1}>
        <thead>
          <tr className="border-b border-border text-xs text-fg-subtle">
            <th scope="col" className="py-3 pl-4 font-medium">{t.library.colGame}</th>
            <th scope="col" className="px-4 font-medium">{t.library.colSource}</th>
            <th scope="col" className="px-4 font-medium">{t.library.colPlaytime}</th>
            <th scope="col" className="px-4 font-medium">{t.library.colLastPlayed}</th>
            <th scope="col" className="px-4 font-medium">{t.library.colProgress}</th>
            <th scope="col" className="pr-4">
              <span className="sr-only">{t.palette.actions}</span>
            </th>
          </tr>
        </thead>
        <tbody ref={bodyRef}>
          {before > 0 && <tr aria-hidden style={{ height: before }} />}
          {visible.map((item) => (
            <ListRow key={item.game.id} item={item} note={notes.has(item.game.id)} onFavorite={onFavorite} onMenu={onMenu} />
          ))}
          {after > 0 && <tr aria-hidden style={{ height: after }} />}
        </tbody>
      </table>
    </div>
  );
}

export function LibraryPage() {
  const t = useMessages();
  const query = useQuery("library", api.library.listLibrary);
  const view = usePreferences((s) => s.libraryView);
  const setView = usePreferences((s) => s.setLibraryView);
  const collectionsQuery = useQuery("collections", api.collections.list);
  const notesQuery = useQuery("notes", api.library.notes);
  const noted = useMemo(() => new Set(Object.keys(notesQuery.data ?? {})), [notesQuery.data]);
  const storedGroup = usePreferences((s) => s.libraryGroup);
  const setGroup = usePreferences((s) => s.setLibraryGroup);
  const length = usePreferences((s) => s.libraryLength);
  const setLength = usePreferences((s) => s.setLibraryLength);
  const progress = usePreferences((s) => s.libraryProgress);
  const setProgress = usePreferences((s) => s.setLibraryProgress);
  const openAddGame = useUi((s) => s.openAddGame);
  const [menu, setMenu] = useState<{ item: LibraryItem; anchor: MenuAnchor } | null>(null);
  const [naming, setNaming] = useState<{ collection: Collection | null } | null>(null);
  const [deleting, setDeleting] = useState<Collection | null>(null);

  const collections = useMemo(
    () => (collectionsQuery.status === "success" ? collectionsQuery.data : []),
    [collectionsQuery.status, collectionsQuery.data],
  );
  const collection = collections.find((c) => collectionGroup(c.id) === storedGroup) ?? null;
  // A stored collection that is gone (or not loaded yet) shows the whole library.
  const group: BuiltinGroup = isBuiltin(storedGroup) ? storedGroup : "all";
  const { update } = query;
  const setFavorite = useCallback<FavoriteHandler>(
    (item, favorite) => {
      update((items) => items.map((i) => (i.game.id === item.game.id ? { ...i, entry: { ...i.entry, favorite } } : i)));
      api.library.setFavorite(item.game.id, favorite).then(
        () => {
          invalidateQueries();
        },
        (error: unknown) => {
          toast(errorMessage(error), "danger");
          invalidateQueries();
        },
      );
    },
    [update],
  );
  const navigate = useNavigate();
  const openMenu = useCallback<MenuHandler>(
    (item, anchor) => {
      if (!isMac || !inTauri) {
        setMenu({ item, anchor });
        return;
      }
      // macOS: the system's own context menu; collections still open Cove's panel.
      popupNativeMenu([
        { text: t.macMenu.open, action: () => void navigate(`/library/${item.game.id}`) },
        {
          text: t.macMenu.favorite,
          checked: item.entry.favorite,
          action: () => {
            setFavorite(item, !item.entry.favorite);
          },
        },
        "separator",
        {
          text: t.macMenu.collections,
          action: () => {
            setMenu({ item, anchor });
          },
        },
      ]).catch(() => {
        setMenu({ item, anchor });
      });
    },
    [navigate, setFavorite, t],
  );

  const all = useMemo(() => (query.status === "success" ? query.data : []), [query.status, query.data]);
  const catalogIds = useMemo(() => all.flatMap((i) => (i.entry.catalogId ? [i.entry.catalogId] : [])), [all]);
  // Only loaded while the length filter is on (one request for the whole library, cached by the core).
  const times = useQuery(length === "any" ? "time-to-beat/off" : `time-to-beat/library/${String(catalogIds.length)}`, () =>
    length === "any" ? Promise.resolve<Record<string, TimeToBeat>>({}) : api.catalog.timeToBeat(catalogIds),
  );
  const grouped = useMemo(() => {
    if (!collection) return all.filter((i) => matchesGroup(i, group));
    const members = new Set(collection.gameIds);
    return all.filter((i) => members.has(i.game.id));
  }, [all, group, collection]);
  const items = useMemo(() => {
    const byProgress =
      progress === "any" ? grouped : grouped.filter((i) => (progress === "none" ? i.entry.playStatus === null : i.entry.playStatus === progress));
    if (length === "any") return byProgress;
    const known = times.status === "success" ? times.data : {};
    return byProgress.filter((i) => inBand(i.entry.catalogId ? known[i.entry.catalogId] : undefined, length));
  }, [grouped, progress, length, times.status, times.data]);
  const lengthLoading = length !== "any" && times.status === "loading";
  const counts = useMemo(() => {
    const result = {} as Record<BuiltinGroup, number>;
    for (const g of GROUPS) result[g] = all.filter((i) => matchesGroup(i, g)).length;
    return result;
  }, [all]);
  const cells = useMemo(
    () => items.map((item) => ({ key: item.game.id, node: <GridCard item={item} onFavorite={setFavorite} onMenu={openMenu} /> })),
    [items, setFavorite, openMenu],
  );
  const setPickerOpen = useUi((s) => s.setPickerOpen);
  const addButton = (
    <Button
      variant="primary"
      icon={Plus}
      onClick={() => {
        openAddGame();
      }}
    >
      {t.palette.addGame}
    </Button>
  );

  return (
    <Page>
      <PageHeader
        title="My Library"
        description={query.status === "success" ? <><span className="num">{formatNumber(all.length)}</span> {t.library.games}</> : t.library.subtitle}
        actions={
          <>
            {all.length > 1 && (
              <Button
                icon={Dices}
                onClick={() => {
                  setPickerOpen(true);
                }}
              >
                {t.picker.button}
              </Button>
            )}
            {addButton}
          </>
        }
      />

      {query.status === "success" && all.length === 0 ? (
        <EmptyState
          icon={Library}
          title={t.library.emptyTitle}
          description={t.library.emptyText}
          actions={
            <>
              <ButtonLink to="/settings/accounts">{t.home.connectStore}</ButtonLink>
              {addButton}
            </>
          }
        />
      ) : (
        <>
          <div className="mb-8 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <nav aria-label={t.library.grouping} className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
              {GROUPS.filter((g) => !STORE_GROUPS.includes(g) || query.status !== "success" || counts[g] > 0 || g === group).map((g) => {
                const selected = !collection && g === group;
                return (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={selected}
                    data-chip
                    onClick={() => {
                      setGroup(g);
                    }}
                    className={cx(CHIP, selected ? "bg-active font-medium text-fg" : CHIP_IDLE)}
                  >
                    {groupLabel(g)}
                    {query.status === "success" && <span className="num text-xs text-fg-subtle">{counts[g]}</span>}
                  </button>
                );
              }).flatMap((chip, index) => (index === STATUS_GROUPS.length ? [<span key="divider" aria-hidden className="mx-2 h-5 w-px bg-border" />, chip] : [chip]))}
            </nav>
            <div className="flex shrink-0 items-center gap-2">
              <ProgressPopover value={progress} onChange={setProgress} />
              <LengthPopover value={length} onChange={setLength} />
              <Segmented
                label={t.library.view}
                value={view}
                onChange={setView}
                options={[
                  { value: "grid", label: t.library.grid, icon: LayoutGrid, iconOnly: true },
                  { value: "list", label: t.library.list, icon: List, iconOnly: true },
                ]}
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-4">
            <nav aria-label={t.collections.title} className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
              <span className="mr-2 text-xs text-fg-subtle">{t.collections.title}</span>
              {collections.map((c) => {
                const selected = c.id === collection?.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={selected}
                    data-chip
                    onClick={() => {
                      setGroup(collectionGroup(c.id));
                    }}
                    className={cx(CHIP, "max-w-56", selected ? "bg-active font-medium text-fg" : CHIP_IDLE)}
                  >
                    <span className="truncate">{c.name}</span>
                    <span className="num text-xs text-fg-subtle">{c.gameIds.length}</span>
                  </button>
                );
              })}
              {collectionsQuery.status === "success" && (
                <button
                  type="button"
                  onClick={() => {
                    setNaming({ collection: null });
                  }}
                  className={cx(CHIP, CHIP_IDLE)}
                >
                  <Plus aria-hidden />
                  {t.collections.create}
                </button>
              )}
            </nav>
            <div className="flex shrink-0 items-center gap-1">
              {collection && (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    icon={Pencil}
                    label={t.collections.rename}
                    onClick={() => {
                      setNaming({ collection });
                    }}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    icon={Trash2}
                    label={t.collections.delete}
                    onClick={() => {
                      setDeleting(collection);
                    }}
                  />
                </>
              )}
            </div>
          </div>
          </div>

          {(query.status === "loading" || (query.status === "success" && lengthLoading)) &&
            (view === "grid" ? (
              <LoadingRegion label={t.library.loading} className={COVER_GRID}>
                {Array.from({ length: 12 }, (_, i) => (
                  <GameCardSkeleton key={i} />
                ))}
              </LoadingRegion>
            ) : (
              <LoadingRegion label={t.library.loading} className="rounded-lg border border-border">
                {Array.from({ length: 8 }, (_, i) => (
                  <div key={i} className="flex items-center gap-3 border-b border-border px-4 py-2 last:border-b-0">
                    <Skeleton className="size-10" />
                    <Skeleton className="h-4 w-48" />
                  </div>
                ))}
              </LoadingRegion>
            ))}

          {query.status === "error" && <ErrorState message={query.error} onRetry={query.retry} />}

          {length !== "any" && times.status === "error" && <ErrorState message={times.error} onRetry={times.retry} />}

          {query.status === "success" &&
            !lengthLoading &&
            items.length === 0 &&
            (length !== "any" && grouped.length > 0 ? (
              <EmptyState
                compact
                icon={Hourglass}
                title={t.timeToBeat.emptyTitle}
                description={t.timeToBeat.emptyText}
                actions={
                  <Button
                    onClick={() => {
                      setLength("any");
                    }}
                  >
                    {t.timeToBeat.showAll}
                  </Button>
                }
              />
            ) : collection ? (
              <EmptyState compact icon={Folder} title={t.collections.emptyTitle} description={t.collections.emptyText} />
            ) : (
              <EmptyState compact icon={Library} title={EMPTY_GROUP[group].title} description={EMPTY_GROUP[group].description} />
            ))}

          {query.status === "success" && !lengthLoading && items.length > 0 && view === "grid" && (
            <VirtualGrid cells={cells} label={t.palette.games} />
          )}

          {query.status === "success" && !lengthLoading && items.length > 0 && view === "list" && (
            <LibraryTable items={items} notes={noted} onFavorite={setFavorite} onMenu={openMenu} />
          )}
        </>
      )}

      {menu && (
        <CollectionMenu
          game={menu.item.game}
          anchor={menu.anchor}
          onClose={() => {
            setMenu(null);
          }}
        />
      )}
      <CollectionNameDialog
        open={naming !== null}
        collection={naming?.collection ?? null}
        onClose={() => {
          setNaming(null);
        }}
        onSaved={(saved) => {
          setGroup(collectionGroup(saved.id));
        }}
      />
      <DeleteCollectionDialog
        collection={deleting}
        onClose={() => {
          setDeleting(null);
        }}
        onDeleted={() => {
          setGroup("all");
        }}
      />
    </Page>
  );
}
