import type { AccentColor, AppearanceSettings, CollectionId, DesignTheme, GlassIntensity, PlayStatus, StoreSource } from "@cove/shared";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { api } from "../api/index.ts";
import { isLanguage, setLanguage } from "../i18n/index.ts";

export type LibraryView = "grid" | "list";
/** The fixed groups of the library. */
export type BuiltinGroup = "all" | "installed" | "favorites" | StoreSource;
/** A fixed group or one of the user's collections (`collection:<id>`). */
export type LibraryGroup = BuiltinGroup | `collection:${string}`;

/** Library filter by how long a game takes (main story and extras). */
export type LengthFilter = "any" | "short" | "medium" | "long" | "veryLong";
/** My Library's progress filter: any game, one status, or games without one. */
export type ProgressFilter = "any" | "none" | PlayStatus;

export function collectionGroup(id: CollectionId): LibraryGroup {
  return `collection:${id}`;
}

/** What `applyAppearance` needs. */
export interface Appearance {
  accent: AccentColor;
  /** The system accent as the nearest Cove accent (macOS, for `accent: "system"`). */
  systemAccent: AccentColor;
  /** The look; null = not chosen yet (shown as Classic). */
  design: DesignTheme | null;
  glassIntensity: GlassIntensity;
  /** Settings → Design: solid panels instead of glass. */
  reduceTransparency: boolean;
  /** The system asks for less transparency (macOS, Windows). */
  systemReduceTransparency: boolean;
  artworkBackground: boolean;
}

interface PreferencesState extends Appearance {
  sidebarCollapsed: boolean;
  libraryView: LibraryView;
  libraryGroup: LibraryGroup;
  libraryLength: LengthFilter;
  libraryProgress: ProgressFilter;
  /** Statistics page: "all" or a year. */
  statsRange: string;
  /** The first-start setup was shown (or the library already had games). */
  setupDone: boolean;
  setAccent: (accent: AccentColor) => void;
  /** Switches the look with a short cross-fade. */
  setDesign: (design: DesignTheme) => void;
  setGlass: (patch: Partial<Pick<Appearance, "glassIntensity" | "reduceTransparency" | "artworkBackground">>) => void;
  toggleSidebar: () => void;
  setLibraryView: (view: LibraryView) => void;
  setLibraryGroup: (group: LibraryGroup) => void;
  setLibraryLength: (length: LengthFilter) => void;
  setLibraryProgress: (progress: ProgressFilter) => void;
  setStatsRange: (range: string) => void;
  finishSetup: () => void;
}

/** Client-side UI preferences, persisted in localStorage so the accent applies before first paint. */
export const usePreferences = create<PreferencesState>()(
  persist(
    (set, get) => ({
      accent: "blue",
      systemAccent: "blue",
      design: null,
      glassIntensity: "normal",
      reduceTransparency: false,
      systemReduceTransparency: false,
      artworkBackground: false,
      sidebarCollapsed: false,
      libraryView: "grid",
      libraryGroup: "all",
      libraryLength: "any",
      libraryProgress: "any",
      statsRange: "all",
      setupDone: false,
      setAccent: (accent) => {
        set({ accent });
      },
      setDesign: (design) => {
        const apply = () => {
          set({ design });
          applyAppearance(get());
        };
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reduced || (get().design ?? "classic") === design || typeof document.startViewTransition !== "function") apply();
        else document.startViewTransition(apply);
      },
      setGlass: (patch) => {
        set(patch);
      },
      toggleSidebar: () => {
        set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed }));
      },
      setLibraryView: (libraryView) => {
        set({ libraryView });
      },
      setLibraryGroup: (libraryGroup) => {
        set({ libraryGroup });
      },
      setLibraryLength: (libraryLength) => {
        set({ libraryLength });
      },
      setLibraryProgress: (libraryProgress) => {
        set({ libraryProgress });
      },
      setStatsRange: (statsRange) => {
        set({ statsRange });
      },
      finishSetup: () => {
        set({ setupDone: true });
      },
    }),
    { name: "cove.preferences" },
  ),
);

/** The look in use: null (not chosen yet) is Classic. */
export function useDesign(): DesignTheme {
  return usePreferences((s) => s.design ?? "classic");
}

/** Browsers without `backdrop-filter` get solid panels. */
function supportsGlass(): boolean {
  return typeof CSS !== "undefined" && (CSS.supports("backdrop-filter", "blur(1px)") || CSS.supports("-webkit-backdrop-filter", "blur(1px)"));
}

/**
 * Applies the look to <html>: always the (only, dark) colour scheme; Classic the accent,
 * Liquid Glass `data-design="glass"`, its intensity and solid panels when transparency is reduced.
 * Classic sets nothing new, so it stays exactly as it was. Called before first render and on every change.
 */
export function applyAppearance(appearance: Appearance): void {
  const root = document.documentElement;
  root.dataset.theme = "dark";
  if (appearance.design === "glass") {
    root.dataset.design = "glass";
    root.dataset.glass = appearance.glassIntensity;
    if (appearance.reduceTransparency || appearance.systemReduceTransparency || !supportsGlass()) root.dataset.transparency = "reduced";
    else delete root.dataset.transparency;
    // Glass has no colour of its own: the colour comes from the artwork.
    delete root.dataset.accent;
    return;
  }
  delete root.dataset.design;
  delete root.dataset.glass;
  delete root.dataset.transparency;
  const accent = appearance.accent === "system" ? appearance.systemAccent : appearance.accent;
  if (accent === "blue") delete root.dataset.accent;
  else root.dataset.accent = accent;
}

/** The appearance settings as the core stores them. */
export function appearanceSettings(state: Appearance = usePreferences.getState()): AppearanceSettings {
  return {
    theme: "dark",
    accent: state.accent,
    design: state.design,
    glassIntensity: state.glassIntensity,
    reduceTransparency: state.reduceTransparency,
    artworkBackground: state.artworkBackground,
  };
}

const ACCENTS: readonly AccentColor[] = ["blue", "teal", "sage", "plum", "clay", "system"];
const STORED: readonly (keyof Appearance)[] = ["accent", "design", "glassIntensity", "reduceTransparency", "artworkBackground"];

/**
 * Keeps accent and language in sync with the core's settings: the stored values win
 * at startup (localStorage only avoids a flash), every later change is saved.
 * Returns the unsubscribe function.
 */
export function syncAppearanceWithCore(): () => void {
  let ready = false;
  const save = () => {
    void api.settings
      .getSettings()
      .then((settings) => api.settings.saveSettings({ ...settings, appearance: appearanceSettings() }))
      .catch(() => undefined);
  };
  api.settings.getSettings().then(
    (settings) => {
      const stored = settings.appearance;
      const accent = ACCENTS.find((a) => a === stored.accent);
      // A look picked here but not stored yet (the save lost a race with this load) stays.
      const design = stored.design ?? usePreferences.getState().design;
      usePreferences.setState({
        ...(accent ? { accent } : {}),
        design,
        glassIntensity: stored.glassIntensity,
        reduceTransparency: stored.reduceTransparency,
        artworkBackground: stored.artworkBackground,
      });
      if (isLanguage(settings.general.language)) setLanguage(settings.general.language);
      ready = true;
      if (design !== stored.design) save();
    },
    () => undefined, // no core (browser preview): keep local values
  );
  // The system's "reduce transparency", now and whenever Cove comes back to the front.
  const readSystem = () => {
    api.system.reduceTransparency().then(
      (systemReduceTransparency) => {
        usePreferences.setState({ systemReduceTransparency });
      },
      () => undefined,
    );
  };
  readSystem();
  window.addEventListener("focus", readSystem);
  const off = usePreferences.subscribe((state, prev) => {
    if (ready && STORED.some((key) => state[key] !== prev[key])) save();
  });
  return () => {
    off();
    window.removeEventListener("focus", readSystem);
  };
}
