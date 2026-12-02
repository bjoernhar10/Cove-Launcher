import { useMessages } from "../i18n/index.ts";
import type { DesignTheme, Game } from "@cove/shared";
import { Check } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import { GameCover } from "../components/game/GameCover.tsx";
import { cx } from "../lib/cx.ts";
import { useDesign } from "../stores/preferences.ts";

const LOOKS: readonly DesignTheme[] = ["classic", "glass"];

/** Placeholder games for the previews (drawn by `GameCover`, no images). */
const PREVIEW_GAMES: Pick<Game, "id" | "title" | "artwork">[] = ["preview-a", "preview-b", "preview-c", "preview-d"].map((id) => ({
  id,
  title: "",
  artwork: { cover: { url: null, alt: "" }, header: { url: null, alt: "" }, screenshots: [] },
}));

/**
 * A small live rendering of a look, built from the same tokens, components and
 * glass styles as the app (`data-design-scope`), so it always matches.
 */
function LookPreview({ look }: { look: DesignTheme }) {
  const current = useDesign();
  const glass = look === "glass";
  // Classic inside a Classic window needs no scope, so it shows the chosen accent.
  const scope = glass || current === "glass" ? look : undefined;
  const panel = glass ? "panel" : undefined;
  const [hero, ...covers] = PREVIEW_GAMES;
  return (
    <div data-look-preview data-design-scope={scope} aria-hidden className={cx(!glass && "border border-border")}>
      <div
        data-look-preview-sidebar
        data-glass={panel}
        className={cx("flex w-1/4 shrink-0 flex-col gap-1 p-1", !glass && "-m-2 mr-0 border-r border-border bg-sidebar p-2")}
      >
        <span data-look-preview-pill className="h-2 rounded-sm bg-active" />
        <span data-look-preview-pill className="h-2 w-3/4 rounded-sm bg-hover" />
        <span data-look-preview-pill className="h-2 w-2/3 rounded-sm bg-hover" />
        <span data-look-preview-pill className="h-2 w-3/4 rounded-sm bg-hover" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span data-look-preview-pill data-glass={panel} className={cx("h-3 w-2/3 rounded-sm", !glass && "border border-border bg-sidebar")} />
        <div data-look-preview-card className="relative min-h-0 flex-1 overflow-hidden rounded-md">
          {hero && <GameCover game={hero} aspect="landscape" showTitle={false} className="h-full rounded-none" />}
          {glass && (
            <span data-glass="panel" className="absolute bottom-1 left-1 flex h-5 w-1/2 items-center rounded-md px-1">
              <span data-look-preview-pill className="h-2 w-6 bg-accent" />
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1">
          {covers.map((game) => (
            <div key={game.id} data-look-preview-card className="overflow-hidden rounded-md">
              <GameCover game={game} aspect="wide" showTitle={false} className="rounded-none" />
            </div>
          ))}
        </div>
        {!glass && <span className="h-2 w-6 rounded-sm bg-accent" />}
      </div>
    </div>
  );
}

/** Classic or Liquid Glass as two big cards (a radio group: arrow keys, Enter, Space). */
export function LookPicker({ value, onChange }: { value: DesignTheme; onChange: (look: DesignTheme) => void }) {
  const t = useMessages();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent, index: number): void {
    const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (delta === 0) return;
    event.preventDefault();
    const next = (index + delta + LOOKS.length) % LOOKS.length;
    const look = LOOKS[next];
    if (look) {
      onChange(look);
      refs.current[next]?.focus();
    }
  }

  return (
    <div role="radiogroup" aria-label={t.design.look} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {LOOKS.map((look, index) => {
        const selected = look === value;
        return (
          <button
            key={look}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              onChange(look);
            }}
            onKeyDown={(event) => {
              onKeyDown(event, index);
            }}
            className={cx(
              "flex flex-col gap-3 rounded-lg border p-3 text-left transition-colors duration-150 ease-out",
              selected ? "border-accent-text bg-active" : "border-border hover:bg-hover",
            )}
          >
            <LookPreview look={look} />
            <span className="flex items-start gap-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-fg">{look === "glass" ? t.design.glass : t.design.classic}</span>
                <span className="mt-1 block text-xs text-fg-muted">{look === "glass" ? t.design.glassText : t.design.classicText}</span>
              </span>
              <span
                aria-hidden
                className={cx(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border",
                  selected ? "border-accent bg-accent text-on-accent" : "border-border-input",
                )}
              >
                {selected && <Check />}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
