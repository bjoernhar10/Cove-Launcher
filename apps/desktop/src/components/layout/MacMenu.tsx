import { ProgressBarStatus } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../../api/index.ts";
import { useMessages } from "../../i18n/index.ts";
import { selectActive, selectQueued, useDownloads } from "../../stores/downloads.ts";
import { usePreferences } from "../../stores/preferences.ts";
import { errorMessage, toast } from "../../stores/toasts.ts";
import { useUi } from "../../stores/ui.ts";
import { Button } from "../ui/Button.tsx";
import { Dialog } from "../ui/Dialog.tsx";
import { appWindow } from "./macWindow.ts";

const ROUTES: Record<string, string> = {
  settings: "/settings/general",
  "check-updates": "/settings/about",
  "nav-home": "/",
  "nav-catalogue": "/catalogue",
  "nav-library": "/library",
  "nav-downloads": "/downloads",
};

/** Percent of the running downloads, or null when nothing runs. */
function downloadPercent(items: ReturnType<typeof useDownloads.getState>["items"]): number | null {
  const active = selectActive(items);
  const total = active.reduce((sum, item) => sum + item.download.totalBytes, 0);
  if (total <= 0) return null;
  const done = active.reduce((sum, item) => sum + item.download.downloadedBytes, 0);
  return Math.min(100, Math.floor((done / total) * 100));
}

/** The Dock: open downloads as the badge, their progress as the bar under the icon. */
function useDockStatus(): void {
  const pending = useDownloads((s) => selectActive(s.items).length + selectQueued(s.items).length);
  const percent = useDownloads((s) => downloadPercent(s.items));
  useEffect(() => {
    appWindow()
      ?.setBadgeCount(pending > 0 ? pending : undefined)
      .catch(() => undefined);
  }, [pending]);
  useEffect(() => {
    appWindow()
      ?.setProgressBar(percent === null ? { status: ProgressBarStatus.None } : { status: ProgressBarStatus.Normal, progress: percent })
      .catch(() => undefined);
  }, [percent]);
}

/** The system accent colour, read at the start and whenever Cove comes to the front. */
function useSystemAccent(): void {
  useEffect(() => {
    const read = () => {
      api.system.systemAccent().then(
        (accent) => {
          if (accent !== null) usePreferences.setState({ systemAccent: accent });
        },
        () => undefined,
      );
    };
    read();
    window.addEventListener("focus", read);
    return () => {
      window.removeEventListener("focus", read);
    };
  }, []);
}

/** macOS: the menu bar's entries (the core sends them as `menu-action`) and the Dock icon. */
export function MacMenu() {
  const t = useMessages();
  const navigate = useNavigate();
  const [quitCount, setQuitCount] = useState<number | null>(null);
  useDockStatus();
  useSystemAccent();

  useEffect(
    () =>
      api.system.subscribeMenu((action) => {
        const route = ROUTES[action];
        if (route !== undefined) {
          void navigate(route);
          return;
        }
        const ui = useUi.getState();
        switch (action) {
          case "quit": {
            const running = selectActive(useDownloads.getState().items).length;
            if (running > 0) setQuitCount(running);
            else void api.system.quit();
            break;
          }
          case "add-game":
            ui.openAddGame({ mode: "manual" });
            break;
          case "scan-folder":
            ui.openAddGame({ mode: "scan" });
            break;
          case "search":
            ui.setPaletteOpen(true);
            break;
          case "toggle-sidebar":
            usePreferences.getState().toggleSidebar();
            break;
          case "reload":
            window.location.reload();
            break;
        }
      }),
    [navigate],
  );

  const close = () => {
    setQuitCount(null);
  };
  return (
    <Dialog
      open={quitCount !== null}
      onClose={close}
      title={t.macMenu.quitTitle}
      description={t.macMenu.quitText(quitCount ?? 0)}
      footer={
        <>
          <Button onClick={close}>{t.common.cancel}</Button>
          <Button
            variant="danger"
            onClick={() => {
              api.system.quit().catch((error: unknown) => {
                toast(errorMessage(error), "danger");
              });
            }}
          >
            {t.macMenu.quit}
          </Button>
        </>
      }
    >
      {null}
    </Dialog>
  );
}
