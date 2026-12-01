import type { LibraryImportKind, LibraryImportPreview } from "@cove/shared";
import { Library } from "lucide-react";
import { useState } from "react";
import { api } from "../api/index.ts";
import { Button } from "../components/ui/Button.tsx";
import { Dialog } from "../components/ui/Dialog.tsx";
import { useMessages } from "../i18n/index.ts";
import { formatNumber } from "../lib/format.ts";
import { invalidateQueries } from "../stores/query.ts";
import { errorMessage, toast } from "../stores/toasts.ts";

/** Playtime, favourites, collections and status from Playnite or GOG Galaxy. */
export function LibraryImport() {
  const t = useMessages();
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<LibraryImportPreview | null>(null);
  const canImport = preview !== null && preview.updated + preview.added > 0;

  async function pick(kind: LibraryImportKind): Promise<void> {
    setBusy(true);
    try {
      const picked = await api.system.pickLauncherImport(kind);
      if (picked) setPreview(picked);
    } catch (error: unknown) {
      toast(errorMessage(error), "danger");
    } finally {
      setBusy(false);
    }
  }

  async function apply(file: LibraryImportPreview): Promise<void> {
    setBusy(true);
    try {
      const result = await api.system.applyLauncherImport(file.path, file.kind);
      toast(t.launcherImport.imported(result.updated, result.added, result.skipped));
      setPreview(null);
      invalidateQueries();
    } catch (error: unknown) {
      toast(errorMessage(error), "danger");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="launcher-import" className="mt-10">
      <h3 id="launcher-import" className="text-base font-semibold text-fg">
        {t.launcherImport.title}
      </h3>
      <p className="mt-1 text-sm text-fg-muted">{t.launcherImport.text}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button icon={Library} disabled={busy} onClick={() => void pick("playnite")}>
          {t.launcherImport.playnite}
        </Button>
        <Button icon={Library} disabled={busy} onClick={() => void pick("gogGalaxy")}>
          {t.launcherImport.galaxy}
        </Button>
      </div>
      <Dialog
        open={preview !== null}
        onClose={() => {
          setPreview(null);
        }}
        title={t.launcherImport.importTitle}
        description={preview?.kind === "gogGalaxy" ? t.launcherImport.galaxyFrom : t.launcherImport.playniteFrom}
        footer={
          <>
            <Button
              onClick={() => {
                setPreview(null);
              }}
            >
              {t.common.cancel}
            </Button>
            <Button variant="primary" disabled={busy || !canImport} onClick={() => void (preview && apply(preview))}>
              {t.launcherImport.importNow}
            </Button>
          </>
        }
      >
        {preview && (
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              {(
                [
                  [t.launcherImport.found, preview.found],
                  [t.launcherImport.updated, preview.updated],
                  [t.launcherImport.added, preview.added],
                  [t.launcherImport.skipped, preview.skipped],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-4 border-b border-border py-2">
                  <dt className="text-fg-muted">{label}</dt>
                  <dd className="num text-fg">{formatNumber(value)}</dd>
                </div>
              ))}
            </dl>
            {!canImport && <p className="text-sm text-fg-muted">{t.launcherImport.nothing}</p>}
            {preview.added > 0 && <p className="text-sm text-fg-muted">{t.launcherImport.note}</p>}
          </div>
        )}
      </Dialog>
    </section>
  );
}
