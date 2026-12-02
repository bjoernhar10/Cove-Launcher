/**
 * Entry point for the Playwright tests (`e2e.html`, dev server only; never part of a build).
 *
 * Playwright cannot drive the Tauri webview, so the end-to-end tests run the
 * real UI in Chromium against the fake core, extended here with the live
 * behaviour of the Rust core: running games emit `game-state-changed`, direct
 * downloads report progress and land in the library.
 *
 * URL parameters: `?games=2500` seeds a large library, `?theme=dark` forces dark mode.
 */
import type { CoveEvents, DownloadItem, Game, GamePrice, Genre, LibraryItem, Recommendation, StoreSource } from "@cove/shared";
import { GENRE_LABELS } from "../lib/labels.ts";
import { emitCoreEvent, fakeDownload, fakeGame, fakeItem, installFakeCore, launchViaOf, FAKE_CATALOG } from "./fakeCore.ts";

const TITLES = [
  "Tidewater", "Hollow Lantern", "Paper Orbit", "Quiet Harbor", "Ember Fields", "Glass Meridian",
  "Northwind", "Salt & Signal", "Lumen Drift", "Moss Kingdom", "Cinder Road", "Small Hours",
  "Kitebound", "Low Tide Radio", "Granite Choir", "The Long Orchard", "Fernlight", "Signal Hill",
  "Copper Season", "Atlas Garden", "Driftwood", "Velvet Static", "Lantern Bay", "Stillwater",
];
const GENRES: Genre[] = ["adventure", "puzzle", "rpg", "strategy", "platformer", "simulation"];
const SOURCES: StoreSource[] = ["steam", "gog", "epic", "manual"];

function demoItem(index: number): LibraryItem {
  const base = TITLES[index % TITLES.length] ?? "Spiel";
  const title = index < TITLES.length ? base : `${base} ${String(Math.floor(index / TITLES.length) + 1)}`;
  const id = `game-${String(index)}`;
  const installed = index % 3 !== 1;
  const source = SOURCES[index % SOURCES.length] ?? "manual";
  const item = fakeItem(id, title, {
    source,
    storeGameId: source === "manual" ? null : String(1000 + index),
    installed,
    installPath: installed ? `/games/${id}` : null,
    executablePath: installed || source !== "manual" ? `/games/${id}/${id}` : null,
    favorite: index % 7 === 0,
    playtimeMinutes: (index * 37) % 4000,
    lastPlayedAt: index % 4 === 0 ? null : new Date(Date.UTC(2026, 10, 3) - index * 3_600_000 * 7).toISOString(),
    achievements: index % 2 === 0 ? { unlocked: (index * 3) % 40, total: 40 } : { unlocked: 0, total: 0 },
  });
  item.game = {
    ...fakeGame(id, title),
    genres: [GENRES[index % GENRES.length] ?? "puzzle"],
    releaseDate: `${String(2014 + (index % 12))}-0${String(1 + (index % 9))}-15`,
    summary: "Ein ruhiges Spiel über Licht, Wasser und Wege, die sich erst beim zweiten Hinsehen zeigen.",
  };
  return item;
}

/**
 * Demo data for the README screenshots: invented games with drawn artwork
 * (`e2e/demoGames.ts`), injected by `e2e/screenshots.e2e.ts` as `window.__coveDemo`.
 * The screenshots are in English; without the demo the tests use the titles above.
 */
interface Demo {
  library: Game[];
  catalog: Game[];
  total: number;
}
const demo = (window as unknown as { __coveDemo?: Demo }).__coveDemo;

/** Deterministic pseudo-random number 0..1 per game and purpose. */
function rand(id: string, salt: number): number {
  let h = salt * 7919;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  // Mix the bits, so ids that differ only in the last digit get unrelated numbers.
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) % 10_000 / 10_000;
}

function realItem(game: Game, index: number): LibraryItem {
  const sources: StoreSource[] = ["steam", "amazon", "gog", "epic", "steam", "manual"];
  const source = sources[index % sources.length] ?? "steam";
  const installed = index < 6 || rand(game.id, 1) > 0.45;
  const total = Math.round(rand(game.id, 2) ** 2 * 9000) + 30;
  const achievements = rand(game.id, 3) > 0.3 ? Math.round(20 + rand(game.id, 4) * 60) : 0;
  return {
    game,
    entry: {
      ...fakeItem(game.id, game.title).entry,
      source,
      storeGameId: source === "manual" ? null : String(100_000 + index),
      installed,
      installPath: installed ? `/home/alex/Games/${game.title}` : null,
      executablePath: installed || source !== "manual" ? `/home/alex/Games/${game.title}/start` : null,
      installSizeBytes: installed ? Math.round((4 + rand(game.id, 5) * 90) * 1024 ** 3) : null,
      favorite: index % 5 === 1,
      playtimeMinutes: total,
      lastPlayedAt: new Date(Date.UTC(2026, 10, 4, 19) - index ** 1.6 * 3_600_000 * 9).toISOString(),
      achievements: { unlocked: Math.round(achievements * rand(game.id, 6)), total: achievements },
      catalogId: game.id,
      matchStatus: "matched",
      launchVia: launchViaOf({
        source,
        storeGameId: source === "manual" ? null : String(100_000 + index),
        executablePath: installed || source !== "manual" ? `/home/alex/Games/${game.title}/start` : null,
      }),
    },
  };
}

const params = new URLSearchParams(window.location.search);
const count = Number(params.get("games") ?? TITLES.length);
const core = installFakeCore(demo ? demo.library.map(realItem) : Array.from({ length: count }, (_, i) => demoItem(i)));
// A first start (`?games=0`): Lutris and Playnite know games too, for the setup.
if (count === 0 && !demo) {
  core.externalGames = [
    { id: "lutris:1", launcher: "lutris", title: "Starfall", executablePath: "/home/alex/Games/starfall/Starfall.exe", windows: true, proton: false, winePrefix: "/home/alex/Games/starfall", wineBinary: null, arguments: "", playtimeMinutes: 240, installPath: null, launchUrl: null, inLibrary: false },
  ];
  core.launcherImportsFound = [{ kind: "playnite", path: "/home/alex/Playnite/library", found: 40, updated: 0, added: 0, skipped: 40 }];
}

// `?design=none`: no look chosen yet (first start, or the first start after the update); `?design=glass`: Liquid Glass.
const design = params.get("design");
if (design) core.settings.appearance = { ...core.settings.appearance, design: design === "none" ? null : design === "glass" ? "glass" : "classic" };

// game-11 is a Windows game that runs with Proton (a GE-Proton build of its own).
const windowsGame = core.library.find((item) => item.game.id === "game-11");
if (windowsGame) {
  windowsGame.entry.executablePath = "/games/game-11/Game.exe";
  windowsGame.entry.launchOptions = { ...windowsGame.entry.launchOptions, compatibilityTool: "proton", protonVersion: "GE-Proton10-24" };
}

// Its Proton prefix exists already.
core.prefixes["game-11"] = { exists: true, sizeBytes: 1_350_000_000, winetricks: true };

// Times to beat from IGDB for most games (every seventh has none), in hours "main + extras".
const LENGTHS = [12, 3.5, 26, 8, 61, 1.5, 18, 44, 6, 14];
core.library.forEach((item, i) => {
  if (i % 7 === 3) return;
  // The invented games are linked to an (invented) catalogue entry too.
  item.entry.catalogId ??= `igdb-${String(5000 + i)}`;
  const normally = Math.round((LENGTHS[i % LENGTHS.length] ?? 10) * 3600);
  core.timesToBeat[item.entry.catalogId] = { hastily: Math.round(normally * 0.7), normally, completely: Math.round(normally * 2.2), count: 10 + i * 3 };
});

// Save backups of the first game; a ROM folder the emulator test reads.
core.backups["game-0"] = {
  known: true,
  files: 4,
  bytes: 3_200_000,
  backups: [
    { id: "2026-11-11_20-15-00.000", createdAt: "2026-11-11T20:15:00Z", files: 4, bytes: 3_100_000 },
    { id: "2026-11-09_19-00-00.000", createdAt: "2026-11-09T19:00:00Z", files: 3, bytes: 2_900_000 },
  ],
};
// Two screenshots of the first game (drawn, no real game artwork).
const shot = (shade: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="${shade}"/></svg>`)}`;
core.screenshots["game-0"] = [
  { url: shot("#2a3140"), fileName: "20261112_201500.jpg", takenAt: "2026-11-12T20:15:00Z", sizeBytes: 420_000, source: "steam" },
  { url: shot("#3a3a3a"), fileName: "20261110_190000.jpg", takenAt: "2026-11-10T19:00:00Z", sizeBytes: 380_000, source: "steam" },
];
core.romFiles["/home/alex/ROMs/SNES"] = ["Lighthouse Keeper (USA).sfc", "Tiny Planets (Europe).sfc"];

// Prices (IsThereAnyDeal) for the first catalogue games; igdb-3 has none.
function fakePrice(price: number, regular: number, shops: string[]): GamePrice {
  const money = (amount: number) => ({ amount, currency: "EUR" });
  const deals = shops.map((shop, i) => {
    const amount = Math.round((price + i * 2.5) * 100) / 100;
    return { shop, price: money(amount), regular: money(regular), cut: Math.round((1 - amount / regular) * 100), url: `https://itad.example/${shop.toLowerCase()}`, expiry: i === 0 ? "2026-11-24T18:00:00Z" : null };
  });
  return { url: "https://isthereanydeal.com/game/x/info/", best: deals[0] ?? null, deals, historyLow: money(Math.round(price * 0.7 * 100) / 100), checkedAt: "2026-11-13T09:00:00Z" };
}

// One collection of the user's own.
core.collections = [{ id: "1", name: "Mit Freunden", gameIds: core.library.slice(1, 3).map((item) => item.game.id) }];

// ProtonDB ratings for the first games; "game-4" has none.
const TIERS = ["gold", "platinum", "silver", "borked"] as const;
core.library.slice(0, 4).forEach((item, i) => {
  core.protonRatings[item.game.id] = { tier: TIERS[i] ?? "gold", reports: 2107 - i * 700, steamAppId: item.entry.storeGameId ?? "620" };
});
core.coveAchievements = core.coveAchievements.map((a, i) => ({ ...a, unlockedAt: i === 0 ? "2026-11-02T18:00:00Z" : a.unlockedAt }));
if (demo) {
  FAKE_CATALOG.splice(0, FAKE_CATALOG.length, ...demo.catalog);
  const games = (store: StoreSource) => core.library.filter((i) => i.entry.source === store).length;
  const synced = "2026-11-04T18:42:00Z";
  for (const store of ["steam", "gog", "epic", "amazon"] as const) {
    Object.assign(core.accounts[store], { status: "connected", connected: true, accountName: "alex", gameCount: games(store), lastSyncedAt: synced });
  }
  core.settings.general.language = "en";
  core.settings.library.gameFolders = ["/home/alex/Games", "/mnt/data/Games"];
  core.settings.downloads.directory = "/home/alex/Games";
  const ids = core.library.map((item) => item.game.id);
  core.collections = [
    { id: "1", name: "With friends", gameIds: ids.filter((_, i) => i % 6 === 1) },
    { id: "2", name: "Started", gameIds: ids.slice(0, 5) },
    { id: "3", name: "Short evenings", gameIds: ids.filter((_, i) => i % 4 === 2) },
  ];
  // A Windows game that runs with Proton, with game options, a prefix and save backups.
  const proton = core.library.find((item) => item.entry.source === "manual" && item.entry.installed);
  if (proton) {
    const folder = proton.entry.installPath ?? "/home/alex/Games";
    proton.entry.executablePath = `${folder}/${proton.game.title.replace(/\W+/g, "")}.exe`;
    proton.entry.installedByCove = true;
    proton.entry.launchOptions = {
      ...proton.entry.launchOptions,
      compatibilityTool: "proton",
      protonVersion: "GE-Proton10-24",
      tweaks: { ...proton.entry.launchOptions.tweaks, mangohud: true, gamemode: true },
      env: [{ key: "DXVK_FRAME_RATE", value: "120" }],
    };
    core.prefixes[proton.game.id] = { exists: true, sizeBytes: 1_350_000_000, winetricks: true };
    core.backups[proton.game.id] = {
      known: true,
      files: 6,
      bytes: 4_800_000,
      backups: [
        { id: "2026-11-11_20-15-00.000", createdAt: "2026-11-11T20:15:00Z", files: 6, bytes: 4_800_000 },
        { id: "2026-11-09_19-02-00.000", createdAt: "2026-11-09T19:02:00Z", files: 6, bytes: 4_650_000 },
        { id: "2026-11-06_21-40-00.000", createdAt: "2026-11-06T21:40:00Z", files: 5, bytes: 4_100_000 },
      ],
    };
  }
  core.settings.emulators.romFolders = [
    { id: "snes", system: "snes", path: "/home/alex/ROMs/SNES", emulator: "retroarch", program: null, arguments: "" },
    { id: "ps2", system: "ps2", path: "/home/alex/ROMs/PS2", emulator: "retroarch", program: null, arguments: "" },
  ];
}
else FAKE_CATALOG.push(...Array.from({ length: 21 }, (_, i) => ({ ...demoItem(i + 3).game, id: `igdb-${String(i + 10)}` })));
core.prices["igdb-1"] = fakePrice(9.99, 24.99, ["GOG", "Steam", "Humble"]);
core.prices["igdb-2"] = fakePrice(19.99, 19.99, ["Steam"]);
if (demo) {
  // A wishlist for the screenshots: games from the catalogue that aren't owned.
  const owned = new Set(core.library.map((i) => i.game.id));
  const wished = demo.catalog.filter((g) => !owned.has(g.id)).slice(0, 6);
  const shops = [["GOG", "Steam", "Humble"], ["Steam", "Fanatical"], ["Epic Games", "GOG"], ["Steam"], ["GOG", "Steam"], ["Humble", "Steam"]];
  wished.forEach((game, i) => {
    const regular = [29.99, 19.99, 39.99, 14.99, 24.99, 59.99][i] ?? 19.99;
    const cut = [0.6, 0.25, 0.5, 0, 0.75, 0.33][i] ?? 0;
    const price = fakePrice(Math.round(regular * (1 - cut) * 100) / 100, regular, shops[i] ?? ["Steam"]);
    core.prices[game.id] = price;
    core.wishlist.push({ game, addedAt: new Date(Date.UTC(2026, 10, 10 - i)).toISOString(), targetPrice: i === 0 ? 12 : i === 2 ? 15 : null, notifyOnSale: i !== 3, price });
  });
}
// Free games on Home (catalogue games that aren't owned) and measured sizes for "Speicherplatz".
{
  const owned = new Set(core.library.map((i) => i.game.title));
  const free = FAKE_CATALOG.filter((g) => !owned.has(g.title)).slice(-2);
  core.freeGames = free.map((game, i) => ({
    id: `${i === 0 ? "epic" : "gp"}:${game.id}`,
    shop: i === 0 ? "Epic Games" : "Steam",
    title: game.title,
    url: "https://example.com/free",
    cover: game.artwork.cover,
    startsAt: null,
    endsAt: i === 0 ? new Date(Date.UTC(2026, 10, 19, 16)).toISOString() : null,
    upcoming: false,
  }));
  core.library.forEach((item, i) => {
    if (item.entry.installed) core.gameSizes[item.game.id] = ((i * 7919) % 90 + 2) * 1_000_000_000;
  });
  // News of the games played last, and two mods for the first game.
  const day = 24 * 3600 * 1000;
  core.library.slice(0, 3).forEach((item, i) => {
    core.news[item.game.id] = [
      {
        id: `${item.game.id}-update`,
        title: `${item.game.title} 1.${String(4 - i)}`,
        url: "https://store.steampowered.com/news/app/1/view/1",
        publishedAt: new Date(Date.now() - (i + 1) * 2 * day).toISOString(),
        author: "The team",
        patchNotes: true,
        blocks: [
          { kind: "heading", text: "Fixes" },
          { kind: "item", text: "Saves load faster on slow drives." },
          { kind: "item", text: "The map no longer flickers after a long session." },
          { kind: "paragraph", text: "Thanks for all the reports!" },
        ],
      },
      {
        id: `${item.game.id}-hello`,
        title: "A look ahead",
        url: "https://store.steampowered.com/news/app/1/view/2",
        publishedAt: new Date(Date.now() - (i + 12) * day).toISOString(),
        author: null,
        patchNotes: false,
        blocks: [{ kind: "paragraph", text: "Here is what we are working on next." }],
      },
    ];
  });
  const first = core.library[0];
  if (first) {
    const added = new Date(Date.now() - 5 * day).toISOString();
    core.mods[first.game.id] = [
      { id: "hd", name: "HD Textures", source: "hd-textures-2.1.zip", target: "Data", enabled: true, files: 142, sizeBytes: 1_840_000_000, addedAt: added, overridden: 3 },
      { id: "ui", name: "Cleaner Interface", source: "cleaner-ui.7z", target: "", enabled: false, files: 12, sizeBytes: 4_200_000, addedAt: added, overridden: 0 },
      { id: "fix", name: "Unofficial Patch", source: "patch.pak", target: "Data", enabled: true, files: 3, sizeBytes: 86_000_000, addedAt: added, overridden: 0 },
    ];
    // Three recorded sessions: a steady one, one with stutters, a short one.
    const curve = (base: number, dips: number) =>
      Array.from({ length: 240 }, (_, i) => Math.round((base + 6 * Math.sin(i / 9) - (i % 47 === 0 ? dips : 0)) * 10) / 10);
    core.fpsLogs[first.game.id] = [
      { id: 3, gameId: first.game.id, startedAt: new Date(Date.now() - day).toISOString(), durationSeconds: 5400, averageFps: 118.4, low1Fps: 92.1, low01Fps: 71.5, samples: curve(118, 30) },
      { id: 2, gameId: first.game.id, startedAt: new Date(Date.now() - 3 * day).toISOString(), durationSeconds: 2700, averageFps: 96.2, low1Fps: 48.3, low01Fps: 31.0, samples: curve(96, 50) },
      { id: 1, gameId: first.game.id, startedAt: new Date(Date.now() - 6 * day).toISOString(), durationSeconds: 640, averageFps: 121.0, low1Fps: 101.7, low01Fps: 95.2, samples: curve(121, 10) },
    ];
  }
  core.sunshineFound = true;
}


// ── live behaviour of the Rust core ──

interface TauriInternals {
  invoke: (command: string, args?: Record<string, unknown>, options?: unknown) => Promise<unknown>;
}
const internals = (window as unknown as { __TAURI_INTERNALS__: TauriInternals }).__TAURI_INTERNALS__;
const invoke = internals.invoke.bind(internals);
const running = new Map<string, string>();

function emit<E extends keyof CoveEvents>(event: E, payload: CoveEvents[E]): void {
  void emitCoreEvent(event, payload);
}

/** Simulates the download manager: progress events, verification, install into the library. */
function simulateDownload(item: DownloadItem): void {
  const total = 48 * 1024 * 1024;
  const { download } = item;
  let downloaded = 0;
  const set = (patch: Partial<DownloadItem["download"]>) => {
    Object.assign(download, patch);
    emit("downloads-changed", structuredClone(core.downloads));
  };
  set({ status: "downloading", totalBytes: total });
  const timer = setInterval(() => {
    if (download.status === "paused") return;
    if (download.status === "cancelled") {
      clearInterval(timer);
      return;
    }
    downloaded = Math.min(total, downloaded + total / 8);
    Object.assign(download, { downloadedBytes: downloaded, bytesPerSecond: total / 2 });
    emit("download-progress", { id: download.id, status: "downloading", downloadedBytes: downloaded, totalBytes: total, bytesPerSecond: total / 2 });
    if (downloaded < total) return;
    clearInterval(timer);
    set({ status: "verifying" });
    setTimeout(() => {
      const gameId = `installed-${download.id}`;
      core.library.push(fakeItem(gameId, item.game.title, { playtimeMinutes: 0, lastPlayedAt: null }));
      set({
        status: "completed",
        queuePosition: null,
        checksumVerified: true,
        finishedAt: new Date().toISOString(),
        installPath: `/games/${gameId}`,
        executablePath: `/games/${gameId}/start`,
        gameId,
      });
    }, 300);
  }, 250);
}

/** Answers that make the screenshots look like a real profile (demo mode only). */
function demoAnswer(command: string, args: Record<string, unknown> | undefined): { value: unknown } | null {
  if (!demo) return null;
  const owned = new Set(core.library.map((i) => i.game.id));
  const fresh = demo.catalog.filter((g) => !owned.has(g.id));
  const favourite = [...core.library].sort((a, b) => b.entry.playtimeMinutes - a.entry.playtimeMinutes)[0];
  const limit = Number(args?.limit ?? 12);
  switch (command) {
    case "system_profile":
      return { value: { id: "local", displayName: "Alex", avatarUrl: null } };
    case "recommendations_for_user":
      return {
        value: fresh.slice(0, limit).map((game, i): Recommendation => {
          const anchor = core.library[(i * 3) % core.library.length];
          return {
            game,
            score: 1 - i / 20,
            reason: i % 2 === 0 && anchor ? `Similar to ${anchor.game.title}` : `Because you like ${GENRE_LABELS[game.genres[0] ?? "adventure"]}`,
          };
        }),
      };
    case "recommendations_discover":
      return {
        value: fresh.slice(limit, limit * 2).map((game, i): Recommendation => ({ game, score: 0.5 - i / 40, reason: `New for you: ${GENRE_LABELS[game.genres[0] ?? "adventure"]}` })),
      };
    case "catalog_browse": {
      const page = Number(args?.page ?? 0);
      const items = demo.catalog.slice(page * 24, page * 24 + 24);
      const reasons = Object.fromEntries(
        items.map((g, i) => {
          const anchor = core.library[(i * 5 + 2) % core.library.length] ?? favourite;
          return [g.id, i % 3 === 1 ? `Popular in ${GENRE_LABELS[g.genres[0] ?? "adventure"]}` : `Similar to ${anchor?.game.title ?? ""}`];
        }),
      );
      const sort = (args?.sort as string | undefined) ?? "recommended";
      return {
        value: { items, page, hasMore: (page + 1) * 24 < demo.catalog.length, total: demo.total, offline: false, reasons: sort === "recommended" ? reasons : {} },
      };
    }
    case "library_playtime": {
      const gameId = String(args?.gameId);
      const days = Array.from({ length: 14 }, (_, i) => ({
        date: new Date(Date.UTC(2026, 9, 22 + i)).toISOString().slice(0, 10),
        minutes: rand(gameId, 20 + i) > 0.55 ? Math.round(20 + rand(gameId, 40 + i) * 160) : 0,
      }));
      const recent = days.reduce((sum, d) => sum + d.minutes, 0);
      const total = core.library.find((i) => i.game.id === gameId)?.entry.playtimeMinutes ?? recent;
      return { value: { gameId, totalMinutes: Math.max(total, recent), last14DaysMinutes: recent, sessionCount: 12 + Math.round(rand(gameId, 9) * 80), days } };
    }
    default:
      return null;
  }
}

internals.invoke = async (command, args, options) => {
  const answer = demoAnswer(command, args);
  if (answer) return structuredClone(answer.value);
  if (command === "game_launch") {
    const gameId = String(args?.gameId);
    const startedAt = new Date().toISOString();
    running.set(gameId, startedAt);
    const result = await invoke(command, args, options);
    setTimeout(() => {
      emit("game-state-changed", { gameId, state: "running", startedAt, sessionSeconds: null });
    }, 100);
    return result;
  }
  if (command === "game_stop") {
    const gameId = String(args?.gameId);
    const startedAt = running.get(gameId);
    if (startedAt) {
      running.delete(gameId);
      setTimeout(() => {
        emit("game-state-changed", { gameId, state: "stopped", startedAt, sessionSeconds: 25 * 60 });
      }, 100);
      return null;
    }
  }
  if (command === "game_move") {
    const result = await invoke(command, args, options);
    const gameId = String(args?.gameId);
    const total = 12 * 1024 ** 3;
    setTimeout(() => {
      emit("game-move-progress", { gameId, status: "copying", copiedBytes: total / 2, totalBytes: total, error: null });
    }, 100);
    setTimeout(() => {
      emit("game-move-progress", { gameId, status: "completed", copiedBytes: 0, totalBytes: 0, error: null });
    }, 600);
    return result;
  }
  if (command === "game_running_list") {
    return [...running].map(([gameId, startedAt]) => ({ gameId, startedAt }));
  }
  const result = await invoke(command, args, options);
  if (command === "downloads_add_url") {
    const item = core.downloads.at(-1);
    if (item) setTimeout(() => {
      simulateDownload(item);
    }, 200);
  }
  return result;
};

/** Handles for Playwright (`window.__cove`). */
Object.assign(window, { __cove: { core, emit, fakeDownload } });

await import("../main.tsx");
