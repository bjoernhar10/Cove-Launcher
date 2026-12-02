import { useMessages } from "../../i18n/index.ts";
import { ArrowLeft, ArrowRight, Dices, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { useHistoryNav } from "../../hooks/useHistoryNav.ts";
import { useHotkey } from "../../hooks/useHotkey.ts";
import { altKeyLabel, isMac, modKeyLabel } from "../../lib/env.ts";
import { useDesign, usePreferences } from "../../stores/preferences.ts";
import { useUi } from "../../stores/ui.ts";
import { Button } from "../ui/Button.tsx";
import { Kbd } from "../ui/Feedback.tsx";
import { dragRegion } from "./macWindow.ts";
import { WindowControls } from "./WindowControls.tsx";

/** Top bar = custom title bar: drag region, history, global search, window buttons. */
export function Topbar() {
  const t = useMessages();
  const { canBack, canForward, back, forward } = useHistoryNav();
  const collapsed = usePreferences((s) => s.sidebarCollapsed);
  const toggleSidebar = usePreferences((s) => s.toggleSidebar);
  const openPalette = useUi((s) => s.setPaletteOpen);
  const setPickerOpen = useUi((s) => s.setPickerOpen);
  const glass = useDesign() === "glass";

  useHotkey("k", () => { openPalette(true); }, { mod: true });
  useHotkey("b", toggleSidebar, { mod: true });
  useHotkey("ArrowLeft", () => { if (canBack) back(); }, { alt: true });
  useHotkey("ArrowRight", () => { if (canForward) forward(); }, { alt: true });

  const sidebarLabel = `${collapsed ? t.topbar.expandSidebar : t.topbar.collapseSidebar} (${modKeyLabel}+B)`;
  const backLabel = `${t.topbar.back} (${altKeyLabel}+←)`;
  const forwardLabel = `${t.topbar.forward} (${altKeyLabel}+→)`;

  if (glass) {
    // Liquid Glass: single glass capsules (history, search, "What should I play?").
    return (
      <header {...dragRegion()} className="flex h-21 shrink-0 items-center gap-3 px-4 pt-3">
        <div data-glass="panel" className="flex h-12 shrink-0 items-center gap-1 rounded-full px-2">
          <Button variant="ghost" size="sm" iconOnly icon={collapsed ? PanelLeftOpen : PanelLeftClose} label={sidebarLabel} onClick={toggleSidebar} />
          <Button variant="ghost" size="sm" iconOnly icon={ArrowLeft} label={backLabel} disabled={!canBack} onClick={back} />
          <Button variant="ghost" size="sm" iconOnly icon={ArrowRight} label={forwardLabel} disabled={!canForward} onClick={forward} />
        </div>
        <button
          type="button"
          data-glass="panel"
          onClick={() => {
            openPalette(true);
          }}
          aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
          className="flex h-12 w-full max-w-xl min-w-0 items-center gap-3 rounded-full px-5 text-base text-fg-subtle"
        >
          <Search aria-hidden />
          <span className="min-w-0 flex-1 truncate text-left">{t.topbar.searchPlaceholder}</span>
          <span className="flex gap-1">
            <Kbd>{modKeyLabel}</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>
        <div {...dragRegion(false)} className="h-full flex-1" />
        <button
          type="button"
          data-glass="panel"
          onClick={() => {
            setPickerOpen(true);
          }}
          className="flex h-12 shrink-0 items-center gap-2 rounded-full px-5 text-sm font-medium text-fg"
        >
          <Dices aria-hidden />
          {t.picker.title}
        </button>
        {!isMac && <WindowControls />}
      </header>
    );
  }

  return (
    <header {...dragRegion()} className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-3">
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        icon={collapsed ? PanelLeftOpen : PanelLeftClose}
        label={sidebarLabel}
        onClick={toggleSidebar}
      />
      <Button variant="ghost" size="sm" iconOnly icon={ArrowLeft} label={backLabel} disabled={!canBack} onClick={back} />
      <Button variant="ghost" size="sm" iconOnly icon={ArrowRight} label={forwardLabel} disabled={!canForward} onClick={forward} />

      <button
        type="button"
        onClick={() => {
          openPalette(true);
        }}
        aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
        className="ml-3 flex h-8 w-full max-w-sm items-center gap-2 rounded-md border border-border bg-sidebar px-3 text-sm text-fg-subtle transition-colors duration-150 ease-out hover:border-border-strong"
      >
        <Search aria-hidden />
        <span className="flex-1 text-left">{t.topbar.searchPlaceholder}</span>
        <span className="flex gap-1">
          <Kbd>{modKeyLabel}</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <div {...dragRegion(false)} className="h-full flex-1" />
      {!isMac && <WindowControls />}
    </header>
  );
}
