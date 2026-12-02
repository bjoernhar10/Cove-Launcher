import { Monitor, Square } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api/index.ts";
import { Button } from "../components/ui/Button.tsx";
import { Dialog } from "../components/ui/Dialog.tsx";
import { useQuery } from "../hooks/useQuery.ts";
import { useMessages } from "../i18n/index.ts";
import { useRunningGames } from "../stores/running.ts";
import { errorMessage, toast } from "../stores/toasts.ts";

/** The quick menu (View / Select / Share button): quit a running game, leave the TV mode. */
export function TvQuickMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useMessages();
  const navigate = useNavigate();
  const running = Object.keys(useRunningGames((s) => s.games));
  const library = useQuery("library", api.library.listLibrary);
  const [stopping, setStopping] = useState<string | null>(null);

  function title(gameId: string): string {
    const item = library.status === "success" ? library.data.find((i) => i.game.id === gameId) : undefined;
    return item?.game.title ?? t.common.unknown;
  }

  async function stop(gameId: string): Promise<void> {
    setStopping(gameId);
    try {
      await api.library.stopGame(gameId);
    } catch (error: unknown) {
      toast(errorMessage(error), "danger");
    } finally {
      setStopping(null);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={t.tv.quickMenu}>
      <div className="flex flex-col gap-4">
        {running.length > 0 && (
          <section aria-label={t.tv.running}>
            <h3 className="mb-2 text-sm font-medium text-fg-muted">{t.tv.running}</h3>
            <ul className="flex flex-col gap-2">
              {running.map((gameId) => (
                <li key={gameId} className="flex items-center gap-4 rounded-lg border border-border px-4 py-3">
                  <span className="min-w-0 flex-1 truncate text-base text-fg">{title(gameId)}</span>
                  <Button icon={Square} disabled={stopping !== null} onClick={() => void stop(gameId)}>
                    {t.tv.quitGame}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <Button
          icon={Monitor}
          onClick={() => {
            onClose();
            void navigate("/");
          }}
        >
          {t.tv.exit}
        </Button>
      </div>
    </Dialog>
  );
}
