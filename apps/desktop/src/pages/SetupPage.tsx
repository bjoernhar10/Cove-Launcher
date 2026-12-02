import type { ConnectableStore, ExternalGame, ExternalLauncher, LibraryImportPreview, LocalStoreGame } from "@cove/shared";
import { Check, Cloud, Gamepad2, Import, Joystick, Search, Tv } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api/index.ts";
import { Button, ButtonLink } from "../components/ui/Button.tsx";
import { EmptyState, LoadingRegion, Skeleton } from "../components/ui/Feedback.tsx";
import { Page, PageHeader } from "../components/ui/Page.tsx";
import { StoreIcon } from "../components/ui/StoreIcon.tsx";
import { useQuery } from "../hooks/useQuery.ts";
import { type Messages, useMessages } from "../i18n/index.ts";
import { cx } from "../lib/cx.ts";
import { SOURCE_LABELS } from "../lib/labels.ts";
import { StoreAccounts } from "./settings/AccountsTab.tsx";
import { useDesign, usePreferences } from "../stores/preferences.ts";
import { LookPicker } from "../features/LookPicker.tsx";
import { invalidateQueries } from "../stores/query.ts";
import { errorMessage, toast } from "../stores/toasts.ts";

type Step = "look" | "find" | "stores" | "done";

const LAUNCHER_NAMES: Record<ExternalLauncher, string> = {
  heroic: "Heroic",
  lutris: "Lutris",
  bottles: "Bottles",
  ubisoft: "Ubisoft Connect",
  ea: "EA",
  battleNet: "Battle.net",
  xbox: "Xbox",
};

/** One thing the setup can bring in: a store's installed games, a launcher's games, or a Playnite/Galaxy library. */
type Source =
  | { kind: "store"; id: string; store: ConnectableStore; games: LocalStoreGame[] }
  | { kind: "launcher"; id: string; launcher: ExternalLauncher; games: ExternalGame[] }
  | { kind: "import"; id: string; preview: LibraryImportPreview };

/** What was found on this computer, grouped by where it comes from. Sources that fail are left out. */
async function findSources(): Promise<Source[]> {
  const [local, launchers, imports] = await Promise.allSettled([
    api.accounts.detectLocal(null),
    api.library.launcherGames(),
    api.system.detectLauncherImports(),
  ]);
  const sources: Source[] = [];
  if (local.status === "fulfilled") {
    const byStore = new Map<ConnectableStore, LocalStoreGame[]>();
    for (const game of local.value.filter((g) => !g.inLibrary)) byStore.set(game.store, [...(byStore.get(game.store) ?? []), game]);
    for (const [store, games] of byStore) sources.push({ kind: "store", id: `store:${store}`, store, games });
  }
  if (launchers.status === "fulfilled") {
    const byLauncher = new Map<ExternalLauncher, ExternalGame[]>();
    for (const game of launchers.value.filter((g) => !g.inLibrary)) byLauncher.set(game.launcher, [...(byLauncher.get(game.launcher) ?? []), game]);
    for (const [launcher, games] of byLauncher) sources.push({ kind: "launcher", id: `launcher:${launcher}`, launcher, games });
  }
  if (imports.status === "fulfilled") {
    for (const preview of imports.value) sources.push({ kind: "import", id: `import:${preview.kind}`, preview });
  }
  return sources;
}

function sourceName(source: Source, t: Messages): string {
  if (source.kind === "store") return SOURCE_LABELS[source.store];
  if (source.kind === "launcher") return LAUNCHER_NAMES[source.launcher];
  return source.preview.kind === "playnite" ? t.launcherImport.playnite : t.launcherImport.galaxy;
}

function sourceDetail(source: Source, t: Messages): string {
  if (source.kind === "import") return t.setup.importDetail(source.preview.found);
  const titles = source.games.slice(0, 3).map((g) => g.title);
  return t.setup.gamesDetail(source.games.length, titles);
}

function SourceIcon({ source }: { source: Source }) {
  if (source.kind === "store") return <StoreIcon store={source.store} />;
  if (source.kind === "launcher") return <Gamepad2 aria-hidden />;
  return <Import aria-hidden />;
}

/** New games in a selection; Playnite and Galaxy only add what they know, so they don't count. */
function gameCount(sources: Source[]): number {
  return sources.reduce((sum, s) => sum + (s.kind === "import" ? 0 : s.games.length), 0);
}

/** Store games first, then launcher games; Playnite and Galaxy last so they find the games just added. */
async function bring(sources: Source[]): Promise<number> {
  let added = 0;
  for (const source of sources) {
    if (source.kind === "store") added += (await api.accounts.importLibrary(source.store)).added;
  }
  const ids = sources.flatMap((s) => (s.kind === "launcher" ? s.games.map((g) => g.id) : []));
  if (ids.length > 0) added += (await api.library.importLauncherGames(ids)).length;
  for (const source of sources) {
    if (source.kind === "import") added += (await api.system.applyLauncherImport(source.preview.path, source.preview.kind)).added;
  }
  return added;
}

function Steps({ step, withLook }: { step: Step; withLook: boolean }) {
  const t = useMessages();
  const order: Step[] = withLook ? ["look", "find", "stores", "done"] : ["find", "stores", "done"];
  const current = order.indexOf(step);
  // The last step is done as soon as it shows.
  const doneUpTo = step === "done" ? order.length : current;
  return (
    <ol aria-label={t.setup.stepsLabel} className="mb-8 flex flex-wrap items-center gap-2 text-sm">
      {order.map((s, i) => (
        <li key={s} aria-current={i === current ? "step" : undefined} className="flex items-center gap-2">
          {i > 0 && <span aria-hidden className="h-px w-8 bg-border" />}
          <span
            className={cx(
              "num flex size-6 items-center justify-center rounded-full border text-xs",
              i < doneUpTo && "border-accent bg-accent text-on-accent",
              i === doneUpTo && "border-accent text-fg",
              i > doneUpTo && "border-border text-fg-subtle",
            )}
          >
            {i < doneUpTo ? <Check aria-hidden /> : i + 1}
          </span>
          <span className={i === current ? "font-medium text-fg" : "text-fg-muted"}>{t.setup.steps[s]}</span>
        </li>
      ))}
    </ol>
  );
}

function FindStep({ onNext }: { onNext: () => void }) {
  const t = useMessages();
  const query = useQuery("setup/sources", findSources);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  if (query.status === "loading") {
    return (
      <LoadingRegion label={t.setup.searching} className="flex flex-col gap-2">
        <p className="mb-2 flex items-center gap-2 text-sm text-fg-muted">
          <Search aria-hidden />
          {t.setup.searching}
        </p>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </LoadingRegion>
    );
  }
  const sources = query.status === "success" ? query.data : [];
  const chosen = sources.filter((s) => !off.has(s.id));

  async function add(): Promise<void> {
    setBusy(true);
    try {
      const added = await bring(chosen);
      toast(t.setup.added(added));
      invalidateQueries();
      onNext();
    } catch (error: unknown) {
      toast(errorMessage(error), "danger");
    } finally {
      setBusy(false);
    }
  }

  if (sources.length === 0) {
    return (
      <>
        <div className="rounded-lg border border-border">
          <EmptyState compact icon={Search} title={t.setup.nothingTitle} description={t.setup.nothingText} />
        </div>
        <Footer>
          <Button variant="primary" onClick={onNext}>
            {t.setup.next}
          </Button>
        </Footer>
      </>
    );
  }

  const count = gameCount(chosen);
  return (
    <>
      <p className="mb-4 text-sm text-fg-muted">{t.setup.foundText}</p>
      <fieldset className="rounded-lg border border-border">
        <legend className="sr-only">{t.setup.foundLegend}</legend>
        {sources.map((source) => (
          <label key={source.id} className="flex cursor-pointer items-center gap-4 border-b border-border px-4 py-3 last:border-b-0 hover:bg-hover">
            <input
              type="checkbox"
              className="size-4"
              checked={!off.has(source.id)}
              onChange={(e) => {
                const next = new Set(off);
                if (e.target.checked) next.delete(source.id);
                else next.add(source.id);
                setOff(next);
              }}
            />
            <span className="shrink-0 text-fg-muted">
              <SourceIcon source={source} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-fg">{sourceName(source, t)}</span>
              <span className="block truncate text-xs text-fg-subtle">{sourceDetail(source, t)}</span>
            </span>
            {source.kind !== "import" && <span className="num shrink-0 text-sm text-fg-muted">{source.games.length}</span>}
          </label>
        ))}
      </fieldset>
      <Footer>
        <Button variant="ghost" disabled={busy} onClick={onNext}>
          {t.setup.skip}
        </Button>
        <Button variant="primary" disabled={busy || chosen.length === 0} onClick={() => void add()}>
          {count > 0 ? t.setup.addGames(count) : t.setup.take}
        </Button>
      </Footer>
    </>
  );
}

/** First start only: Classic or Liquid Glass, applied at once. "Überspringen" keeps Classic. */
function LookStep({ onNext }: { onNext: () => void }) {
  const t = useMessages();
  const design = useDesign();
  const setDesign = usePreferences((s) => s.setDesign);
  return (
    <>
      <h2 className="text-base font-semibold text-fg">{t.design.chooseTitle}</h2>
      <p className="mt-1 mb-4 text-sm text-fg-muted">{t.design.chooseText}</p>
      <LookPicker value={design} onChange={setDesign} />
      <p className="mt-3 text-xs text-fg-subtle">{t.design.lookHint}</p>
      <Footer>
        <Button
          variant="ghost"
          onClick={() => {
            setDesign("classic");
            onNext();
          }}
        >
          {t.setup.skip}
        </Button>
        <Button
          variant="primary"
          onClick={() => {
            setDesign(design);
            onNext();
          }}
        >
          {t.setup.next}
        </Button>
      </Footer>
    </>
  );
}

function StoresStep({ onNext }: { onNext: () => void }) {
  const t = useMessages();
  return (
    <>
      <p className="mb-4 text-sm text-fg-muted">{t.setup.storesText}</p>
      <StoreAccounts />
      <Footer>
        <Button variant="primary" onClick={onNext}>
          {t.setup.next}
        </Button>
      </Footer>
    </>
  );
}

function Tip({ to, icon, title, text }: { to: string; icon: ReactNode; title: string; text: string }) {
  return (
    <li>
      <Link to={to} className="flex h-full items-start gap-3 rounded-lg border border-border p-4 hover:bg-hover">
        <span className="shrink-0 text-fg-muted">{icon}</span>
        <span className="min-w-0">
          <span className="block text-sm font-medium text-fg">{title}</span>
          <span className="mt-1 block text-xs text-fg-muted">{text}</span>
        </span>
      </Link>
    </li>
  );
}

function DoneStep() {
  const t = useMessages();
  const library = useQuery("library", api.library.listLibrary);
  const count = library.status === "success" ? library.data.length : null;
  return (
    <>
      <div className="flex items-center gap-3">
        <span className="flex size-8 items-center justify-center rounded-full bg-accent text-on-accent">
          <Check aria-hidden />
        </span>
        <div>
          <h2 className="text-base font-semibold text-fg">{t.setup.doneTitle}</h2>
          <p className="num text-sm text-fg-muted">{count === null ? " " : t.setup.doneText(count)}</p>
        </div>
      </div>
      <h3 className="mt-8 mb-3 text-sm font-medium text-fg-muted">{t.setup.tipsTitle}</h3>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Tip to="/settings/emulators" icon={<Joystick aria-hidden />} title={t.setup.tipRoms} text={t.setup.tipRomsText} />
        <Tip to="/settings/backups" icon={<Cloud aria-hidden />} title={t.setup.tipSaves} text={t.setup.tipSavesText} />
        <Tip to="/tv" icon={<Tv aria-hidden />} title={t.setup.tipTv} text={t.setup.tipTvText} />
      </ul>
      <Footer>
        <ButtonLink to="/library" variant="primary">
          {t.setup.toLibrary}
        </ButtonLink>
      </Footer>
    </>
  );
}

function Footer({ children }: { children: ReactNode }) {
  return <div className="mt-6 flex justify-end gap-2">{children}</div>;
}

/** First start: find the games on this computer, connect stores, done. Settings → Allgemein opens it again. */
export function SetupPage() {
  const t = useMessages();
  const settings = useQuery("settings", api.settings.getSettings);
  // The look comes first while none was ever chosen; decided once, so the step stays while picking.
  const [withLook, setWithLook] = useState<boolean | null>(null);
  const [step, setStep] = useState<Step>("find");
  const finishSetup = usePreferences((s) => s.finishSetup);
  const navigate = useNavigate();

  if (withLook === null && settings.status !== "loading") {
    const look = settings.status === "success" && settings.data.appearance.design === null && usePreferences.getState().design === null;
    setWithLook(look);
    if (look) setStep("look");
  }

  // Once someone has seen it, Cove doesn't open it by itself again.
  useEffect(() => {
    finishSetup();
  }, [finishSetup]);

  return (
    <Page className="max-w-[880px]">
      <PageHeader
        title={t.setup.title}
        description={t.setup.description}
        actions={
          step !== "done" && (
            <Button
              variant="ghost"
              onClick={() => {
                void navigate("/");
              }}
            >
              {t.setup.later}
            </Button>
          )
        }
      />
      {withLook !== null && <Steps step={step} withLook={withLook} />}
      {withLook !== null && step === "look" && (
        <LookStep
          onNext={() => {
            setStep("find");
          }}
        />
      )}
      {withLook !== null && step === "find" && (
        <FindStep
          onNext={() => {
            setStep("stores");
          }}
        />
      )}
      {step === "stores" && (
        <StoresStep
          onNext={() => {
            setStep("done");
          }}
        />
      )}
      {step === "done" && <DoneStep />}
    </Page>
  );
}
