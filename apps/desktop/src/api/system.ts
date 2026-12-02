import type { AboutInfo, AccentColor, FolderInfo, GameTools, ImportPreview, ImportResult, LibraryImportKind, LibraryImportPreview, LibraryImportResult, SunshineStatus, UpdateCheck, UpdateProgress, UserProfile } from "@cove/shared";
import { call, subscribe } from "./transport.ts";

export function getProfile(): Promise<UserProfile> {
  return call("system_profile", {});
}

/** Linux: which game tools (MangoHud, GameMode, gamescope) are installed. */
export function gameTools(): Promise<GameTools> {
  return call("system_game_tools", {});
}

export function getAbout(): Promise<AboutInfo> {
  return call("system_about", {});
}

/** Native folder picker, starting at `defaultPath`; null when cancelled. */
export function pickFolder(defaultPath: string | null): Promise<string | null> {
  return call("system_pick_folder", { defaultPath });
}

/** Free space, write access and the "Program Files" warning for a folder. */
export function folderInfo(path: string): Promise<FolderInfo> {
  return call("system_folder_info", { path });
}

/** Asks the release server whether a newer Cove exists. */
export function checkForUpdates(): Promise<UpdateCheck> {
  return call("updates_check", {});
}

/** Downloads, verifies and installs the update; Cove restarts when done. */
export async function installUpdate(): Promise<void> {
  await call("updates_install", {});
}

export function subscribeUpdateProgress(handler: (progress: UpdateProgress) => void): () => void {
  return subscribe("update-progress", handler);
}

/** Opens a web link in the user's default browser. */
export async function openExternal(url: string): Promise<void> {
  if (!/^https?:\/\//.test(url)) throw new Error(`Nur Web-Links erlaubt: ${url}`);
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener");
  }
}

/** Saves library, playtime, collections, wishlist and settings to a file the user picks; null when cancelled. */
export function exportData(): Promise<string | null> {
  return call("data_export", {});
}

/** Lets the user pick an export file; null when cancelled. */
export function pickImport(): Promise<ImportPreview | null> {
  return call("data_import_pick", {});
}

/** Merges an export into this Cove (never deletes anything). */
export function importData(path: string, settings: boolean): Promise<ImportResult> {
  return call("data_import", { path, settings });
}

/** Playnite and GOG Galaxy at their usual places (first start). */
export function detectLauncherImports(): Promise<LibraryImportPreview[]> {
  return call("library_import_detect", {});
}

/** The user picks a Playnite library folder or a GOG Galaxy database. Null when cancelled. */
export function pickLauncherImport(kind: LibraryImportKind): Promise<LibraryImportPreview | null> {
  return call("library_import_pick", { kind });
}

/** Applies a launcher import. Playtime only goes up; empty fields are filled. */
export function applyLauncherImport(path: string, kind: LibraryImportKind): Promise<LibraryImportResult> {
  return call("library_import_apply", { path, kind });
}

/** Sunshine (game streaming) on this computer and how many of Cove's games are in its list. */
export function sunshineStatus(): Promise<SunshineStatus> {
  return call("sunshine_status", {});
}

/** Puts every installed game Cove can start into Sunshine's app list. */
export function sunshineSync(): Promise<SunshineStatus> {
  return call("sunshine_sync", {});
}

/** Takes Cove's games out of Sunshine's app list. */
export function sunshineRemove(): Promise<SunshineStatus> {
  return call("sunshine_remove", {});
}

/** Double click on the title bar: zoom, minimize or nothing, as macOS is set up. */
export async function titleDoubleClick(): Promise<void> {
  await call("window_title_double_click", {});
}

/** Quits Cove (the macOS menu, after asking about running downloads). */
export async function quit(): Promise<void> {
  await call("app_quit", {});
}

/** An entry of the macOS menu bar was chosen (`settings`, `nav-home` …). */
export function subscribeMenu(handler: (action: string) => void): () => void {
  return subscribe("menu-action", handler);
}

/** macOS: the system accent colour as the nearest Cove accent; null elsewhere. */
export function systemAccent(): Promise<AccentColor | null> {
  return call("system_accent", {});
}

/** The system asks for less transparency (macOS, Windows); Liquid Glass then shows solid panels. */
export function reduceTransparency(): Promise<boolean> {
  return call("system_reduce_transparency", {});
}
