# Looks: Classic and Liquid Glass

Cove has two looks, chosen under Settings → Design (and once at the first start):

- **Classic**, the default: calm, flat, one accent colour. Its rules are the design rules in
  `CLAUDE.md`, its values `apps/desktop/src/styles/tokens.css`.
- **Liquid Glass**: glass panels over the artwork of your games, dark only, no colour of its own.
  Everything it changes lives in `apps/desktop/src/styles/glass.css`.

Both use the same pages and components. Liquid Glass changes tokens and adds styles for a few
data attributes. Classic stays exactly as it was, checked pixel by pixel.

## How a look is applied

`applyAppearance` (`src/stores/preferences.ts`) sets attributes on `<html>`:

| Attribute | Values | Set when |
|---|---|---|
| `data-theme` | `dark` | always (the colour scheme; Cove has no light mode) |
| `data-accent` | `teal`, `sage`, `plum`, `clay` | Classic with an accent other than blue |
| `data-design` | `glass` | Liquid Glass |
| `data-glass` | `subtle`, `normal` | Liquid Glass ("Glas-Intensität") |
| `data-transparency` | `reduced` | Liquid Glass with "Transparenz reduzieren", the system's setting, or no `backdrop-filter` |

Classic sets none of the last three. Every rule in `glass.css` starts with
`:root[data-design="glass"]`, so Classic never matches one.

The look is stored in the core (`appearance.design`, `glassIntensity`, `reduceTransparency`,
`artworkBackground`; `null` design = never chosen) and in localStorage. `main.tsx` applies the
local copy before the first paint, so nothing flashes at the start; the core's values win once
they are loaded (`syncAppearanceWithCore`). Switching looks cross-fades with a view transition
(none with reduced motion).

## Tokens

Components only use the Tailwind utilities from `theme.css` (`bg-bg`, `bg-surface`, `text-fg-muted`,
`border-border`, `bg-accent` …), which read `--cove-*` variables. A look is first of all a set of
values for those variables:

- `tokens.css`: Classic's values (`:root[data-theme="dark"]`) and the accents.
- `glass.css`: Liquid Glass' values under `:root[data-design="glass"]`: a near-black background,
  translucent white surfaces, borders and hovers, text `#F5F5F7`, and a white "accent" (the primary
  button is a white pill with dark text). Radii go up through `--radius-md` / `--radius-lg`.

On top of the tokens, `glass.css` defines its own variables (`--glass-bg`, `--glass-blur`,
`--glass-border`, `--glass-shadow`, `--glass-dark-*`, `--glass-chip`). "Dezent" and "reduced
transparency" only change these variables.

## Glass surfaces

Components mark what they are; `glass.css` decides how it looks:

| Attribute | Meaning |
|---|---|
| `data-glass="panel"` | light glass (toolbar capsules, hero panels, the bar on cards) |
| `data-glass="content"` | dark glass for content (Home's lists) |
| `data-chip`, `data-variant`, `data-badge`, `[role=tablist][data-tabs]`, `data-segmented` | pills |
| `data-game-hero`, `data-hero-*`, `data-stats` | the game page's hero and stat tiles |
| `data-cover-badge` | the store on a library cover (hidden in Classic) |
| `data-page`, `data-page-title`, `data-section-title` | page spacing and headings |

Where the layout really differs, a component asks `useDesign()` and renders a small variant:
Home's hero and "Continue playing" cards, the deals and news panels, the toolbar's capsules,
and the window background (`GlassBackdrop`: grey light, or the blurred artwork of the game played
last).

## Performance

`backdrop-filter` re-renders every frame something behind it moves. Liquid Glass uses it only
where sharp artwork lies behind the glass: Home's hero panel, the bars on the "Continue playing"
cards, and the game page's panel. The sidebar, the toolbar and the content panels sit on the
already blurred window background, where a second blur looks the same. With blur there, scrolling
2500 games took about twice as long per frame. Grid items never blur; cover badges are only
translucent. `e2e/performance.e2e.ts` scrolls the library in both looks.

## Adding a look

1. Add the name to `DesignTheme` in `packages/shared/src/models.ts`, to the validation in
   `src-tauri/src/db/settings.rs`, and regenerate the schema (`npm run schemas -w @cove/shared`).
2. Create `styles/<look>.css`, import it in `global.css`, and start every rule with
   `:root[data-design="<look>"]`. Override the `--cove-*` tokens first, then style the data
   attributes above. Add the scoped selector `[data-design-scope="<look>"]` to the token block so
   the preview card in the picker shows it.
3. Teach `applyAppearance` the new value, and `LookPicker` (`features/LookPicker.tsx`) a card for it,
   with texts in `src/i18n/de.ts` and `en.ts`.
4. Keep Classic untouched: `COVE_VISUAL=1 npx playwright test visual` must still pass with 0 pixels
   difference. Check contrast (WCAG AA) and scrolling (`performance.e2e.ts`) in the new look.
