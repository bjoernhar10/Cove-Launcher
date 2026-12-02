import { api } from "../../api/index.ts";
import { useQuery } from "../../hooks/useQuery.ts";
import { usePreferences } from "../../stores/preferences.ts";

/** The artwork of the game played last (the one Home shows big), if any. */
function useHeroArtwork(enabled: boolean): string | null {
  const library = useQuery("library", api.library.listLibrary);
  if (!enabled || library.status !== "success") return null;
  const last = library.data
    .filter((item) => item.entry.lastPlayedAt !== null)
    .sort((a, b) => (b.entry.lastPlayedAt ?? "").localeCompare(a.entry.lastPlayedAt ?? ""))[0];
  return last ? (last.game.artwork.header.url ?? last.game.artwork.cover.url) : null;
}

/**
 * Liquid Glass' window background: soft grey light, or (Settings → Design) the
 * strongly blurred artwork of the game played last. One element behind everything.
 */
export function GlassBackdrop() {
  const artworkBackground = usePreferences((s) => s.artworkBackground);
  const artwork = useHeroArtwork(artworkBackground);
  return (
    <div data-glass-backdrop aria-hidden>
      {artwork ? (
        <img src={artwork} alt="" decoding="async" />
      ) : (
        <>
          <div data-light="1" />
          <div data-light="2" />
          <div data-light="3" />
        </>
      )}
    </div>
  );
}
