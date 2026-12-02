import { getCurrentWindow, type Window } from "@tauri-apps/api/window";
import type { MouseEvent } from "react";
import { useEffect, useState } from "react";
import { api } from "../../api/index.ts";
import { inTauri, isMac } from "../../lib/env.ts";

/** The app window, or null where there is none (tests, the browser). */
export function appWindow(): Window | null {
  if (!inTauri) return null;
  try {
    return getCurrentWindow();
  } catch {
    return null;
  }
}

/** Clicks on these start no window drag (they are controls). */
const INTERACTIVE = "button, a, input, select, textarea, [role=button], [role=link]";

/**
 * Drag region for macOS: a press drags the window, a double click does what
 * System Settings says (zoom, minimize or nothing). Tauri's own drag region
 * always zooms, so macOS uses this instead of `data-tauri-drag-region`.
 */
export function onMacTitleMouseDown(event: MouseEvent): void {
  if (!inTauri || event.button !== 0) return;
  if (event.target instanceof Element && event.target.closest(INTERACTIVE)) return;
  if (event.detail === 2) {
    void api.system.titleDoubleClick().catch(() => undefined);
    return;
  }
  if (event.detail === 1) void appWindow()?.startDragging().catch(() => undefined);
}

/**
 * Props that make an element part of the title bar: Tauri's drag region, or on
 * macOS the handler, set only on the outer element (`outer`) so a click inside
 * runs it once.
 */
export function dragRegion(outer = true): { "data-tauri-drag-region"?: true; onMouseDown?: (event: MouseEvent) => void } {
  if (!isMac) return { "data-tauri-drag-region": true };
  return outer ? { onMouseDown: onMacTitleMouseDown } : {};
}

/** macOS: the window is in full screen (the traffic lights are hidden, their space is free). */
export function useMacFullscreen(): boolean {
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const win = isMac ? appWindow() : null;
    if (!win) return;
    let active = true;
    const check = () => {
      win.isFullscreen().then(
        (value) => {
          if (active) setFullscreen(value);
        },
        () => undefined,
      );
    };
    check();
    const off = win.onResized(check);
    return () => {
      active = false;
      void off.then(
        (unlisten) => {
          unlisten();
        },
        () => undefined,
      );
    };
  }, []);
  return fullscreen;
}

export interface NativeMenuItem {
  text: string;
  action: () => void;
  /** A check mark (favourite …). */
  checked?: boolean;
}

/** macOS: a native context menu at the pointer. */
export async function popupNativeMenu(items: (NativeMenuItem | "separator")[]): Promise<void> {
  const { Menu } = await import("@tauri-apps/api/menu");
  const menu = await Menu.new({
    items: items.map((item) =>
      item === "separator"
        ? { item: "Separator" as const }
        : item.checked === undefined
          ? { text: item.text, action: item.action }
          : { text: item.text, checked: item.checked, action: item.action },
    ),
  });
  await menu.popup();
}
