import { useMessages } from "../../i18n/index.ts";
import { CloudOff, Download, Tv } from "lucide-react";
import { useEffect } from "react";
import { NavLink } from "react-router";
import { api } from "../../api/index.ts";
import { useQuery } from "../../hooks/useQuery.ts";
import { CoveLogo } from "../ui/CoveLogo.tsx";
import { GameCover } from "../game/GameCover.tsx";
import { cx } from "../../lib/cx.ts";
import { isMac } from "../../lib/env.ts";
import { dragRegion, useMacFullscreen } from "./macWindow.ts";
import { formatPercent } from "../../lib/format.ts";
import { selectActive, selectQueued, selectRunning, useDownloads } from "../../stores/downloads.ts";
import { usePreferences } from "../../stores/preferences.ts";
import { Avatar, ProgressBar, Skeleton } from "../ui/Feedback.tsx";
import { MAIN_NAV, SETTINGS_NAV, type NavItem } from "./nav.ts";
import { PluginSidebarItems } from "./PluginSidebarItems.tsx";

function SidebarLink({ item, collapsed, badge }: { item: NavItem; collapsed: boolean; badge?: number }) {
  const t = useMessages();
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.to === "/"}
      aria-label={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        cx(
          "group relative flex h-9 items-center gap-3 rounded-md text-sm transition-colors duration-150 ease-out",
          collapsed ? "mx-auto w-10 justify-center" : "px-3",
          isActive ? "bg-active font-medium text-fg" : "text-fg-muted hover:bg-hover hover:text-fg",
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon aria-hidden className={cx("shrink-0", isActive ? "text-accent-text" : "text-fg-subtle group-hover:text-fg-muted")} />
          {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
          {!collapsed && badge !== undefined && badge > 0 && (
            <span className="num text-xs text-fg-subtle" aria-label={t.sidebar.activeCount(badge)}>
              {badge}
            </span>
          )}
          {collapsed && (
            <span
              role="tooltip"
              className="pointer-events-none absolute left-full z-40 ml-3 rounded-md border border-border bg-raised px-2 py-1 text-xs whitespace-nowrap text-fg opacity-0 transition-opacity duration-150 ease-out group-hover:opacity-100 group-focus-visible:opacity-100"
            >
              {item.label}
            </span>
          )}
        </>
      )}
    </NavLink>
  );
}

function DownloadIndicator({ collapsed }: { collapsed: boolean }) {
  const t = useMessages();
  const items = useDownloads((s) => s.items);
  const running = selectRunning(items);
  if (!running) return null;
  const { downloadedBytes, totalBytes, status } = running.download;
  const pct =
    status === "verifying" ? t.sidebar.verifying : status === "extracting" ? t.sidebar.extracting : totalBytes > 0 ? formatPercent(downloadedBytes / totalBytes) : "…";
  return (
    <NavLink
      to="/downloads"
      data-download-indicator
      aria-label={t.sidebar.downloadRunning(running.game.title, pct)}
      title={collapsed ? `${running.game.title} · ${pct}` : undefined}
      className={cx("mb-2 block rounded-md transition-colors duration-150 ease-out hover:bg-hover", collapsed ? "mx-auto w-10 px-2 py-2" : "mx-0 px-3 py-2")}
    >
      {collapsed ? (
        <Download aria-hidden className="mx-auto text-accent-text" />
      ) : (
        <>
          <p className="flex items-center gap-2 text-xs text-fg-subtle">
            <Download aria-hidden className="text-accent-text" />
            {t.sidebar.downloading}
          </p>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 truncate text-fg-muted">{running.game.title}</span>
            <span className="num shrink-0 text-fg-subtle">{pct}</span>
          </div>
        </>
      )}
      <ProgressBar value={downloadedBytes} max={totalBytes} label={t.sidebar.downloadProgress} className="mt-2" />
    </NavLink>
  );
}

/** The last played games, one click away (hidden when the sidebar is collapsed). */
function RecentGames() {
  const t = useMessages();
  const library = useQuery("library", api.library.listLibrary);
  if (library.status !== "success") return null;
  const recent = library.data
    .filter((i) => i.entry.lastPlayedAt !== null)
    .sort((a, b) => (b.entry.lastPlayedAt ?? "").localeCompare(a.entry.lastPlayedAt ?? ""))
    .slice(0, 5);
  if (recent.length === 0) return null;
  return (
    <nav aria-label={t.sidebar.recent} className="mt-6 flex min-h-0 flex-col gap-1 overflow-hidden px-3">
      <p data-sidebar-label className="px-3 pb-1 text-xs text-fg-subtle">{t.sidebar.recent}</p>
      {recent.map(({ game }) => (
        <NavLink
          key={game.id}
          to={`/library/${game.id}`}
          className={({ isActive }) =>
            cx(
              "flex h-9 items-center gap-3 rounded-md px-3 text-sm transition-colors duration-150 ease-out",
              isActive ? "bg-active text-fg" : "text-fg-muted hover:bg-hover hover:text-fg",
            )
          }
        >
          <GameCover game={game} aspect="square" showTitle={false} className="w-5 shrink-0 rounded-none" />
          <span className="min-w-0 truncate">{game.title}</span>
        </NavLink>
      ))}
    </nav>
  );
}

/** A quiet link to Settings → Spielstände while the cloud sync isn't working. */
function SyncProblem({ collapsed }: { collapsed: boolean }) {
  const t = useMessages();
  const saves = useQuery("save-sync", api.saveSync.status);
  const library = useQuery("library-sync", api.saveSync.libraryStatus);
  const { retry: retrySaves } = saves;
  const { retry: retryLibrary } = library;
  useEffect(() => {
    const offLibrary = api.saveSync.subscribeLibrary(() => {
      retrySaves();
      retryLibrary();
    });
    const offSaves = api.saveSync.subscribeChanged(() => {
      retrySaves();
    });
    return () => {
      offLibrary();
      offSaves();
    };
  }, [retrySaves, retryLibrary]);
  const reauth = saves.data?.needsReauth === true;
  const problem = library.data?.enabled === true && library.data.problem !== null;
  if (!reauth && !problem) return null;
  return (
    <SidebarLink
      item={{ to: "/settings/backups", label: reauth ? t.sidebar.syncReauth : t.sidebar.syncProblem, icon: CloudOff }}
      collapsed={collapsed}
    />
  );
}

export function Sidebar() {
  const t = useMessages();
  const collapsed = usePreferences((s) => s.sidebarCollapsed);
  const items = useDownloads((s) => s.items);
  const pending = selectActive(items).length + selectQueued(items).length;
  const profile = useQuery("profile", api.system.getProfile);
  const fullscreen = useMacFullscreen();

  return (
    <aside
      aria-label={t.sidebar.mainNav}
      data-sidebar
      data-collapsed={collapsed || undefined}
      className={cx(
        "flex shrink-0 flex-col border-r border-border bg-sidebar transition-[width] duration-200 ease-out",
        // macOS: wide enough for the traffic lights when collapsed.
        collapsed ? (isMac ? "w-22" : "w-16") : "w-60",
      )}
    >
      {isMac ? (
        // macOS: the traffic lights sit here (`trafficLightPosition`); in full screen they are gone, and so is their row.
        !fullscreen && <div {...dragRegion()} className="h-12 shrink-0" />
      ) : (
        <div data-tauri-drag-region className={cx("flex h-12 shrink-0 items-center", collapsed ? "justify-center" : "px-5")}>
          <span data-tauri-drag-region className="flex items-center gap-2 text-lg font-semibold tracking-tight text-fg select-none">
            <CoveLogo />
            {collapsed ? <span className="sr-only">Cove</span> : "Cove"}
          </span>
        </div>
      )}

      <nav aria-label={t.sidebar.sections} className={cx("flex flex-col gap-1 pt-3", collapsed ? "px-0" : "px-3")}>
        {MAIN_NAV.map((item) => (
          <SidebarLink key={item.to} item={item} collapsed={collapsed} {...(item.to === "/downloads" ? { badge: pending } : {})} />
        ))}
      </nav>

      <PluginSidebarItems collapsed={collapsed} />

      {!collapsed && <RecentGames />}

      <div className="flex-1" {...dragRegion()} />

      <div className={cx("pb-3", collapsed ? "px-0" : "px-3")}>
        <SyncProblem collapsed={collapsed} />
        <DownloadIndicator collapsed={collapsed} />
        <SidebarLink item={{ to: "/tv", label: t.tv.enter, icon: Tv }} collapsed={collapsed} />
        <SidebarLink item={SETTINGS_NAV} collapsed={collapsed} />
      </div>

      <div className={cx("flex h-14 shrink-0 items-center border-t border-border", collapsed ? "justify-center" : "px-3")}>
        {profile.status === "success" ? (
          <NavLink
            to="/stats"
            aria-label={collapsed ? t.stats.open : undefined}
            title={t.stats.open}
            className={({ isActive }) =>
              cx(
                "flex min-w-0 items-center gap-3 rounded-md py-2 transition-colors duration-150 ease-out",
                collapsed ? "px-2" : "flex-1 px-2",
                isActive ? "bg-active" : "hover:bg-hover",
              )
            }
          >
            <Avatar name={profile.data.displayName} />
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-fg">{profile.data.displayName}</p>
                <p className="truncate text-xs text-fg-subtle">{t.sidebar.localProfile}</p>
              </div>
            )}
          </NavLink>
        ) : (
          <div className={cx("flex items-center gap-3", !collapsed && "px-2")}>
            <Skeleton className="size-7 rounded-full" />
            {!collapsed && <Skeleton className="h-4 w-24" />}
          </div>
        )}
      </div>
    </aside>
  );
}
