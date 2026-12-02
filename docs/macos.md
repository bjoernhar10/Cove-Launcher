# Cove on macOS

Cove runs on macOS 12 (Monterey) and newer, natively on Apple Silicon and on Intel. This page
describes what is macOS-specific, the decisions behind it and how to check a build.

## What is native

- **Window:** the system title bar with its traffic lights (`titleBarStyle: Overlay`,
  `hiddenTitle`, `trafficLightPosition` in `src-tauri/tauri.macos.conf.json`). Cove's own window
  buttons are hidden; the sidebar keeps a row free for the traffic lights, except in full screen.
  A double click on the title bar does what System Settings → Desktop & Dock says (zoom, minimize
  or nothing; `window_title_double_click`, read from `AppleActionOnDoubleClick`).
- **Sidebar:** the window's own vibrancy (`windowEffects: sidebar`, needs `macOSPrivateApi`)
  shows through the sidebar; the content column paints its own background.
- **System font and scroll bars:** `html[data-platform="macos"]` switches to the system font
  (San Francisco) and leaves the overlay scroll bars to macOS.
- **Menu bar** (`src-tauri/src/macos.rs`): Cove, Ablage/File, Bearbeiten/Edit, Darstellung/View,
  Bibliothek/Library, Fenster/Window, Hilfe/Help, in the UI language (rebuilt when it changes).
  Entries the webview handles arrive as the `menu-action` event (`components/layout/MacMenu.tsx`).

  | Entry | Shortcut |
  |---|---|
  | Settings … | ⌘, |
  | Add Game … | ⌘N |
  | Search … | ⌘K |
  | Toggle Sidebar | ⌃⌘S |
  | Reload | ⌘R |
  | Home, Catalogue, My Library, Downloads | ⌘1 … ⌘4 |
  | Quit Cove | ⌘Q (asks while downloads run) |
  | Close Window | ⌘W (hides the window; the Dock icon brings it back) |

- **Keyboard hints** show ⌘, ⌥ and ⇧ (`lib/env.ts`).
- **Context menu** on games in My Library: the system's own menu (Open, Favourite,
  Collections …).
- **Dock:** the number of open downloads as the badge, their progress as the bar under the icon.
- **Accent colour:** "System" (only on macOS) follows the system accent colour, shown as the
  nearest of Cove's five accents, so every accent keeps its checked contrast.
- **Icon:** `src-tauri/icons/macos/icon.svg` on Apple's icon grid (824 px body, continuous
  corners), turned into `icon.icns` with `npx tauri icon`.
- **Games:** Steam's library in `~/Library/Application Support/Steam`, Heroic in
  `~/Library/Application Support/heroic`, native GOG builds for macOS (`osx`), app bundles as start
  files (started with `open -W -a`, so the playtime counts until the game quits) and Windows games
  in a CrossOver bottle (prefix `…/CrossOver/Bottles/<bottle>`, started with CrossOver's
  `wine --bottle`).
- **Logins** live in the macOS keychain (the `keyring` crate's Apple backend, same as on the
  other systems).

## Decisions

- **No `NSGlassEffectView` / native vibrancy views beyond the window effect.** Using AppKit views
  directly needs Objective-C calls (`objc2`), which are `unsafe`; Cove has no `unsafe` code. Classic
  uses the window's own vibrancy behind the sidebar (Tauri's `windowEffects`); Liquid Glass is CSS
  glass on every system (`docs/themes.md`) and paints its own dark background over the vibrancy.
  "Reduce transparency" (Accessibility → Display) is read with `defaults read
  com.apple.universalaccess reduceTransparency` (`system_reduce_transparency`); Liquid Glass then
  shows solid panels.
- **Bundle identifier stays `app.cove.desktop`**, so data, keychain entries and updates of
  existing installs carry over.
- **Two native builds instead of one universal binary.** The recommender sidecar is a PyInstaller
  binary, and a universal one needs a universal2 Python, which uv's Python builds are not. Each
  build (Apple Silicon on `macos-15`, Intel on `macos-15-intel`) is native with its own sidecars,
  and the updater picks the right one.
- **Hardened runtime** with three exceptions (`src-tauri/Entitlements.plist`): the webview's
  JIT, and library validation for the PyInstaller sidecar, which loads its libraries from a temp
  folder. They only apply to signed builds.

## Signing and notarization

The release workflow signs and notarizes the macOS builds when these repository secrets are set
(otherwise the builds stay unsigned):

| Secret | Content |
|---|---|
| `APPLE_CERTIFICATE` | the "Developer ID Application" certificate exported as `.p12`, base64 (`base64 -i cert.p12`) |
| `APPLE_CERTIFICATE_PASSWORD` | the password chosen when exporting it |
| `APPLE_SIGNING_IDENTITY` | optional, e.g. `Developer ID Application: Name (TEAMID)` |
| `APPLE_ID` | the Apple ID of the developer account |
| `APPLE_PASSWORD` | an app-specific password for that Apple ID (appleid.apple.com) |
| `APPLE_TEAM_ID` | the team id (developer.apple.com → Membership) |

This needs a paid Apple Developer Program membership. Unsigned builds work too; users allow them
once (README, "Install").

## Checking a build on a Mac

Nobody on the team has a Mac right now, so these checks are for whoever tests a release on one:

1. Install the `.dmg`: the window shows the background with the arrow, Cove goes into Applications.
2. First start (unsigned): allow it under System Settings → Privacy & Security.
3. Title bar: traffic lights sit in the sidebar's top row; dragging the empty top area moves the
   window; a double click zooms (or follows the system setting).
4. Full screen (green button): the traffic-light row disappears, nothing overlaps.
5. Menu bar: every entry and shortcut in the table above; switch the language in Settings, the
   menu follows.
6. ⌘W hides the window, a click on the Dock icon brings it back; ⌘Q during a download asks first.
7. Right-click a game in My Library: the system menu appears; "Favourite" toggles the star.
8. Start a download: the Dock icon shows a badge and a progress bar.
9. Settings → Design: "System" follows the accent colour set in System Settings.
10. Settings → Design → Liquid Glass: the sidebar floats, the traffic lights still sit in its top
    row; switch on "Reduce transparency" in System Settings → Accessibility → Display, bring Cove to
    the front: the panels turn solid.
11. Steam installed: its games appear; a game started from Cove counts playtime.
12. Sign in to a store, quit and restart Cove: still signed in (keychain).
