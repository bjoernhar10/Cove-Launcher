/**
 * Every Tauri command of the Rust core: name → arguments → result.
 * Argument keys are camelCase (Tauri maps them to snake_case Rust params).
 * Keep in sync with `apps/desktop/src-tauri/src/commands.rs`.
 */
import type {
  AccentColor,
  AboutInfo,
  UpdateCheck,
  UpdateProgress,
  Achievement,
  AchievementUnlock,
  Collection,
  CollectionId,
  AppSettings,
  DownloadItem,
  DownloadStatus,
  Game,
  GameId,
  LaunchResult,
  LibraryItem,
  LibraryUpdate,
  ManualGameInput,
  PlaytimeStats,
  PlayStats,
  PlayStatus,
  GamepadInfo,
  PowerStatus,
  GamepadInput,
  WishlistItem,
  GamePrice,
  ExternalGame,
  FpsLog,
  SunshineStatus,
  SaveSyncStatus,
  GameSaveSync,
  CloudProvider,
  SaveSyncKeep,
  GameNote,
  Screenshot,
  LibrarySyncStatus,
  FreeGame,
  GameNews,
  GameShortcut,
  GameShortcuts,
  ImportPreview,
  ImportResult,
  LibraryImportKind,
  LibraryImportPreview,
  LibraryImportResult,
  StorageOverview,
  PriceAlert,
  PluginInfo,
  ProtonOverview,
  ProtonProgress,
  ProtonRating,
  ProtonVersionId,
  PrefixAction,
  BackupInfo,
  GameBackups,
  RomScanResult,
  SystemInfo,
  GameTools,
  PrefixInfo,
  TimeToBeat,
  RunningGame,
  ScanCandidate,
  StoreAccount,
  ConnectableStore,
  UserProfile,
  GameStateEvent,
  CatalogCredentials,
  CatalogFilter,
  CatalogGameDetails,
  CatalogPage,
  CatalogProviderId,
  CatalogSort,
  CatalogStatus,
  LibraryMatchEvent,
  MatchCandidate,
  Recommendation,
  ConnectorLoginStart,
  DirectDownloadInput,
  DownloadProgress,
  ItchGame,
  PluginGameInput,
  PluginManifestPreview,
  ItchStatus,
  ItchUpload,
  ConnectorLoginFinished,
  LocalStoreGame,
  ImportSummary,
  SyncProgress,
  AchievementsSyncSummary,
  CoveAchievement,
  FolderInfo,
  GameMoveProgress,
  GameUpdateInfo,
  InstallPreview,
  InstallTarget,
  StoreDlcList,
  UninstallMethod,
  ModInfo,
  NewsItem,
  ShortcutPlace,
} from "./models.ts";

type NoArgs = Record<string, never>;

export interface CoveCommands {
  library_list: { args: NoArgs; result: LibraryItem[] };
  library_get: { args: { gameId: GameId }; result: LibraryItem | null };
  library_add_manual: { args: { input: ManualGameInput }; result: LibraryItem };
  library_add_from_catalog: { args: { game: Game }; result: LibraryItem };
  library_remove: { args: { gameId: GameId }; result: null };
  library_update: { args: { gameId: GameId; patch: LibraryUpdate }; result: LibraryItem };
  library_scan_folder: { args: { path: string }; result: ScanCandidate[] };
  /** The user's own collections, by name. */
  collections_list: { args: NoArgs; result: Collection[] };
  collections_create: { args: { name: string }; result: Collection };
  collections_rename: { args: { collectionId: CollectionId; name: string }; result: Collection };
  /** Deletes the collection; its games stay in the library. */
  collections_delete: { args: { collectionId: CollectionId }; result: null };
  /** Puts a library game into a collection (`member: true`) or takes it out. */
  collections_set_game: { args: { collectionId: CollectionId; gameId: GameId; member: boolean }; result: null };
  library_achievements: { args: { gameId: GameId }; result: Achievement[] };
  library_playtime: { args: { gameId: GameId }; result: PlaytimeStats };
  stats_overview: { args: { year: number | null }; result: PlayStats };
  gamepad_list: { args: NoArgs; result: GamepadInfo[] };
  system_tv_hint: { args: NoArgs; result: boolean };
  /** macOS: the system accent colour as the nearest Cove accent; null elsewhere. */
  system_accent: { args: NoArgs; result: AccentColor | null };
  system_reduce_transparency: { args: NoArgs; result: boolean };
  /** Quits Cove (macOS menu bar). */
  app_quit: { args: NoArgs; result: null };
  /** Double click on the title bar: zoom, minimize or nothing (macOS system setting). */
  window_title_double_click: { args: NoArgs; result: null };
  /** The battery; null without one. */
  system_power: { args: NoArgs; result: PowerStatus | null };
  window_set_fullscreen: { args: { fullscreen: boolean }; result: null };
  wishlist_list: { args: NoArgs; result: WishlistItem[] };
  wishlist_add: { args: { gameId: GameId }; result: WishlistItem };
  wishlist_remove: { args: { gameId: GameId }; result: null };
  wishlist_update: { args: { gameId: GameId; targetPrice: number | null; notifyOnSale: boolean }; result: WishlistItem };
  wishlist_refresh: { args: NoArgs; result: WishlistItem[] };
  game_price: { args: { gameId: GameId }; result: GamePrice | null };
  /** Games free to keep now and soon (Epic, GOG, other shops through GamerPower), without those in the library. */
  free_games_list: { args: NoArgs; result: FreeGame[] };
  /** Measures the installed games and the drives they are on. */
  storage_overview: { args: NoArgs; result: StorageOverview };
  achievements_recent: { args: { limit: number }; result: AchievementUnlock[] };
  game_launch: { args: { gameId: GameId }; result: LaunchResult };
  game_stop: { args: { gameId: GameId }; result: null };
  game_running_list: { args: NoArgs; result: RunningGame[] };
  /** Steam: opens Steam's uninstall dialog. Games Cove installed: deletes the game folder. */
  game_uninstall: { args: { gameId: GameId }; result: UninstallMethod };
  /** DLCs of a store game: Steam lists all of them, GOG/Epic the owned ones (installed ones marked). */
  game_dlcs: { args: { gameId: GameId }; result: StoreDlcList };
  /** Opens the game in Steam, where its DLCs are ticked under Properties → DLC. */
  game_manage_dlcs: { args: { gameId: GameId }; result: null };
  /** ProtonDB's rating of the game (how well it runs on Linux); null when there is none. */
  game_proton_rating: { args: { gameId: GameId }; result: ProtonRating | null };
  /** The game's announcements and patch notes from Steam (newest first; empty when it isn't on Steam). */
  game_news: { args: { gameId: GameId }; result: NewsItem[] };
  /** The game's desktop and menu shortcuts, and the places this system has. */
  game_shortcuts: { args: { gameId: GameId }; result: GameShortcuts };
  /** Creates (or replaces) a shortcut that starts the game through Cove. */
  game_create_shortcut: { args: { gameId: GameId; place: ShortcutPlace }; result: GameShortcut };
  game_remove_shortcut: { args: { gameId: GameId; place: ShortcutPlace }; result: null };
  /** Saves library, playtime, collections, wishlist and settings to a file the user picks; null when cancelled. */
  data_export: { args: NoArgs; result: string | null };
  /** Lets the user pick an export file and tells what it holds; null when cancelled. */
  data_import_pick: { args: NoArgs; result: ImportPreview | null };
  /** Merges an export into this Cove (never deletes); settings only with `settings`. */
  data_import: { args: { path: string; settings: boolean }; result: ImportResult };
  /** Playnite and GOG Galaxy found at their usual places, with what an import would do. */
  library_import_detect: { args: NoArgs; result: LibraryImportPreview[] };
  /** The user picks a Playnite library folder or a GOG Galaxy database. Null when cancelled. */
  library_import_pick: { args: { kind: LibraryImportKind }; result: LibraryImportPreview | null };
  /** Applies a preview: raises playtime, fills empty status and rating, adds favourites and collections. */
  library_import_apply: { args: { path: string; kind: LibraryImportKind }; result: LibraryImportResult };
  /** Games added to Heroic by hand and Lutris' Wine and Linux games. */
  launchers_scan: { args: NoArgs; result: ExternalGame[] };
  /** Adds the chosen ones with their Wine prefix, Wine build and playtime; returns the new game ids. */
  launchers_import: { args: { ids: string[] }; result: GameId[] };
  /** A game's mods in their order (later ones win for the same file). */
  mods_list: { args: { gameId: GameId }; result: ModInfo[] };
  /** Lets the user pick a mod: an archive or single file, or a folder; null when cancelled. */
  mods_pick: { args: { folder: boolean }; result: string | null };
  /** Unpacks a mod and switches it on (last in the order). */
  mods_add: { args: { gameId: GameId; source: string; name: string; target: string }; result: ModInfo[] };
  mods_set_enabled: { args: { gameId: GameId; modId: string; enabled: boolean }; result: ModInfo[] };
  /** Moves a mod to `position` (0 = first). */
  mods_move: { args: { gameId: GameId; modId: string; position: number }; result: ModInfo[] };
  mods_remove: { args: { gameId: GameId; modId: string }; result: ModInfo[] };
  /** Linux: the game's recorded sessions (frame rates), newest first. */
  /** The user's note on a game; null = none. */
  game_note: { args: { gameId: GameId }; result: GameNote | null };
  /** Stores the note; an empty one is removed (null). */
  game_note_set: { args: { gameId: GameId; text: string }; result: GameNote | null };
  /** Sets the user's status and rating of a game (both null = none). */
  game_progress_set: {
    args: { gameId: GameId; status: PlayStatus | null; rating: number | null };
    result: LibraryItem;
  };
  /** Every note by game id (search, the list view's marker). */
  notes_list: { args: NoArgs; result: Record<GameId, GameNote> };
  /** The game's screenshots (Steam, Xbox Game Bar, its own folder), newest first. */
  game_screenshots: { args: { gameId: GameId }; result: Screenshot[] };
  /** Opens a listed screenshot in the system's image viewer. */
  screenshot_open: { args: { url: string }; result: null };
  game_fps_logs: { args: { gameId: GameId }; result: FpsLog[] };
  game_fps_logs_clear: { args: { gameId: GameId }; result: null };
  /** Sunshine on this computer and how many of Cove's games are in its list. */
  sunshine_status: { args: NoArgs; result: SunshineStatus };
  /** Puts every installed game Cove can start into Sunshine's app list. */
  sunshine_sync: { args: NoArgs; result: SunshineStatus };
  /** Takes Cove's games out of Sunshine's app list. */
  sunshine_remove: { args: NoArgs; result: SunshineStatus };
  /** Save sync: the connected cloud, if any. */
  save_sync_status: { args: NoArgs; result: SaveSyncStatus };
  /** Sign-in to the cloud in the system browser (Cove's app folder only). */
  save_sync_connect: { args: { provider: CloudProvider }; result: SaveSyncStatus };
  /** Forgets the cloud on this computer; the saves in it stay. */
  save_sync_disconnect: { args: NoArgs; result: SaveSyncStatus };
  /** A game's save sync, without asking the cloud. */
  game_save_sync: { args: { gameId: GameId }; result: GameSaveSync };
  /** Syncs the game's saves now (refused while it runs). */
  game_save_sync_now: { args: { gameId: GameId }; result: GameSaveSync };
  /** A conflict: which side wins; the other is kept as a save backup (refused while the game runs). */
  game_save_sync_resolve: { args: { gameId: GameId; keep: SaveSyncKeep }; result: GameSaveSync };
  /** Library sync (favourites, notes, collections, wishlist, playtime) through the same cloud. */
  library_sync_status: { args: NoArgs; result: LibrarySyncStatus };
  library_sync_now: { args: NoArgs; result: LibrarySyncStatus };
  /** Recent posts of the games played last (Home). */
  news_recent: { args: NoArgs; result: GameNews[] };
  /** Linux: GE-Proton releases, installed builds and Steam's builds. */
  proton_list: { args: NoArgs; result: ProtonOverview };
  /** Loads the release list again; a new "latest" is installed in the background. */
  proton_check: { args: NoArgs; result: ProtonOverview };
  /** Starts installing a GE-Proton build or umu-launcher (`"umu"`; progress: `proton-progress`). */
  proton_install: { args: { versionId: ProtonVersionId }; result: null };
  /** Deletes a GE-Proton build no game uses. */
  proton_remove: { args: { versionId: ProtonVersionId }; result: null };
  /** Save backups of a game: known to the manifest, files found now, backups. */
  game_backups: { args: { gameId: GameId }; result: GameBackups };
  /** Backs a game's saves up now; null when nothing changed since the last backup. */
  game_backup_now: { args: { gameId: GameId }; result: BackupInfo | null };
  /** Puts a backup back (the current saves are backed up first); returns the files restored. */
  game_backup_restore: { args: { gameId: GameId; backupId: string }; result: number };
  /** The systems Cove plays ROMs of, with their emulators. */
  emulators_systems: { args: NoArgs; result: SystemInfo[] };
  /** Adds the ROMs of every ROM folder to the library (a collection per system). */
  emulators_scan: { args: NoArgs; result: RomScanResult };
  /** Linux: which game tools (MangoHud, GameMode, gamescope) are installed. */
  system_game_tools: { args: NoArgs; result: GameTools };
  /** Stops a running install (a GE-Proton build or `"umu"`). */
  proton_cancel: { args: { versionId: ProtonVersionId }; result: null };
  /** Linux: a game's Proton prefix. */
  game_prefix_info: { args: { gameId: GameId }; result: PrefixInfo };
  /** Linux: opens, resets or runs winetricks on a game's Proton prefix. */
  game_prefix_action: { args: { gameId: GameId; action: PrefixAction }; result: null };
  /** Moves the game folder into another games folder; progress arrives as `game-move-progress`. */
  game_move: { args: { gameId: GameId; folder: string }; result: null };
  /** Installed and newest version of a GOG or Epic game Cove installed. */
  game_update_check: { args: { gameId: GameId }; result: GameUpdateInfo };
  /** Queues the update (only changed parts are downloaded). */
  game_update: { args: { gameId: GameId }; result: null };
  /** "DLCs ändern" (GOG/Epic games Cove installed): stores the choice and queues an update. */
  game_set_dlcs: { args: { gameId: GameId; excludedDlcs: string[] }; result: null };
  settings_get: { args: NoArgs; result: AppSettings };
  settings_update: { args: { settings: AppSettings }; result: AppSettings };
  connectors_list: { args: NoArgs; result: StoreAccount[] };
  /** Opens the login (browser or own window); the result arrives as `connector-login-finished`. */
  connector_login_start: { args: { store: ConnectableStore }; result: ConnectorLoginStart };
  /** Finishes a login with a pasted code (Epic "Alternativer Login"). */
  connector_login_complete: { args: { store: ConnectableStore; code: string }; result: StoreAccount };
  connector_login_cancel: { args: { store: ConnectableStore }; result: null };
  connector_refresh: { args: { store: ConnectableStore }; result: StoreAccount };
  connector_logout: { args: { store: ConnectableStore; keepGames: boolean }; result: StoreAccount };
  /** Installed games found on this computer (no login needed); null = all stores. */
  connector_detect_local: { args: { store: ConnectableStore | null }; result: LocalStoreGame[] };
  /** Imports owned games (when signed in) and installed games of one store. */
  connector_import_library: { args: { store: ConnectableStore }; result: ImportSummary };
  achievements_sync: { args: { store: ConnectableStore | null }; result: AchievementsSyncSummary };
  cove_achievements_list: { args: NoArgs; result: CoveAchievement[] };
  plugins_list: { args: NoArgs; result: PluginInfo[] };
  plugins_set_enabled: { args: { id: string; enabled: boolean }; result: PluginInfo };
  /** Grants the requested permissions (after the user confirmed them) and enables the plugin. */
  plugins_approve: { args: { id: string }; result: PluginInfo };
  /** Reads `plugin.json` of a folder for the install dialog. */
  plugins_inspect: { args: { path: string }; result: PluginManifestPreview };
  /** Copies the folder into Cove's plugin folder and grants the confirmed permissions. */
  plugins_install: { args: { path: string }; result: PluginInfo };
  plugins_uninstall: { args: { id: string }; result: null };
  plugins_open_folder: { args: NoArgs; result: null };
  /** Plugin API (called by the plugin host for a running plugin). */
  plugin_storage_get: { args: { pluginId: string; key: string }; result: unknown };
  plugin_storage_set: { args: { pluginId: string; key: string; value: unknown }; result: null };
  plugin_storage_remove: { args: { pluginId: string; key: string }; result: null };
  plugin_storage_keys: { args: { pluginId: string }; result: string[] };
  plugin_define_achievements: { args: { pluginId: string; achievements: unknown[] }; result: number };
  plugin_library_add: { args: { pluginId: string; game: PluginGameInput }; result: LibraryItem };
  downloads_list: { args: NoArgs; result: DownloadItem[] };
  /**
   * Store games: GOG and Epic games are installed by Cove into `target` (install dialog).
   * Steam installs, and Epic installs without `target` (anti-cheat …), go to the store's client.
   */
  downloads_enqueue: { args: { gameId: GameId; target: InstallTarget | null }; result: null };
  /** Sizes for the install dialog of a GOG or Epic game (reads the store's build manifest). */
  downloads_preview_store: { args: { gameId: GameId }; result: InstallPreview };
  /** Sizes for the install dialog (asks the server for the file size). */
  downloads_preview_url: { args: { input: DirectDownloadInput }; result: InstallPreview };
  downloads_add_url: { args: { input: DirectDownloadInput; target: InstallTarget }; result: DownloadItem };
  downloads_add_itch: {
    /** `extras`: upload ids of extras (soundtrack …) for the game's "Extras" folder. */
    args: { gameId: number; uploadId: number; downloadKeyId: number | null; title: string; target: InstallTarget; extras: number[] };
    result: DownloadItem;
  };
  itch_status: { args: NoArgs; result: ItchStatus };
  itch_set_api_key: { args: { apiKey: string }; result: ItchStatus };
  itch_clear_api_key: { args: NoArgs; result: ItchStatus };
  itch_owned_games: { args: NoArgs; result: ItchGame[] };
  /** A free game by its page, e.g. https://someone.itch.io/game */
  itch_lookup: { args: { url: string }; result: ItchGame };
  itch_uploads: { args: { gameId: number; downloadKeyId: number | null }; result: ItchUpload[] };
  downloads_set_status: { args: { id: string; status: DownloadStatus }; result: null };
  /** Starts a download now, outside the download schedule's window too. */
  downloads_start_now: { args: { id: string }; result: null };
  downloads_reorder: { args: { orderedIds: string[] }; result: null };
  downloads_clear_history: { args: NoArgs; result: null };
  system_profile: { args: NoArgs; result: UserProfile };
  system_about: { args: NoArgs; result: AboutInfo };
  /** Native folder picker; null when the user cancels. */
  system_pick_folder: { args: { defaultPath: string | null }; result: string | null };
  /** Free space, write access and the "Program Files" warning for a folder. */
  system_folder_info: { args: { path: string }; result: FolderInfo };
  /** Asks the release server for a newer version (signed `latest.json`). */
  updates_check: { args: NoArgs; result: UpdateCheck };
  /** Downloads, verifies and installs the update, then restarts Cove. */
  updates_install: { args: NoArgs; result: null };
  catalog_status: { args: NoArgs; result: CatalogStatus };
  catalog_set_credentials: { args: { credentials: CatalogCredentials }; result: CatalogStatus };
  catalog_clear_credentials: { args: { provider: CatalogProviderId }; result: CatalogStatus };
  catalog_search: { args: { query: string }; result: CatalogPage };
  catalog_browse: { args: { filter: CatalogFilter; sort: CatalogSort; page: number }; result: CatalogPage };
  catalog_game_details: { args: { gameId: string }; result: CatalogGameDetails };
  catalog_similar: { args: { gameId: string }; result: CatalogPage };
  /** How long games take, per catalogue id (`igdb-…`); ids without data are left out. */
  catalog_time_to_beat: { args: { catalogIds: string[] }; result: Record<string, TimeToBeat> };
  library_match_candidates: { args: { gameId: GameId }; result: MatchCandidate[] };
  library_link_catalog: { args: { gameId: GameId; catalogId: string }; result: LibraryItem };
  library_reject_match: { args: { gameId: GameId }; result: LibraryItem };
  library_rematch: { args: { gameId: GameId }; result: null };
  recommendations_for_user: { args: { limit: number }; result: Recommendation[] };
  recommendations_discover: { args: { limit: number }; result: Recommendation[] };
  recommendations_similar: { args: { gameId: string; limit: number }; result: Recommendation[] };
  recommendation_explain: { args: { gameId: string }; result: string };
}

export type CoveCommand = keyof CoveCommands;

/** Events emitted by the core (name → payload). */
export interface CoveEvents {
  /** A game's saves were synced, or a conflict came up. */
  "save-sync-changed": { gameId: GameId };
  /** A library sync ran; `changed`: this computer's library changed. */
  "library-sync-changed": { changed: boolean };
  "game-state-changed": GameStateEvent;
  /** An entry of the macOS menu bar (`settings`, `quit`, `nav-home` …). */
  "menu-action": string;
  "downloads-changed": DownloadItem[];
  "download-progress": DownloadProgress;
  "library-match-changed": LibraryMatchEvent;
  "connector-login-finished": ConnectorLoginFinished;
  "store-sync-progress": SyncProgress;
  "achievement-unlocked": CoveAchievement;
  "update-progress": UpdateProgress;
  "game-move-progress": GameMoveProgress;
  "proton-progress": ProtonProgress;
  "price-alert": PriceAlert;
  "gamepad-input": GamepadInput;
  "gamepads-changed": GamepadInfo[];
}

export type CoveEvent = keyof CoveEvents;
