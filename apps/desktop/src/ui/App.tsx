import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { accountRows, addAccount, draftFor, draftOf, removeAccount, setupStepOf, updateAccount, type AccountDraft } from "../core/accounts.ts";
import { alarmsOf, digestsOf } from "../core/alarms.ts";
import type { AppInfo, ParseResult } from "../core/app-info.ts";
import { addBrand, removeBrand, type BrandDraft } from "../core/brands.ts";
import type { HandedFile, Port, PortError, PortErrorCode, PortResult } from "../core/port.ts";
import { dateOf, timeOf, type LocalDate } from "../core/time.ts";
import { loadStore, storeScreenOf, type Screen, type StoreScreenError } from "../core/screen.ts";
import { markScheduled, markShare } from "../core/panel-steps.ts";
import { putOff, sessionView, type Session } from "../core/session.ts";
import { homeView, lateBefore, nextWaiting, rowAt, todayView } from "../core/today.ts";
import { approvalView, dayOf, nextPending, standingOf, type ApprovalRow } from "../core/approval.ts";
import { backLarge, openLarge, type Large } from "../core/large-grid.ts";
import { LargeView, type PhotoHold } from "./large-view.tsx";
import { sharedSections, cardOf, noteTargets, sharingOnly } from "../core/approval-card.ts";
import { pageShapes } from "../core/crop.ts";
import type { ReviewedPackage } from "../core/packages.ts";
import { cardChanges, type Change } from "../core/card-changes.ts";
import { pulled, zoomed, zoomOf } from "../core/page-place.ts";
import type { Move } from "../core/pages.ts";
import type { Note } from "../core/decision.ts";
import { asWritten, decidable, readsAgain, skippedOf, standingDecision, undecided, writeDay, writeDecision, writeSkip, type DecidablePackage, type DecisionAction, type Progress, type WriteOutcome, type Written } from "../core/decision-write.ts";
import type { Content, EntryPlatform, ContentFile } from "../core/manifest.ts";
import { contentRowOf, contentsView, skipLeft, type ContentRow } from "../core/contents.ts";
import { FORMATS, contentKeyOf, fileKeyOf, formatsOf, isStale, lateCount, networkOf, plannedDate, todayGroups, type Account, type AccountId, type BrandId, type ContentId, type Share, type ShareId, type ShareRecord } from "../core/shares.ts";
import { openBrand, sidebarOrder, toggleCollapsed } from "../core/sidebar.ts";
import { resolveLanguage, type UiLanguage } from "../core/language.ts";
import type { Settings } from "../core/settings.ts";
import { dataFileName, importedStore, parseStoreText, serializeStore, withNoRepost, withoutRecord, withRecord, type Sidebar as SidebarState, type StoreFile } from "../core/store.ts";
import { hasSecrets, vaultChangeOf, type VaultDraft } from "../core/vault.ts";
import { backupAccountsOf, reminderOf, withBackupSaved, withReminderLater, withVaultChange } from "../core/backup.ts";
import { RestoreDialog, SaveDialog, type DialogResult } from "./backup.tsx";
import { AI_SETTINGS, RecoverySettings, SettingsPage } from "./settings-page.tsx";
import { AccountDetail, AccountForm, AccountsPage, type AccountSelection, type VaultView } from "./accounts-page.tsx";
import { CalendarPage } from "./calendar-page.tsx";
import { HistoryPage } from "./history-page.tsx";
import { ApprovalCard, PicturePanel, type CardNotes } from "./approval-card.tsx";
import { DecisionBar } from "./approval-decision.tsx";
import { ApprovalPage } from "./approval-page.tsx";
import { ContentPanel, ContentsPage, type ContentActions } from "./contents-page.tsx";
import { brandStatesOf, loadBrandPackages, readingOf, sharesOf, type BrandPackages } from "./brand-data.ts";
import { BoardPage } from "./board-page.tsx";
import { BrandNewPage } from "./brand-new.tsx";
import { BrandSettingsPage } from "./brand-settings.tsx";
import { instantOf, localNow, momentNow, useNow } from "./clock.ts";
import { focusBack, MessageText, Notice, SkeletonList, type Action, type ToastView } from "./components.tsx";
import { ConfirmDialog } from "./confirm-dialog.tsx";
import { loadDump, type Dump, type ImageProbe } from "./dev-dump.ts";
import { inTurn } from "./in-turn.ts";
import { HomePage } from "./home-page.tsx";
import { alarmPlan } from "./notify.ts";
import { usePageCorrections, type OpenPage } from "./page-corrections.ts";
import { usePageCrops } from "./page-crops.ts";
import { LostText, PageFields } from "./page-fields.tsx";
import { PageContent } from "./pages.tsx";
import { DropNote, useFileDrop } from "./post-drop.tsx";
import { PostBar, PostFields, PostTools } from "./post-panel.tsx";
import { postKey, usePosts } from "./posts.ts";
import { isRefreshKey } from "./refresh-keys.ts";
import { GuidePanel, HelpPage } from "./help-page.tsx";
import { HOME, rowPick, sameRoute, viewOf, type PanelState, type Route } from "./route.ts";
import { repeatFinder } from "../core/repeats.ts";
import type { ShownRepeat } from "./repeat-warning.tsx";
import { foreignAccounts } from "../core/text-checks.ts";
import { namedProfile } from "../core/browsers.ts";
import { useBrowserProfiles } from "./browser-profiles.ts";
import { useOpenedChange } from "./opened-change.ts";
import { SessionBar, SessionEnd } from "./session-panel.tsx";
import { SharePanel, type ShareActions } from "./share-panel.tsx";
import { Shell, useMenuYields, type PanelView } from "./shell.tsx";
import { Sidebar } from "./sidebar.tsx";
import { stickerOf } from "./stickers.ts";
import { storeSync, unsavedOnDisk, type StoreSync } from "./store-sync.ts";
import { setLanguage, text, type Message } from "./text.ts";
import { TodayPage } from "./today-page.tsx";

type Dev = { readonly info: ParseResult<AppInfo>; readonly dump: Dump };

// The shell reads only folders already saved in the store, so packages are reread after the write.
// How often the store file is read again for an AI app's additions.
const STORE_CHECK_MS = 3000;
const foldersOf = (s: StoreFile) => JSON.stringify(s.brands.map((b) => [b.id, b.folder]));

let readySent = false;

const probeImage: ImageProbe = (url) =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(`${img.naturalWidth} x ${img.naturalHeight}`);
    img.onerror = () => resolve(null);
    img.src = url;
  });

export function App({ port }: { port: Port }) {
  const [screen, setScreen] = useState<Screen<StoreFile, StoreScreenError>>({ kind: "loading" });
  // The ref holds the latest store so back-to-back updates do not overwrite each other.
  const [store, setStore] = useState<StoreFile | null>(null);
  const storeRef = useRef<StoreFile | null>(null);
  // Saves the store and takes in the brands and accounts an AI app adds to the file meanwhile.
  const sync = useRef<StoreSync | null>(null);
  // Shows a store with an AI app's additions; set once the functions it calls exist.
  const showOutside = useRef<(s: StoreFile) => void>(() => undefined);
  const [packages, setPackages] = useState<BrandPackages | null>(null);
  const [saveError, setSaveError] = useState<PortErrorCode | null>(null);
  const [vault, setVault] = useState<VaultView>({ kind: "loading" });
  const [vaultAttempt, setVaultAttempt] = useState(0);
  const [dev, setDev] = useState<Dev | null>(null);
  const [packaged, setPackaged] = useState(false);
  const [mcpPath, setMcpPath] = useState<string | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const autostartSynced = useRef(false);
  const [route, setRoute] = useState<Route>(HOME);
  const before = useRef<Route>(HOME);
  // The newest package read; a read it overtook resolves only once this one is applied.
  const latestRead = useRef<Promise<void>>(Promise.resolve());
  // The packages as last read, for work that goes on before the next render.
  const packagesNow = useRef<BrandPackages | null>(null);
  const reloadPackages = useMemo(() => {
    const read = inTurn(
      async () => (storeRef.current ? loadBrandPackages(port, storeRef.current) : null),
      (p) => {
        if (!p) return;
        packagesNow.current = p;
        setPackages(p);
      },
    );
    return (): Promise<void> => (latestRead.current = read());
  }, [port]);
  // Notes added on each package's card since its last decision, by brand and folder; kept only while Postbell runs.
  const [drafts, setDrafts] = useState<ReadonlyMap<string, readonly Note[]>>(new Map());
  const [addedNote, setAddedNote] = useState<Note | null>(null);
  const [ownSave, setOwnSave] = useState<Written | null>(null);
  const changeDrafts = (key: string, change: (notes: readonly Note[]) => readonly Note[]) =>
    setDrafts((m) => {
      const next = new Map(m);
      const notes = change(m.get(key) ?? []);
      if (notes.length > 0) next.set(key, notes);
      else next.delete(key);
      return next;
    });
  const [panel, setPanel] = useState<PanelState>({ kind: "closed" });
  // The user opened the menu again beside a panel in a narrow window; it stays open until that panel closes.
  const [menuKept, setMenuKept] = useState(false);
  const narrow = useMenuYields(store?.sidebar ?? null);
  const [toast, setToast] = useState<ToastView | null>(null);
  const toastId = useRef(0);
  const say = useCallback((message: Message, action?: Action) => setToast({ id: ++toastId.current, text: message, action }), []);
  const dismissToast = useCallback((id: number) => setToast((t) => (t?.id === id ? null : t)), []);
  const [removing, setRemoving] = useState<{ readonly brand: BrandId; readonly back: HTMLElement | null } | null>(null);
  const [removingAccount, setRemovingAccount] = useState<{ readonly id: AccountId; readonly back: HTMLElement | null } | null>(null);
  const [importing, setImporting] = useState<{ readonly store: StoreFile; readonly back: HTMLElement | null } | null>(null);
  const [backupDialog, setBackupDialog] = useState<{ readonly kind: "save"; readonly back: HTMLElement | null } | { readonly kind: "restore"; readonly path: string; readonly back: HTMLElement | null } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const now = useNow();
  // Set while rendering, before the tree below reads `text`; a new language rebuilds that tree through the `Shell` key.
  const language = resolveLanguage(store?.settings.language ?? "system", navigator.languages);
  setLanguage(language);

  useEffect(() => {
    let live = true;
    setScreen({ kind: "loading" });
    (async () => {
      const selfTest = await port.selfTest();
      const dump = async () => ({ info: await port.appInfo(), dump: await loadDump(port, localNow(), selfTest.addRecord && attempt === 0, probeImage) });
      const early = selfTest.active ? await dump() : null;
      const loaded = await port.store.load();
      if (!live) return;
      const r = loadStore(loaded);
      sync.current = storeSync(port.store, { ...(loaded.ok ? loaded.value : { text: null, rev: null }), store: r.store }, () => storeRef.current, (s) => showOutside.current(s));
      setDev(early);
      setScreen(r.screen);
      setStore(r.store);
      storeRef.current = r.store;
      // A first launch or an older file brought up to date is written at once, so an AI app can add a brand meanwhile.
      if (loaded.ok && r.store && unsavedOnDisk(loaded.value.text)) void sync.current.save().then((s) => live && setSaveError(!s || s.ok ? null : s.error.code));
      if (attempt === 0 && r.store?.settings.startScreen === "last") setRoute(r.store.lastPage);
      // Windows startup follows the saved setting once per start, so a moved exe or a value removed elsewhere is written again;
      // a Store package's startup task turned off in Windows wins over the setting instead.
      if (r.store && !autostartSynced.current) {
        autostartSynced.current = true;
        void port.autostart.set(r.store.settings.launchAtLogin).then((a) => {
          if (!a.ok && a.error.code === "autostart-blocked") update((s) => ({ ...s, settings: { ...s.settings, launchAtLogin: false } }));
        });
      }
      if (r.store) {
        await reloadPackages();
      }
      if (!early && import.meta.env.DEV) {
        const late = await dump();
        if (live) setDev(late);
      }
    })();
    return () => {
      live = false;
    };
  }, [port, attempt, reloadPackages]);

  // The shell shows the window only after the first real frame, which avoids a white flash.
  // `ready` errors are not shown here: the window may still be hidden, so the shell logs them; the tray icon still opens the window.
  useEffect(() => {
    if (screen.kind === "loading" || readySent) return;
    readySent = true;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const rendered = document.getElementById("root")?.innerText ?? "";
        void port.ready(rendered);
      }),
    );
  }, [screen, port]);

  // One decision file write at a time: a second one would find the file changed under it. The bar and the skip buttons
  // wait while it runs.
  const [writing, setWriting] = useState(false);
  // The write under way, for an Undo pressed while it runs: the bar and the page wait on `writing`, a toast cannot.
  const lastWrite = useRef<Promise<unknown>>(Promise.resolve());
  // Resolves once the packages are read again, so the bar never shows the decision before the card does.
  const writeFile = useCallback(
    async (pkg: DecidablePackage, write: (folder: string) => Promise<WriteOutcome>): Promise<WriteOutcome> => {
      const folder = storeRef.current?.brands.find((b) => b.id === pkg.brand)?.folder;
      if (folder === undefined) return { ok: false, code: "folder-not-registered" };
      setWriting(true);
      const run = write(folder);
      lastWrite.current = run;
      try {
        const r = await run;
        if (r.ok || readsAgain(r.code)) await reloadPackages();
        return r;
      } finally {
        setWriting(false);
      }
    },
    [reloadPackages],
  );
  const decide = (pkg: DecidablePackage, action: DecisionAction, progress: Progress) =>
    writeFile(pkg, async (folder) => {
      const saved = action.kind === "decide" ? await withCorrections(pkg, folder) : pkg;
      if ("ok" in saved) return saved;
      const r = await writeDecision({ hash: port.packages.hash, write: port.decisions.write }, folder, saved, action, momentNow(), progress);
      // The written notes leave the drafts as the decision that carries them shows.
      if (r.ok && action.kind === "decide") changeDrafts(packageKey(pkg), (notes) => notes.filter((n) => !action.notes.includes(n)));
      return r;
    }).then((r) => {
      // The next item still waiting opens, so a week is decided without going back to the list each time.
      const next = r.ok && action.kind === "decide" && approval && panel.kind === "approval" && panel.dir === pkg.dir ? nextPending(approval, pkg.dir) : null;
      if (next !== null && action.kind === "decide") {
        say(text.approval.decision.decided(action.state, localNow(), dateOf(localNow())));
        requestAnimationFrame(() => {
          flushSync(() => showLarge(null));
          document.querySelector<HTMLElement>(`[data-move-dir="${CSS.escape(next)}"] .share-row-main`)?.focus();
          showPanel({ kind: "approval", brand: pkg.brand, dir: next });
        });
      }
      return r;
    });
  const skip = (pkg: DecidablePackage, platform: EntryPlatform, skipIt: boolean) =>
    writeFile(pkg, (folder) => writeSkip({ write: port.decisions.write }, folder, pkg, platform, skipIt));
  const settled = async () => {
    await lastWrite.current.catch(() => undefined);
    await latestRead.current;
  };
  const moveTo = async (brand: BrandId, dir: string, day: LocalDate, undo: LocalDate | null) => {
    await settled();
    const found = packagesNow.current?.packages.packages.find((p) => p.brand === brand && p.dir === dir);
    const pkg = found && decidable(found);
    if (!pkg) return say(text.approval.move.failed("package-changed"));
    const r = await writeFile(pkg, (folder) => writeDay({ write: port.decisions.write }, folder, pkg, day));
    if (!r.ok) return say(text.approval.move.failed(r.code));
    say(text.approval.move.moved(day), undo === null ? undefined : { label: text.approval.move.undo, onClick: () => void moveTo(brand, dir, undo, null) });
  };
  const moveRow = (row: ApprovalRow, day: LocalDate) => moveTo(row.pkg.brand, row.pkg.dir, day, row.day);
  const moveShare = (share: Share, day: LocalDate) => {
    const dir = packagesNow.current?.packages.dirs.get(contentKeyOf(share.brand, share.content.id as ContentId));
    if (dir === undefined) return say(text.approval.move.failed("package-changed"));
    void moveTo(share.brand, dir, day, plannedDate(share));
  };

  showOutside.current = (next) => {
    const prev = storeRef.current;
    storeRef.current = next;
    setStore(next);
    setScreen(storeScreenOf(next));
    if (!prev || foldersOf(next) !== foldersOf(prev)) void reloadPackages();
  };

  // An AI app may add a brand while the window is open: the file is read again when its stamp changes, checked now and
  // then while the window shows, and always when it is focused. A save the reread brings on shows its error like any other.
  useEffect(() => {
    const check = (force: boolean) => {
      if (!force && document.visibilityState === "hidden") return;
      void sync.current?.check(force).then((r) => r && setSaveError(r.ok ? null : r.error.code));
    };
    const timer = window.setInterval(() => check(false), STORE_CHECK_MS);
    const onFocus = () => check(true);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  useEffect(() => {
    const onFocus = () => void reloadPackages();
    const onKey = (e: KeyboardEvent) => {
      if (!isRefreshKey(e)) return;
      e.preventDefault();
      void reloadPackages();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("keydown", onKey);
    };
  }, [reloadPackages]);

  // `prev` is null only for an import over an unreadable store.
  const write = useCallback(
    (next: StoreFile, prev: StoreFile | null): Promise<void> => {
      storeRef.current = next;
      setStore(next);
      setScreen(storeScreenOf(next));
      return (sync.current?.save() ?? Promise.resolve(null)).then((r) => {
        setSaveError(!r || r.ok ? null : r.error.code);
        // A failed save still rereads, so a new brand's page shows why its folder cannot be read instead of loading forever.
        if (!prev || foldersOf(next) !== foldersOf(prev)) void reloadPackages();
      });
    },
    [reloadPackages],
  );

  // With no readable store nothing is written, so an unreadable file stays as it was.
  const update = useCallback(
    (change: (s: StoreFile) => StoreFile): Promise<void> => {
      const prev = storeRef.current;
      if (!prev) return Promise.resolve();
      const next = change(prev);
      return next !== prev ? write(next, prev) : Promise.resolve();
    },
    [write],
  );

  // The weekly session shows the panel alone in a small window; going to any page ends it.
  const [session, setSession] = useState<Session | null>(null);
  const inSession = useRef(true);
  const endSession = useCallback(() => {
    if (!inSession.current) return;
    inSession.current = false;
    setSession(null);
    void port.window.session(false);
  }, [port]);
  // A page loaded again while the window was small starts without a session, so the window goes back too.
  useEffect(endSession, [endSession]);
  const startSession = (s: Session) => {
    inSession.current = true;
    setPanel({ kind: "closed" });
    setSession(s);
    void port.window.session(true);
  };

  const go = useCallback(
    (r: Route) => {
      endSession();
      setRoute((now) => {
        if (r.kind === "brand-new" && now.kind !== "brand-new") before.current = now;
        return r;
      });
      setPanel({ kind: "closed" });
      // The brand form is never a last page: going back from it lands on the page it was opened from. The board and Help are none either (route.ts).
      if (r.kind === "brand-new" || r.kind === "board" || r.kind === "help") return;
      update((s) => {
        const opened = r.kind === "brand" || r.kind === "brand-settings" ? openBrand(s, r.brand) : s;
        return sameRoute(opened.lastPage, r) ? opened : { ...opened, lastPage: r };
      });
    },
    [update],
  );

  const lastRoute = useRef(route);
  useEffect(() => {
    if (lastRoute.current === route) return;
    lastRoute.current = route;
    const a = document.activeElement;
    if (!a || a === document.body) document.querySelector<HTMLElement>("main.page")?.focus();
  }, [route]);

  const shares = useMemo(() => (store && packages ? sharesOf(store, packages.packages, now) : []), [store, packages, now]);
  const late = useCallback((b: BrandId) => lateCount(shares, b), [shares]);
  // Items still waiting for a decision, from this week on, as Approval lists them.
  const pending = useCallback(
    (b: BrandId) => (packages ? approvalView(packages.packages.packages, b, dateOf(now)).weeks.reduce((n, w) => n + w.rows.filter((r) => standingOf(r.pkg.review) === "pending").length, 0) : 0),
    [packages, now],
  );
  const contents = useMemo(() => (route.kind === "brand" && route.page === "contents" ? contentsView(shares, route.brand, dateOf(now), text.locale) : null), [route, shares, now, language]);
  const approval = useMemo(
    () => (route.kind === "brand" && route.page === "approval" && packages ? approvalView(packages.packages.packages, route.brand, dateOf(now)) : null),
    [route, packages, now],
  );

  const approvalRow = useMemo(
    () => (panel.kind === "approval" && approval ? (approval.weeks.flatMap((w) => w.rows).find((r) => r.pkg.brand === panel.brand && r.pkg.dir === panel.dir) ?? null) : null),
    [panel, approval],
  );
  // The shared posts these texts repeat, each once: two formats of a network may repeat the same post.
  const repeatsOf = useMemo(() => {
    const finders = new Map((store?.brands ?? []).map((b) => [b.id, repeatFinder(shares, b.snippets?.map((x) => x.text))]));
    return (brand: BrandId, content: Content, platforms: readonly EntryPlatform[]): readonly ShownRepeat[] => {
      const found = new Map<ShareId, ShownRepeat>();
      for (const e of content.entries) {
        const platform = FORMATS.find((p) => p === e.platform);
        if (!platform || !platforms.includes(platform)) continue;
        const r = finders.get(brand)?.({ brand, content: content.id, platform, text: e.text });
        if (r) found.set(r.share.id, { ...r, noRepost: store?.records.find((x) => x.share === r.share.id)?.noRepost === true });
      }
      return [...found.values()];
    };
  }, [store, shares]);
  const foreignIn = (brand: BrandId, content: Content, platforms: readonly EntryPlatform[]) => (store ? foreignAccounts(content, platforms, brand, store.brands, store.accounts) : []);
  const openedChange = useOpenedChange(approvalRow?.pkg ?? null, undecided(approvalRow?.pkg ?? null), ownSave);
  const shownPicture = panel.kind === "approval" && panel.large?.alone ? panel.large.at : null;
  // The post's form shows the corrected pages too.
  const pagesPkg = approvalRow?.pkg ?? (panel.kind === "post" ? packages?.packages.packages.find((p) => p.brand === panel.brand && p.dir === panel.dir) : undefined) ?? null;
  const corrections = usePageCorrections({
    port,
    pkg: pagesPkg,
    folder: store?.brands.find((b) => b.id === pagesPkg?.brand)?.folder ?? null,
    shown: approvalRow?.pkg.content.files.find((f) => f.id === shownPicture)?.path ?? null,
    onLost: (pages) => say(text.approval.page.lost(pages)),
  });
  // Writes the corrected pages of a post and reads it again: the decision is about the pages as they are now.
  const withCorrections = async (pkg: DecidablePackage, folder: string): Promise<DecidablePackage | Extract<WriteOutcome, { ok: false }>> => {
    const saved = await corrections.save(pkg, folder);
    if (!saved.ok) return saved;
    if (saved.manifest === pkg.manifest) return pkg;
    setOwnSave(saved);
    await reloadPackages();
    const now = packagesNow.current?.packages.packages.find((p) => p.brand === pkg.brand && p.dir === pkg.dir);
    return asWritten(now, saved) ?? { ok: false, code: "package-changed" };
  };
  // The rows whose card warns of a repeat, by package folder: like the card, only before a decision.
  const repeated = useMemo(
    () =>
      new Set(
        (approval?.weeks.flatMap((w) => w.rows) ?? []).flatMap(({ pkg }) => {
          const open = decidable(pkg);
          if (!open || standingDecision(open)) return [];
          const skipped = skippedOf(open);
          return repeatsOf(pkg.brand, pkg.content, pkg.content.entries.map((e) => e.platform).filter((p) => !skipped.includes(p))).length > 0 ? [pkg.dir] : [];
        }),
      ),
    [approval, repeatsOf],
  );
  // The package whose Instagram pages can be cropped: the card in the panel, or the Instagram post the panel shares.
  const instagramShare = panel.kind === "share" ? shares.find((s) => s.id === panel.share && s.platform === "instagram-post") : undefined;
  const cropOwner = approvalRow ? { brand: approvalRow.pkg.brand, content: approvalRow.pkg.content } : instagramShare;
  const cropFolder = cropOwner && store?.brands.find((b) => b.id === cropOwner.brand)?.folder;
  const cropDir = cropOwner && packages?.packages.dirs.get(contentKeyOf(cropOwner.brand, cropOwner.content.id as ContentId));
  const cropStamp = (path: string) => (cropOwner && packages?.packages.stamps.get(fileKeyOf(cropOwner.brand, cropOwner.content.id as ContentId, path))) || null;
  const pageCrops = usePageCrops(port, cropOwner && cropFolder !== undefined && cropDir !== undefined ? { folder: cropFolder, dir: cropDir, content: cropOwner.content, stampOf: cropStamp } : null, packages);

  const showPanel = useCallback((next: PanelState) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPanel(next);
  }, []);
  const openPanel = useCallback((share: ShareId) => showPanel({ kind: "share", share }), [showPanel]);
  // The rows of Home or a brand's Today, for moving to the next post and for the Late group's skip.
  const dayGroups = useMemo(() => {
    if (route.kind === "home" && store && packages) return homeView(shares, brandStatesOf(store, packages), dateOf(now)).groups;
    if (route.kind === "brand" && route.page === "today") return todayView(shares, route.brand, dateOf(now)).groups;
    return null;
  }, [route, store, packages, shares, now]);
  const panelShare = panel.kind === "share" ? panel.share : null;
  // Opens a row's post from the keyboard or after a mark: focus goes to the row, as if it was clicked.
  const showRow = useCallback(
    (share: ShareId) => {
      document.querySelector<HTMLElement>(`[data-share="${CSS.escape(share)}"]`)?.focus();
      showPanel({ kind: "share", share });
    },
    [showPanel],
  );
  // Skips the late posts of earlier days in one go, with one Undo.
  const skipEarlier = () => {
    if (!dayGroups) return;
    const at = localNow();
    const marks = lateBefore(dayGroups, dateOf(at)).flatMap((s) => {
      const r = markShare(s, "skipped", at);
      return r.ok ? [r.record] : [];
    });
    if (marks.length === 0) return;
    update((st) => marks.reduce(withRecord, st));
    say(text.toast.skippedMany(marks.length), {
      label: text.toast.undo,
      onClick: () => {
        update((st) => marks.reduce((acc, x) => withoutRecord(acc, x.share), st));
        setToast(null);
      },
    });
  };
  // Alt+Down and Alt+Up open the next and the previous row's post.
  useEffect(() => {
    if (!dayGroups) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      if (document.querySelector("dialog[open]") !== null) return;
      if (e.target instanceof HTMLElement && e.target.matches("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      const next = rowAt(dayGroups, panelShare, e.key === "ArrowDown" ? 1 : -1);
      if (next !== null) showRow(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dayGroups, panelShare, showRow]);
  const openAccountNew = useCallback((draft: AccountDraft, row: { readonly languageShown: boolean } | null) => showPanel({ kind: "account-new", draft, row }), [showPanel]);

  const closePanel = useCallback(() => {
    setPanel({ kind: "closed" });
    // Once it has closed: a page hidden behind the large view takes no focus.
    requestAnimationFrame(() => focusBack(opener.current));
  }, []);

  const pickRow = useCallback(
    (next: PanelState) => {
      const result = rowPick(panel, next);
      if (result.kind === "closed") closePanel();
      else showPanel(result);
    },
    [panel, closePanel, showPanel],
  );
  const pickShare = useCallback((share: ShareId) => pickRow({ kind: "share", share }), [pickRow]);
  // The first page of a post alone, with its fields.
  const showPages = (p: ReviewedPackage) => {
    const first = p.content.files[0];
    if (!first) return;
    if (route.kind !== "brand" || route.brand !== p.brand || route.page !== "approval") go({ kind: "brand", brand: p.brand, page: "approval" });
    showPanel({ kind: "approval", brand: p.brand, dir: p.dir, large: { at: first.id, alone: true } });
  };
  const posts = usePosts({
    port,
    storeNow: () => storeRef.current,
    packagesNow: () => packagesNow.current?.packages.packages ?? [],
    settled,
    reload: reloadPackages,
    writeFile,
    withCorrections,
    draftsOf: corrections.draftsOf,
    setDrafts: corrections.setDrafts,
    forget: corrections.forget,
    showPages,
    say,
    panel,
    showPanel,
    closePanel,
    goApproval: (brand) => go({ kind: "brand", brand, page: "approval" }),
  });
  // Files dropped on a brand's page become a new post, or join the one the form shows.
  // Files dragged out of the window and let go over it are no new post.
  const [draggingOut, setDraggingOut] = useState(false);
  const dropBrand = session === null && !draggingOut && route.kind === "brand" && route.page !== "accounts" && packages && ["read", "empty"].includes(readingOf(packages, route.brand)?.folder.kind ?? "") ? route.brand : null;
  const postOfPages = panel.kind === "post" && posts.forms.get(postKey(panel.brand, panel.dir))?.edit?.drawn === true;
  const fileDrag = useFileDrop(dropBrand !== null && !postOfPages, dateOf(now), (files, day) => {
    if (panel.kind === "post") posts.addFiles(postKey(panel.brand, panel.dir), files);
    else if (dropBrand) posts.openNew(dropBrand, day, files);
  });
  const packageOf = (brand: BrandId, content: Content) => packages?.packages.packages.find((p) => p.brand === brand && p.content.id === content.id);

  useEffect(() => {
    if (panel.kind === "share" && store && packages && !shares.some((s) => s.id === panel.share)) closePanel();
    if (panel.kind === "account" && store && !store.accounts.some((a) => a.id === panel.account)) closePanel();
    if (panel.kind === "content" && packages && !(contents && contentRowOf(contents, panel.content))) closePanel();
    if (panel.kind === "approval" && packages && !approvalRow) closePanel();
  }, [panel, store, packages, shares, contents, approvalRow, closePanel]);

  const accountIds = store?.accounts.map((a) => a.id).join(" ") ?? null;
  useEffect(() => {
    if (accountIds === null) return;
    let live = true;
    void port.vault.status(accountIds === "" ? [] : (accountIds.split(" ") as AccountId[])).then((r) => {
      if (live) setVault(r.ok ? { kind: "ready", status: new Map(r.value.map((v) => [v.account, v])) } : { kind: "error", code: r.error.code });
    });
    return () => {
      live = false;
    };
  }, [port, accountIds, vaultAttempt]);
  const reloadVault = useCallback(() => setVaultAttempt((n) => n + 1), []);
  // A failed vault call may mean the vault itself is gone; the status says so on the page.
  const vaultFailed = useCallback(
    (e: PortError) => {
      if (e.code === "vault-unavailable") reloadVault();
    },
    [reloadVault],
  );

  // Not sent before packages load: an empty list moves the shell's last-check time and an alarm due meanwhile is lost.
  const sentPlan = useRef("");
  useEffect(() => {
    if (!store || !packages) return;
    const names = new Map(store.brands.map((b) => [b.id, b.name]));
    const order = sidebarOrder(store).map((b) => b.id);
    const plan = alarmPlan(alarmsOf(shares, order, store.settings), digestsOf(shares, order, store.settings), shares, (b) => names.get(b) ?? b, instantOf);
    const key = JSON.stringify(plan);
    if (key === sentPlan.current) return;
    sentPlan.current = key;
    void port.alarms.set(plan).then((r) => {
      if (!r.ok && sentPlan.current === key) sentPlan.current = "";
    });
  }, [store, packages, shares, port]);

  // Until the store is read the window closes to the tray, the default.
  const closeToTray = store?.settings.closeToTray ?? true;
  // The tray menu's first line: how many posts are late and the next one today, as on Home.
  const groups = todayGroups(shares, dateOf(now));
  const next = groups.upcoming[0];
  const trayStatus = text.tray.status(groups.late.length, next?.plannedAt.kind === "at" ? { time: text.time(timeOf(next.plannedAt.at)), format: text.formats[next.platform] } : null);
  useEffect(() => {
    void port.tray.set({ ...text.tray.labels, status: trayStatus, tooltip: `${text.tray.labels.tooltip} · ${trayStatus}` }, closeToTray);
  }, [port, closeToTray, language, trayStatus]);
  const changeSettings = useCallback((patch: Partial<Settings>) => update((s) => ({ ...s, settings: { ...s.settings, ...patch } })), [update]);
  // The switch flips at once; a failed write turns it back unless it was flipped again meanwhile.
  const exportData = async (): Promise<Message | null> => {
    const s = storeRef.current;
    if (!s) return null;
    const r = await port.data.save(dataFileName(dateOf(localNow())), serializeStore(s));
    if (!r.ok) return text.settings.exportFailed(r.error.code);
    if (r.value !== null) say(text.settings.exported(r.value));
    return null;
  };
  // The shell quits after deleting, so only a failure comes back.
  const removeAll = async (): Promise<Message | null> => {
    const r = await port.data.removeAll();
    return r.ok ? null : text.settings.removeAllFailed(r.error.code);
  };
  // Nothing changes until the file reads as a store and the user confirms.
  const importData = async (): Promise<Message | null> => {
    const back = activeBack();
    const r = await port.data.open();
    if (!r.ok) return text.settings.importFailed(r.error.code);
    if (r.value === null) return null;
    const file = parseStoreText(r.value);
    if (file.kind === "newer-version") return text.settings.importNewer;
    if (file.kind !== "ready") return text.settings.importNotData;
    setImporting({ store: file.store, back });
    return null;
  };
  const confirmImport = async () => {
    const file = importing?.store;
    setImporting(null);
    focusBack(importing?.back);
    if (!file) return;
    const kept = await port.data.keep();
    if (!kept.ok) return say(text.settings.importFailed(kept.error.code));
    write(importedStore(storeRef.current, file), storeRef.current);
    say(text.settings.imported);
  };
  const cancelImport = () => {
    setImporting(null);
    focusBack(importing?.back);
  };
  const changeLaunch = useCallback(
    async (on: boolean) => {
      changeSettings({ launchAtLogin: on });
      const r = await port.autostart.set(on);
      if (!r.ok) update((s) => (s.settings.launchAtLogin === on ? { ...s, settings: { ...s.settings, launchAtLogin: !on } } : s));
      return r;
    },
    [port, changeSettings, update],
  );

  // Reminders come only while Postbell runs: the brand's first posting time offers to open it with Windows. Set in a
  // handler, not on load, so it is offered when a time is first set and never again while one stays.
  const anyTime = (s: StoreFile) => s.accounts.some((a) => Object.values(a.times).some((t) => t !== undefined));
  const updateBrand = (change: (s: StoreFile) => StoreFile) => {
    const before = storeRef.current;
    update(change);
    if (!before || before.settings.launchAtLogin || anyTime(before) || !anyTime(change(before))) return;
    say(text.toast.launchOffer, {
      label: text.toast.launchOfferAction,
      onClick: () =>
        void changeLaunch(true).then((r) =>
          say(r.ok ? text.toast.launchOn : r.error.code === "autostart-blocked" ? text.settings.launchAtLoginBlocked : text.settings.launchAtLoginFailed(r.error.code)),
        ),
    });
  };

  // A Store package offers «Tüm verileri sil», since uninstalling it keeps the passwords.
  useEffect(() => {
    let live = true;
    void port.appInfo().then((r) => {
      if (!live || !r.ok) return;
      setPackaged(r.value.packaged);
      setMcpPath(r.value.mcpPath);
    });
    return () => {
      live = false;
    };
  }, [port]);

  useEffect(
    () =>
      port.alarms.onOpen((target) => {
        if (target && storeRef.current?.brands.some((b) => b.id === target.brand)) {
          go({ kind: "brand", brand: target.brand, page: "today" });
          openPanel(target.share);
        } else go(HOME);
      }),
    [port, go, openPanel],
  );

  const shownCard = useMemo(() => approvalRow && cardOf(approvalRow.pkg.content, pageCrops.crops, corrections.set), [approvalRow, pageCrops.crops, corrections.set]);
  // What changed since the card opened, and the change its pictures are marked with: the one since a decision holds it.
  const review = approvalRow?.pkg.review;
  const changesOf = (change: Change | null) => (approvalRow && shownCard && change ? cardChanges(approvalRow.pkg.content, shownCard, change) : null);
  const openedNow = useMemo(() => changesOf(openedChange), [approvalRow, shownCard, openedChange]);
  const pictureChanges = useMemo(() => (review?.kind === "changed" ? changesOf(review) : openedNow), [approvalRow, shownCard, review, openedNow]);
  // The post's images shown large; none once the image looked at has left the post.
  const large = panel.kind === "approval" && panel.large && shownCard?.pictures.some((p) => p.file.id === panel.large?.at) ? panel.large : null;
  const picture = large?.alone ? shownCard?.pictures.find((p) => p.file.id === large.at) : undefined;
  const showLarge = useCallback((next: Large | null) => setPanel((p) => (p.kind === "approval" ? { ...p, large: next } : p)), []);
  const leaveLarge = useCallback(() => {
    if (!large || !shownCard) return;
    const next = backLarge(large, shownCard.pictures.length);
    showLarge(next);
    requestAnimationFrame(() => {
      const inCard = document.querySelector<HTMLElement>(`[data-picture="${CSS.escape(large.at)}"]`);
      if (next) inCard?.scrollIntoView({ block: "nearest" });
      else focusBack(inCard);
    });
  }, [large, shownCard, showLarge]);

  useEffect(() => {
    if (panel.kind === "closed") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (large) leaveLarge();
      else closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel.kind, closePanel, large, leaveLarge]);

  const createBrand = useCallback(
    (draft: BrandDraft, group?: string) => {
      const s = storeRef.current;
      const r = s && addBrand(s, draft, group);
      if (!r?.ok) return;
      update(() => r.store);
      go({ kind: "brand", brand: r.id, page: "today" });
    },
    [update, go],
  );

  const askRemove = useCallback((brand: BrandId, back: HTMLElement | null) => setRemoving({ brand, back }), []);
  const confirmRemove = () => {
    if (!removing) return;
    const id = removing.brand;
    setRemoving(null);
    const ofBrand = (r: Route) => (r.kind === "brand" || r.kind === "brand-settings") && r.brand === id;
    if (ofBrand(before.current)) before.current = HOME;
    if (ofBrand(route)) go(HOME);
    else if (panel.kind === "share" && panel.share.startsWith(`${id}/`)) setPanel({ kind: "closed" });
    removeSecrets(storeRef.current?.accounts.filter((a) => a.brand === id) ?? []);
    // A brand added again from the same folder gets the same id, so its old board must not come back. It goes once the
    // store without the brand is saved: an AI app writing the board meanwhile checks the store again (`edit_board`).
    void update((s) => removeBrand(s, id))
      .then(() => port.boards.remove(id))
      .then((r) => {
        if (!r.ok) say(text.board.removeFailed(r.error.code));
      });
    document.querySelector<HTMLElement>("main.page")?.focus();
  };
  const cancelRemove = () => {
    setRemoving(null);
    focusBack(removing?.back);
  };

  const focusAccount = (id: AccountId) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-account="${id}"]`)?.focus());
  const vaultWriteError = (e: PortError) => (e.code === "vault-too-large" ? text.accounts.vaultTooLarge : text.accounts.vaultWriteFailed(e.code));
  // The vault is written first, so an account is never saved without the password typed for it.
  const createAccount = async (brand: BrandId, d: AccountDraft, secrets: VaultDraft): Promise<Message | null> => {
    const s = storeRef.current;
    const r = s && addAccount(s, brand, d);
    if (!r?.ok) return null;
    // Always a full replace, so a new account never shows what an earlier one with the same id left in the vault.
    const change = vaultChangeOf(secrets, true);
    if (change) {
      const w = await port.vault.write(r.id, change);
      // Without typed secrets, an unavailable vault holds nothing this account could show, so it is still added.
      if (!w.ok && (hasSecrets(change) || w.error.code !== "vault-unavailable")) {
        vaultFailed(w.error);
        return vaultWriteError(w.error);
      }
      if (!w.ok) vaultFailed(w.error);
    }
    // The store may have changed while the vault was written; an entry whose account did not land is deleted.
    let landed = false;
    update((cur) => {
      const again = addAccount(cur, brand, d);
      landed = again.ok && again.id === r.id;
      if (!landed || !again.ok) return cur;
      return change && hasSecrets(change) ? { ...again.store, backup: withVaultChange(again.store.backup, "new-account") } : again.store;
    });
    if (!landed) {
      void port.vault.remove(r.id).then(reloadVault);
      return null;
    }
    reloadVault();
    setPanel({ kind: "closed" });
    focusAccount(r.id);
    const added = r.store.accounts.find((a) => a.id === r.id);
    if (added) say(text.accounts.added(added.handle));
    return null;
  };
  const saveAccount = async (id: AccountId, d: AccountDraft, secrets: VaultDraft): Promise<Message | null> => {
    const s = storeRef.current;
    const r = s && updateAccount(s, id, d);
    if (!r?.ok) return null;
    const change = vaultChangeOf(secrets, false);
    if (change) {
      const w = await port.vault.write(id, change);
      if (!w.ok) {
        vaultFailed(w.error);
        return vaultWriteError(w.error);
      }
    }
    // An account removed while the vault was written takes its entry with it.
    let kept = false;
    update((cur) => {
      const again = updateAccount(cur, id, d);
      kept = cur.accounts.some((a) => a.id === id);
      if (!again.ok) return cur;
      return change && kept ? { ...again.store, backup: withVaultChange(again.store.backup, "changed-password") } : again.store;
    });
    if (change && !kept) void port.vault.remove(id);
    if (change) reloadVault();
    if (!kept) return null;
    showDetail(id);
    return null;
  };
  const removeSecrets = (accounts: readonly Account[]) => {
    if (accounts.length === 0) return;
    void Promise.all(accounts.map((a) => port.vault.remove(a.id))).then((results) => {
      const failed = results.find((r) => !r.ok);
      if (failed && !failed.ok) say(text.accounts.vaultRemoveFailed(failed.error.code));
      reloadVault();
    });
  };
  const revealPassword = async (id: AccountId): Promise<string | null> => {
    const r = await port.vault.password(id);
    if (r.ok) return r.value;
    vaultFailed(r.error);
    say(text.accounts.revealFailed(r.error.code));
    return null;
  };
  const copyPassword = (id: AccountId) => {
    void port.vault.copy(id).then((r) => {
      if (r.ok) say(text.accounts.copied);
      else {
        vaultFailed(r.error);
        say(text.accounts.copyFailed(r.error.code));
      }
    });
  };
  const editAccount = (id: AccountId) => {
    const a = storeRef.current?.accounts.find((x) => x.id === id);
    if (!a) return;
    go({ kind: "brand", brand: a.brand, page: "accounts" });
    setPanel({ kind: "account", account: id, editing: true });
  };
  // A page that did not open; a browser profile that is gone is picked again in the account's form.
  const openFailed = (code: PortErrorCode, id: AccountId | undefined, otherwise: Message) => {
    if (code !== "profile-missing" || id === undefined) return say(otherwise);
    say(text.toast.profileMissing, { label: text.accounts.editDetails, onClick: () => editAccount(id) });
  };
  // The network's first format's page; it asks the user to sign in when needed.
  const openNetworkOf = (a: Account) => {
    const first = formatsOf(a.network)[0];
    if (first === undefined) return null;
    return () =>
      void port.links.openSharePage(first, "", { opensIn: a.opensIn }).then((r) => {
        if (!r.ok) openFailed(r.error.code, a.id, text.accounts.openFailed(r.error.code));
      });
  };
  // Back from the form to the account's details; focus goes to «Bilgileri düzenle».
  const showDetail = (id: AccountId) => {
    setPanel({ kind: "account", account: id });
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".account-detail-end button")?.focus());
  };
  const activeBack = () => (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const openSaveBackup = () => setBackupDialog({ kind: "save", back: activeBack() });
  const openRestoreBackup = () => {
    const back = activeBack();
    void port.backup.pick().then((r) => {
      if (!r.ok) say(text.backup.pickFailed(r.error.code));
      else if (r.value !== null) setBackupDialog({ kind: "restore", path: r.value, back });
    });
  };
  // A cancelled second pick keeps the file already shown.
  const repickBackup = async () => {
    const r = await port.backup.pick();
    if (!r.ok) return say(text.backup.pickFailed(r.error.code));
    const path = r.value;
    if (path !== null) setBackupDialog((d) => (d?.kind === "restore" ? { ...d, path } : d));
  };
  const closeBackup = () => {
    focusBack(backupDialog?.back);
    setBackupDialog(null);
  };
  // A cancelled save dialog keeps the passphrase dialog open.
  const saveBackup = async (passphrase: string): Promise<DialogResult | "stay"> => {
    const s = storeRef.current;
    if (!s) return "stay";
    const r = await port.backup.save(backupAccountsOf(s), passphrase, dateOf(localNow()));
    if (!r.ok) {
      if (r.error.code === "backup-passphrase-short") return { field: "passphrase", message: text.backup.passphraseHint };
      return { field: "form", message: r.error.code === "backup-empty" ? text.backup.empty : text.backup.saveFailed(r.error.code) };
    }
    if (r.value === null) return "stay";
    update((cur) => ({ ...cur, backup: withBackupSaved(localNow()) }));
    say(text.backup.saved(r.value.count));
    return null;
  };
  const restoreBackup = async (passphrase: string): Promise<DialogResult> => {
    const r = await port.backup.restore(passphrase, (storeRef.current?.accounts ?? []).map((a) => a.id));
    if (!r.ok) {
      if (r.error.code === "backup-unreadable") return { field: "passphrase", message: text.backup.unreadable };
      if (r.error.code === "backup-partial") {
        reloadVault();
        return { field: "form", message: text.backup.restorePartial };
      }
      vaultFailed(r.error);
      return { field: "form", message: text.backup.restoreFailed(r.error.code) };
    }
    reloadVault();
    say(text.backup.restored(r.value.changed + r.value.added, r.value.skipped));
    return null;
  };
  const backupReminder = store && reminderOf(store.backup);
  const askRemoveAccount = (id: AccountId) => setRemovingAccount({ id, back: document.activeElement instanceof HTMLElement ? document.activeElement : null });
  const confirmRemoveAccount = () => {
    if (!removingAccount) return;
    const gone = storeRef.current?.accounts.find((a) => a.id === removingAccount.id);
    setRemovingAccount(null);
    setPanel({ kind: "closed" });
    if (gone) removeSecrets([gone]);
    update((s) => removeAccount(s, removingAccount.id));
    document.querySelector<HTMLElement>("main.page")?.focus();
    if (gone) say(text.accounts.removed(gone.handle));
  };
  const cancelRemoveAccount = () => {
    setRemovingAccount(null);
    focusBack(removingAccount?.back);
  };
  const addAccountFor = (s: Share) => {
    const network = networkOf(s.platform);
    go({ kind: "brand", brand: s.brand, page: "accounts" });
    openAccountNew({ network, handle: "", language: s.content.language }, { languageShown: (storeRef.current?.accounts ?? []).some((a) => a.brand === s.brand && a.network === network) });
  };
  const accountSelection: AccountSelection =
    panel.kind === "account" ? { kind: "account", id: panel.account } : panel.kind === "account-new" && panel.row ? { kind: "missing", network: panel.draft.network, language: panel.draft.language } : null;

  const brandOf = (id: BrandId) => {
    const b = store?.brands.find((x) => x.id === id);
    return { name: b?.name ?? id, sticker: stickerOf(b ?? { id, sticker: "" }) };
  };
  // A post an AI app wrote from a board item: Approval opens on it, or on its list until the folder is read again.
  const openBoardPost = (brand: BrandId, post: string) => {
    const dir = packagesNow.current?.packages.dirs.get(contentKeyOf(brand, post as ContentId));
    go({ kind: "brand", brand, page: "approval" });
    if (dir === undefined) void reloadPackages();
    else showPanel({ kind: "approval", brand, dir });
  };
  // The way from the post's form to its pages, while they can still be corrected.
  const openPagesOf = (brand: BrandId, dir: string | null) => {
    const pkg = packages?.packages.packages.find((p) => p.brand === brand && p.dir === dir);
    return pkg && undecided(pkg) ? () => showPages(pkg) : null;
  };
  const view = viewOf(route, brandOf);
  const brandReading = (b: BrandId) => (packages ? readingOf(packages, b) : null);
  const settingsOf = route.kind === "brand-settings" ? store?.brands.find((b) => b.id === route.brand) : undefined;
  const page =
    route.kind === "board" && store ? (
      <BoardPage brands={store.brands} read={(b) => port.boards.read(b)} write={(b, t, p) => port.boards.write(b, t, p)} putImage={(bytes) => port.boards.putImage(bytes)} imageUrl={(f) => port.boards.imageUrl(f)} openPost={openBoardPost} />
    ) : route.kind === "brand-new" && store ? (
      <BrandNewPage store={store} pickFolder={() => port.dialogs.pickFolder()} onCreate={(d) => createBrand(d, route.group)} onCancel={() => go(before.current)} />
    ) : store && settingsOf ? (
      <BrandSettingsPage key={settingsOf.id} store={store} brand={settingsOf} pickFolder={() => port.dialogs.pickFolder()} look={{ fonts: () => port.fonts.list(), saveLogo: (extension, bytes) => port.logos.save(settingsOf.folder, extension, bytes), logoUrl: (file, version) => port.files.url(settingsOf.folder, file, { size: 0, modifiedMs: version }) }} update={updateBrand} say={say} onRemove={(back) => askRemove(settingsOf.id, back)} />
    ) : route.kind === "settings" ? (
      store ? (
        <SettingsPage settings={store.settings} change={changeSettings} changeLaunch={changeLaunch} exportData={exportData} importData={importData} removeAll={packaged ? removeAll : undefined} mcpPath={mcpPath} copy={(v) => copyText(v)} backup={store.backup} today={dateOf(now)} openSave={openSaveBackup} openRestore={openRestoreBackup} />
      ) : (
        <RecoverySettings importData={importData} />
      )
    ) : route.kind === "help" ? (
      <HelpPage selected={panel.kind === "guide" ? panel.guide : null} open={(guide) => pickRow({ kind: "guide", guide })} />
    ) : route.kind === "home" && store ? (
      <HomePage
        brands={packages ? brandStatesOf(store, packages) : null}
        shares={shares}
        now={now}
        selected={panel.kind === "share" ? panel.share : null}
        openPanel={pickShare}
        undo={(id) => update((s) => withoutRecord(s, id))}
        skipEarlier={skipEarlier}
        reread={() => void reloadPackages()}
        brandOf={brandOf}
        go={go}
      />
    ) : route.kind === "brand" && route.page === "accounts" && store ? (
      !packages && !store.accounts.some((a) => a.brand === route.brand) ? (
        <div className="page-body">
          <SkeletonList label={text.accounts.loading} groups={1} />
        </div>
      ) : (
        <AccountsPage
          rows={accountRows(store.accounts, route.brand, shares)}
          selected={accountSelection}
          openAccount={(account) => pickRow({ kind: "account", account })}
          addMissing={(r) => pickRow({ kind: "account-new", draft: { network: r.network, handle: "", language: r.language }, row: { languageShown: r.languageShown } })}
          addAny={() => openAccountNew(draftFor(store.accounts, route.brand, shares), null)}
          vault={vault}
          retryVault={reloadVault}
          reminder={backupReminder ? { kind: backupReminder, save: openSaveBackup, later: () => update((s) => ({ ...s, backup: withReminderLater(s.backup) })) } : null}
        />
      )
    ) : route.kind === "brand" && route.page === "contents" && store ? (
      <ContentsPage
        brand={route.brand}
        reading={brandReading(route.brand)}
        view={contents ?? contentsView(shares, route.brand, dateOf(now), text.locale)}
        pending={pending(route.brand)}
        today={dateOf(now)}
        selected={panel.kind === "content" ? panel.content : null}
        thumbUrl={(r) => (r.file ? urlOf(placeOfFile(r.brand, r.content.id as ContentId, r.file.path)) : null)}
        openPanel={(content) => pickRow({ kind: "content", content })}
        go={go}
        reread={() => void reloadPackages()}
        write={() => posts.openNew(route.brand, null)}
      />
    ) : route.kind === "brand" && route.page === "approval" && store ? (
      <ApprovalPage
        brand={route.brand}
        reading={brandReading(route.brand)}
        view={approval}
        today={dateOf(now)}
        thumbUrl={(r) => (r.file ? urlOf(placeOfFile(r.pkg.brand, r.pkg.content.id as ContentId, r.file.path)) : null)}
        selected={panel.kind === "approval" ? panel.dir : null}
        repeated={repeated}
        openPanel={(dir) => pickRow({ kind: "approval", brand: route.brand, dir })}
        move={moveRow}
        writing={writing}
        go={go}
        reread={() => void reloadPackages()}
        write={() => posts.openNew(route.brand, null)}
      />
    ) : route.kind === "history" && store ? (
      <HistoryPage
        records={store.records}
        shares={packages ? shares : null}
        today={dateOf(now)}
        brandOf={brandOf}
        undo={(id) => {
          update((st) => withoutRecord(st, id));
          say(text.history.undone);
        }}
        openPost={(platform, url) =>
          void port.links.openPost(platform, url).then((r) => {
            if (!r.ok) say(text.history.openFailed);
          })
        }
        markNoRepost={(id, on) => {
          update((st) => withNoRepost(st, id, on));
          say(on ? text.history.repostMarked : text.history.repostCleared);
        }}
        exportCsv={(file) =>
          void port.data.save(text.history.csv.file(dateOf(localNow())), file).then((r) => {
            if (!r.ok) say(text.settings.exportFailed(r.error.code));
            else if (r.value !== null) say(text.settings.exported(r.value));
          })
        }
      />
    ) : route.kind === "brand" && route.page === "calendar" ? (
      <CalendarPage
        key={route.brand}
        brand={route.brand}
        reading={brandReading(route.brand)}
        shares={shares}
        packages={packages?.packages.packages ?? []}
        today={dateOf(now)}
        now={now}
        selected={panel.kind === "share" ? panel.share : null}
        compact={panel.kind !== "closed"}
        openPanel={pickShare}
        move={writing ? null : moveShare}
        dropDay={panel.kind === "post" ? null : (fileDrag?.day ?? null)}
        write={(day) => posts.openNew(route.brand, day)}
        startSession={(days) => startSession({ brand: route.brand, days, later: [] })}
        go={go}
        reread={() => void reloadPackages()}
      />
    ) : route.kind === "brand" && route.page === "today" ? (
      <TodayPage
        brand={route.brand}
        reading={brandReading(route.brand)}
        setup={store ? setupStepOf(store.accounts, route.brand) : null}
        shares={shares}
        now={now}
        selected={panel.kind === "share" ? panel.share : null}
        openPanel={pickShare}
        undo={(id) => update((s) => withoutRecord(s, id))}
        skipEarlier={skipEarlier}
        go={go}
        reread={() => void reloadPackages()}
        write={() => posts.openNew(route.brand, null)}
      />
    ) : null;
  const unrecord = (id: ShareId) => {
    update((st) => withoutRecord(st, id));
    setToast(null);
  };
  // The next post that still waits opens, so a run of posts needs no trip back to the list.
  const openNext = (s: Share) => {
    const next = dayGroups && panelShare === s.id ? nextWaiting(dayGroups, s.id) : null;
    if (next !== null) requestAnimationFrame(() => showRow(next));
  };
  const record = (s: Share, status: ShareRecord["status"], link?: string) => {
    // The mark time is the current whole minute (`localNow`), not `now`, which waits for the clock to advance.
    const r = markShare(s, status, localNow(), link);
    if (!r.ok) return;
    update((st) => withRecord(st, r.record));
    say(status === "done" ? text.toast.done : text.toast.skipped, { label: text.toast.undo, onClick: () => unrecord(s.id) });
    openNext(s);
  };
  const schedule = (s: Share) => {
    const again = isStale(s);
    const r = markScheduled(s, localNow(), (f) => shareFile(s, f)?.stamp?.size);
    if (!r.ok) return r.why === "file-missing" ? say(text.toast.fileMissing) : undefined;
    update((st) => withRecord(st, r.record));
    say(again ? text.toast.updatedThere : text.toast.scheduled, again ? undefined : { label: text.toast.undo, onClick: () => unrecord(s.id) });
    openNext(s);
  };
  const placeOfFile = (brand: BrandId, content: ContentId, path: string) => {
    const folder = store?.brands.find((b) => b.id === brand)?.folder;
    const dir = packages?.packages.dirs.get(contentKeyOf(brand, content));
    if (folder === undefined || dir === undefined) return null;
    return { folder, path: `${dir}/${path}`, stamp: packages?.packages.stamps.get(fileKeyOf(brand, content, path)) ?? null };
  };
  const shareFile = (s: Share, f: ContentFile) => placeOfFile(s.brand, s.content.id as ContentId, f.path);
  const urlOf = (place: ReturnType<typeof placeOfFile>) => (place && place.stamp !== null ? port.files.url(place.folder, place.path, place.stamp) : null);
  const readChanged = () => {
    say(text.toast.fileChanged);
    void reloadPackages();
  };
  const saveCrop: typeof pageCrops.save = async (...crop) => {
    const r = await pageCrops.save(...crop);
    if (!r.ok && r.error.code === "file-changed") readChanged();
    return r;
  };
  const reveal = (places: readonly ReturnType<typeof placeOfFile>[]) => {
    const files = places.filter((p) => p !== null);
    const [first] = files;
    if (!first) return say(text.toast.fileMissing);
    void port.files.reveal(first.folder, files).then((r) => {
      if (r.ok) return;
      if (r.error.code === "file-changed") readChanged();
      else say(r.error.code === "file-missing" ? text.toast.fileMissing : text.toast.revealFailed);
    });
  };
  // An Instagram page cropped in Postbell goes out as its crop.
  const handOver = (s: Share, files: readonly ContentFile[]): { readonly folder: string; readonly files: readonly HandedFile[] } | null => {
    const places = files.map((f) => shareFile(s, f));
    const [first] = places;
    if (!first || places.some((p) => !p)) return null;
    return { folder: first.folder, files: files.map((f, i) => (croppedOf(s, f)?.handed ?? places[i])!) };
  };
  const handed = async <T,>(s: Share, files: readonly ContentFile[], give: (folder: string, files: readonly HandedFile[]) => Promise<PortResult<T>>, failed: string): Promise<boolean> => {
    const h = handOver(s, files);
    if (!h) {
      say(text.toast.fileMissing);
      return false;
    }
    const r = await give(h.folder, h.files);
    if (r.ok) return true;
    if (r.error.code === "file-changed") readChanged();
    else say(r.error.code === "file-missing" ? text.toast.fileMissing : failed);
    return false;
  };
  const copyText = (value: string, failed: string = text.toast.copyFailed) =>
    navigator.clipboard.writeText(value).then(
      () => true,
      () => {
        say(failed);
        return false;
      },
    );
  const actionsOf = (s: Share): ShareActions => ({
    copy: copyText,
    reveal: (files) => reveal(files.map((f) => shareFile(s, f))),
    drag: (files) => {
      setDraggingOut(true);
      void handed(s, files, port.files.drag, text.toast.dragFailed).finally(() => setDraggingOut(false));
    },
    copyFiles: (files) => handed(s, files, port.files.copy, text.toast.filesNotCopied),
    restore: (f) => {
      const place = shareFile(s, f);
      if (!place) return;
      void port.files.restore(place.folder, place.path).then((r) => {
        if (!r.ok) return say(r.error.code === "file-type" ? text.toast.fileType(r.error.detail) : text.toast.restoreFailed);
        if (r.value === "cancelled") return;
        say(r.value === "copied" ? text.toast.restored : text.toast.present);
        void reloadPackages();
      });
    },
    open: () =>
      void port.links.openSharePage(s.platform, s.entry.text, { page: s.platform === "facebook" ? s.account?.handle : undefined, opensIn: s.account?.opensIn }).then((r) => {
        if (!r.ok) openFailed(r.error.code, s.account?.id, text.toast.openFailed);
        else if (r.value === "text-dropped") say(text.toast.textDropped(networkOf(s.platform)));
      }),
    mark: (link) => record(s, "done", link),
    schedule: () => schedule(s),
    skip: () => record(s, "skipped"),
    undo: () => unrecord(s.id),
    addAccount: () => addAccountFor(s),
  });
  // An Instagram page cropped to its post's first page: the crop's picture and the button that shows its file.
  const croppedOf = (s: Share, f: ContentFile) => {
    if (s.platform !== "instagram-post") return null;
    const [n, crop] = [...pageShapes(s.entry.files, pageCrops.crops).cropped].find(([n]) => s.entry.files[n - 1]?.path === f.path) ?? [];
    if (n === undefined || !crop) return null;
    return {
      url: port.crops.url(crop.file),
      handed: { crop: crop.file },
      reveal: () =>
        void port.crops.reveal(crop.file).then((r) => {
          if (!r.ok) say(r.error.code === "file-missing" ? text.toast.fileMissing : text.toast.revealFailed);
        }),
    };
  };
  const removingBrand = removing && store?.brands.find((b) => b.id === removing.brand);
  const removedAccount = removingAccount && store?.accounts.find((a) => a.id === removingAccount.id);
  const shownAccount = panel.kind === "account" ? store?.accounts.find((a) => a.id === panel.account) : undefined;
  const selectedShare = panel.kind === "share" ? shares.find((s) => s.id === panel.share) : undefined;
  const profiles = useBrowserProfiles(port, panel.kind === "account" || panel.kind === "account-new" || selectedShare?.account?.opensIn !== undefined);
  const selectedContent = panel.kind === "content" && contents ? contentRowOf(contents, panel.content) : null;
  const contentPlace = selectedContent?.file ? placeOfFile(selectedContent.brand, selectedContent.content.id as ContentId, selectedContent.file.path) : null;
  const contentActionsOf = (r: ContentRow): ContentActions => ({
    reveal: () => reveal([contentPlace]),
    goTo: (s) => {
      go({ kind: "brand", brand: s.brand, page: "today" });
      openPanel(s.id);
    },
    skipLeft: () => {
      // Same mark time as a single skip: the current whole minute.
      const skips = skipLeft(r, localNow());
      if (skips.length === 0) return;
      update((st) => skips.reduce(withRecord, st));
      // The skip button goes away with the shares left; focus moves to the content's row.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-content="${CSS.escape(r.key)}"]`)?.focus());
      say(text.toast.skippedMany(skips.length), { label: text.toast.undo, onClick: () => {
          update((st) => skips.reduce((acc, x) => withoutRecord(acc, x.share), st));
          setToast(null);
        },
      });
    },
  });
  const decidablePkg = approvalRow && decidable(approvalRow.pkg);
  // Notes are added and platforms skipped only before a decision; a decided package shows no notes until it is undone.
  const open = undecided(approvalRow?.pkg ?? null);
  const noteKey = decidablePkg && open ? packageKey(decidablePkg) : null;
  const shownNotes = (noteKey && drafts.get(noteKey)) || [];
  const skipped = decidablePkg ? skippedOf(decidablePkg) : [];
  const connectAi = () => {
    go({ kind: "settings" });
    requestAnimationFrame(() => document.getElementById(AI_SETTINGS)?.focus());
  };
  // By folder, as a post the designer has not approved is on no list of contents.
  const packagePlace = (brand: BrandId, dir: string | null, path: string) => {
    const pkg = packages?.packages.packages.find((p) => p.brand === brand && p.dir === dir);
    const folder = store?.brands.find((b) => b.id === brand)?.folder;
    const file = pkg?.files.find((f) => f.path === path);
    return pkg && folder !== undefined ? { folder, path: `${pkg.dir}/${path}`, stamp: file ? { size: file.size, modifiedMs: file.modifiedMs } : null } : null;
  };
  const busyDays = useMemo(() => new Set(panel.kind === "post" ? (packages?.packages.packages ?? []).filter((p) => p.brand === panel.brand && p.dir !== panel.dir).map(dayOf) : []), [panel, packages]);
  const sharePanel = (s: Share, inSession: boolean) => (
    <SharePanel
      key={s.id}
      share={s}
      now={now}
      sizeOf={(f) => shareFile(s, f)?.stamp?.size}
      urlOf={(f) => urlOf(shareFile(s, f))}
      cropOf={(f) => croppedOf(s, f)}
      snippets={store?.brands.find((b) => b.id === s.brand)?.snippets ?? []}
      repeat={repeatsOf(s.brand, s.content, [s.platform])[0] ?? null}
      foreign={foreignIn(s.brand, s.content, [s.platform])}
      opensIn={s.account?.opensIn && profiles ? namedProfile(s.account.opensIn, profiles) : null}
      go={go}
      actions={actionsOf(s)}
      tools={inSession ? null : <PostTools tools={posts.toolsFor(packageOf(s.brand, s.content))} />}
      session={inSession}
    />
  );
  const sessionPanel = (s: Session): PanelView => {
    const v = sessionView(shares, s, now);
    const c = v.current;
    return {
      eyebrow: c ? text.session.eyebrow(v.done + 1, v.total, c) : text.session.start,
      content: (
        <>
          {saveNotice}
          {c ? sharePanel(c, true) : <SessionEnd view={v} exit={endSession} />}
        </>
      ),
      bar: c ? <SessionBar share={c} waiting={v.waiting} schedule={() => schedule(c)} later={() => setSession(putOff(s, c.id))} /> : undefined,
      onClose: endSession,
    };
  };
  const pictureUrl = (row: ApprovalRow) => (f: ContentFile) => corrections.url(f.path) ?? urlOf(placeOfFile(row.pkg.brand, row.pkg.content.id as ContentId, f.path));
  const openPage = corrections.pages.find((p) => p.file === picture?.file.path);
  // On the page that has the number now, or on the last one; on the card when the post has no pages any more.
  const noPages = corrections.pages.length === 0;
  const lostHere = corrections.lost.filter((l) => noPages || openPage?.n === Math.min(l.n, corrections.pages.length)).map((l, i) => <LostText key={i} lost={l} copy={copyText} />);
  const unfinished = corrections.changed.flatMap((p) => {
    const why = p.missing === "text" ? null : (p.missing ?? p.trouble);
    return why ? [{ why: text.approval.page.unfinished(p.n, why), wrong: p.missing === null }] : [];
  })[0];
  const textless = corrections.changed.filter((p) => p.missing === "text").map((p) => p.n);
  const largeView = large && approvalRow && shownCard && {
    content: (
      <LargeView
        large={large}
        pictures={shownCard.pictures}
        drawn={shownCard.pages.length > 0}
        notes={shownNotes}
        changes={pictureChanges}
        corrected={new Map(corrections.changed.map((p) => [p.file, p.page?.canvas ?? null]))}
        hold={openPage && !writing ? photoHold(openPage, (move) => corrections.change(openPage.file, { move })) : null}
        waits={openPage?.missing === "text"}
        urlOf={pictureUrl(approvalRow)}
        show={showLarge}
      />
    ),
    back: large.alone && shownCard.pictures.length > 1 ? text.approval.large.backToAll(shownCard.pages.length > 0) : text.approval.large.backToList,
    onBack: leaveLarge,
  };
  const saveNotice = saveError && (
    <Notice tone="danger">
      <MessageText m={text.nav.saveError(saveError)} />
    </Notice>
  );
  const cardNotes: CardNotes = { list: shownNotes, added: addedNote, busy: writing, remove: (note) => noteKey && changeDrafts(noteKey, (notes) => notes.filter((n) => n !== note)) };
  const panelView: PanelView | null = session
    ? sessionPanel(session)
    : selectedShare
      ? { eyebrow: text.share.eyebrow(selectedShare), content: sharePanel(selectedShare, false), onClose: closePanel }
      : approvalRow && shownCard
        ? {
            eyebrow: text.approval.card.eyebrow(approvalRow.day, shownCard.networks),
            // The card stays behind an image shown alone, so what is open in it is kept.
            content: (
              <>
                {picture && (
                  <PicturePanel title={approvalRow.pkg.content.title} picture={picture} total={shownCard.pictures.length} notes={cardNotes}>
                    {lostHere}
                    {openPage && (
                      <PageFields
                        key={openPage.n}
                        page={openPage}
                        disabled={writing}
                        change={(to) => corrections.change(openPage.file, to)}
                        undo={() => corrections.undo(openPage.file)}
                        pick={(file) => corrections.pick(openPage.file, file)}
                      />
                    )}
                  </PicturePanel>
                )}
                <div className="card-behind" hidden={picture !== undefined}>
                  {noPages && lostHere}
                  <ApprovalCard
                    key={`${approvalRow.pkg.brand}/${approvalRow.pkg.dir}`}
                    row={approvalRow}
                    card={shownCard}
                    urlOf={pictureUrl(approvalRow)}
                    openLarge={(f) => showLarge(openLarge(f.id, shownCard.pictures.length))}
                    crops={{ known: pageCrops.known, url: (c) => port.crops.url(c.file), save: (f, rect, bytes) => saveCrop(f.path, rect, bytes), remove: pageCrops.remove }}
                    copy={copyText}
                    notes={cardNotes}
                    skips={decidablePkg && { skipped, busy: writing, open, read: decisionRead(decidablePkg), run: (platform, skipIt) => skip(decidablePkg, platform, skipIt) }}
                    decisions={approvalRow.pkg.decision.kind === "read" ? approvalRow.pkg.decision.file : null}
                    today={dateOf(now)}
                    repeats={open ? repeatsOf(approvalRow.pkg.brand, approvalRow.pkg.content, sharedSections(shownCard, skipped).map((s) => s.platform)) : []}
                    foreign={open ? foreignIn(approvalRow.pkg.brand, approvalRow.pkg.content, sharedSections(shownCard, skipped).map((s) => s.platform)) : []}
                    opened={openedChange}
                    tools={<PostTools tools={posts.toolsFor(approvalRow.pkg)} />}
                  />
                </div>
              </>
            ),
            bar: decidablePkg ? (
              <DecisionBar
                key={packageKey(decidablePkg)}
                pkg={decidablePkg}
                today={dateOf(now)}
                targets={noteTargets(shownCard, skipped)}
                looking={picture?.target ?? null}
                shared={sharingOnly(shownCard, skipped)}
                locked={writing || corrections.picking}
                changed={openedNow && { names: shownCard.pictures.flatMap((p) => (openedNow.pictures.has(p.file.id) ? [p.place] : [])), more: openedNow.more }}
                blocked={shownCard.credit && text.approval.decision.blocked(shownCard.credit)}
                notes={shownNotes}
                corrected={corrections.changed.map((p) => p.n)}
                unfinished={textless.length > 0 ? { why: text.approval.page.textless(textless), wrong: false } : (unfinished ?? null)}
                addNote={(note) => {
                  changeDrafts(packageKey(decidablePkg), (notes) => [...notes, note]);
                  setAddedNote(note);
                }}
                run={(action, progress) => decide(decidablePkg, action, progress)}
              />
            ) : approvalRow.pkg.decision.kind === "newer" ? (
              <p className="decision-newer">{text.approval.decision.newer}</p>
            ) : undefined,
            onClose: closePanel,
          }
      : selectedContent
        ? {
            eyebrow: text.contents.eyebrow(selectedContent.file),
            content: <ContentPanel key={selectedContent.key} row={selectedContent} size={contentPlace?.stamp?.size ?? null} url={urlOf(contentPlace)} actions={contentActionsOf(selectedContent)} tools={<PostTools tools={posts.toolsFor(packageOf(selectedContent.brand, selectedContent.content))} />} />,
            onClose: closePanel,
          }
      : shownAccount && store
        ? panel.kind === "account" && panel.editing
          ? {
              eyebrow: text.accounts.eyebrowEdit,
              content: (
                <AccountForm
                  key={shownAccount.id}
                  store={store}
                  brand={shownAccount.brand}
                  initial={draftOf(shownAccount)}
                  self={shownAccount.id}
                  networkFixed
                  profiles={profiles}
                  title={() => text.accounts.editTitle(shownAccount.name ?? shownAccount.handle, shownAccount.network)}
                  stored={vault.kind === "ready" ? vault.status.get(shownAccount.id) : undefined}
                  onSave={(d, secrets) => saveAccount(shownAccount.id, d, secrets)}
                  onCancel={() => showDetail(shownAccount.id)}
                  onRemove={() => askRemoveAccount(shownAccount.id)}
                />
              ),
              onClose: closePanel,
            }
          : {
              eyebrow: text.accounts.eyebrowView,
              content: (
                <AccountDetail
                  key={shownAccount.id}
                  account={shownAccount}
                  profiles={profiles}
                  vault={vault}
                  onEdit={() => setPanel({ kind: "account", account: shownAccount.id, editing: true })}
                  reveal={() => revealPassword(shownAccount.id)}
                  copy={() => copyPassword(shownAccount.id)}
                  openNetwork={openNetworkOf(shownAccount)}
                />
              ),
              onClose: closePanel,
            }
        : panel.kind === "account-new" && store && route.kind === "brand"
          ? {
              eyebrow: text.accounts.eyebrowNew,
              content: (
                <AccountForm
                  key={JSON.stringify(panel)}
                  store={store}
                  brand={route.brand}
                  initial={panel.draft}
                  networkFixed={panel.row !== null}
                  profiles={profiles}
                  title={(d) => text.accounts.newTitle(d.network, panel.row?.languageShown ? d.language : null)}
                  onSave={(d, secrets) => createAccount(route.brand, d, secrets)}
                  onCancel={closePanel}
                />
              ),
              onClose: closePanel,
            }
          : panel.kind === "post" && store
            ? {
                eyebrow: panel.dir === null ? text.post.eyebrowNew : text.post.eyebrowEdit,
                content: (
                  <PostFields
                    key={postKey(panel.brand, panel.dir)}
                    desk={posts}
                    brand={panel.brand}
                    dir={panel.dir}
                    accounts={store.accounts}
                    snippets={store.brands.find((b) => b.id === panel.brand)?.snippets ?? []}
                    today={dateOf(now)}
                    busy={busyDays}
                    urlOf={(f) => corrections.url(f.path) ?? urlOf(packagePlace(panel.brand, panel.dir, f.path))}
                    addAccount={() => {
                      go({ kind: "brand", brand: panel.brand, page: "accounts" });
                      openAccountNew(draftFor(store.accounts, panel.brand, shares), null);
                    }}
                    openPages={openPagesOf(panel.brand, panel.dir)}
                  />
                ),
                bar: store.accounts.some((a) => a.brand === panel.brand) || panel.dir !== null ? <PostBar key={postKey(panel.brand, panel.dir)} desk={posts} brand={panel.brand} dir={panel.dir} /> : undefined,
                onClose: closePanel,
              }
          : panel.kind === "guide"
            ? { eyebrow: text.help.eyebrow, content: <GuidePanel key={panel.guide} id={panel.guide} copy={(v) => copyText(v)} connect={mcpPath === undefined ? undefined : connectAi} />, onClose: closePanel }
            : null;
  if (menuKept && panelView === null) setMenuKept(false);
  const yielding = narrow && panelView !== null && !menuKept;
  const sidebar = store && (yielding ? { ...store.sidebar, collapsed: true } : store.sidebar);
  const toggleMenu = () => (yielding ? setMenuKept(true) : update((s) => ({ ...s, sidebar: toggleCollapsed(s.sidebar) })));
  const changeSidebar = (next: SidebarState) => {
    if (yielding) setMenuKept(true);
    update((s) => ({ ...s, sidebar: next }));
  };
  const nav = <Sidebar store={store} collapsed={sidebar?.collapsed ?? false} route={route} go={go} late={late} pending={pending} update={update} onToggleCollapsed={toggleMenu} onRemoveBrand={askRemove} />;

  return (
    <Shell key={language} port={port} nav={nav} sidebar={sidebar} onSidebar={changeSidebar} view={view} now={text.nowLine(now)} panel={panelView} toast={toast && { view: toast, onDismiss: dismissToast }} small={session !== null} over={largeView}>
      {saveNotice && <div className="page-body">{saveNotice}</div>}
      <PageContent route={route} view={view} screen={screen} go={go} retry={() => setAttempt((a) => a + 1)} reading={brandReading} reread={() => void reloadPackages()}>
        {page}
      </PageContent>
      {route.kind === "home" && dev && <DevDump dev={dev} language={language} />}
      {removingBrand && (
        <ConfirmDialog
          title={text.removeBrand.title(removingBrand.name)}
          body={text.removeBrand.body(store?.accounts.filter((a) => a.brand === removingBrand.id).length ?? 0)}
          confirm={text.removeBrand.confirm}
          cancel={text.removeBrand.cancel}
          onConfirm={confirmRemove}
          onCancel={cancelRemove}
        />
      )}
      <DropNote over={fileDrag} open={panel.kind === "post"} />
      {posts.removing && (
        <ConfirmDialog
          title={text.post.removeTitle(posts.removing.title)}
          body={text.post.removeBody}
          confirm={text.post.removeConfirm}
          cancel={text.post.cancel}
          onConfirm={() => void posts.confirmRemove()}
          onCancel={posts.cancelRemove}
        />
      )}
      {importing && (
        <ConfirmDialog
          title={text.settings.importTitle}
          body={text.settings.importBody}
          confirm={text.settings.importConfirm}
          cancel={text.settings.importCancel}
          onConfirm={() => void confirmImport()}
          onCancel={cancelImport}
        />
      )}
      {backupDialog?.kind === "save" && <SaveDialog save={saveBackup} onClose={closeBackup} />}
      {backupDialog?.kind === "restore" && <RestoreDialog path={backupDialog.path} pick={repickBackup} restore={restoreBackup} onClose={closeBackup} />}
      {removedAccount && (
        <ConfirmDialog
          title={text.removeAccount.title(removedAccount.handle, removedAccount.network)}
          body={text.removeAccount.body(removedAccount.network, Object.keys(removedAccount.times).length > 0, secretOf(vault, removedAccount.id))}
          confirm={text.removeAccount.confirm}
          cancel={text.removeAccount.cancel}
          onConfirm={confirmRemoveAccount}
          onCancel={cancelRemoveAccount}
        />
      )}
    </Shell>
  );
}

function secretOf(vault: VaultView, id: AccountId): "password" | "codes" | null {
  const st = vault.kind === "ready" ? vault.status.get(id) : undefined;
  return st?.password ? "password" : st && st.codes > 0 ? "codes" : null;
}

function DevDump({ dev: { info, dump }, language }: { dev: Dev; language: UiLanguage }) {
  return (
    <div className="page-body">
      <dl className="dev-dump">
        <dt>{text.dev.app}</dt>
        <dd className={info.ok ? undefined : "danger"}>{info.ok ? `${info.value.name} · ${text.version(info.value.version)}` : <MessageText m={text.appInfoError(info.code)} />}</dd>
        <dt>{text.dev.language}</dt>
        <dd>{text.dev.languageLine(language, navigator.languages)}</dd>
        <dt>{text.dev.store}</dt>
        <dd>{dump.storePath}</dd>
        <dt>{text.dev.state}</dt>
        <dd>{text.dev.stateLine(dump.state, dump.records)}</dd>
        <dt>{text.dev.contents}</dt>
        <dd>{text.dev.contentsLine(dump.contents, dump.rejected, dump.readMs)}</dd>
        <dt>{text.dev.outside}</dt>
        <dd>{dump.outsideRead}</dd>
        <dt>{text.dev.preview}</dt>
        <dd>{dump.preview}</dd>
        <dt>{text.dev.previewOutside}</dt>
        <dd>{dump.previewOutside}</dd>
        {dump.backup && (
          <>
            <dt>{text.dev.backup}</dt>
            <dd>{dump.backup}</dd>
          </>
        )}
        {dump.errors.map((e, i) => (
          <dd key={i} className="danger">{`${e.code}: ${e.detail}`}</dd>
        ))}
      </dl>
    </div>
  );
}

function photoHold({ page, draft, missing }: OpenPage, move: (to: Move) => void): PhotoHold | null {
  if (!page?.spot || missing === "photo") return null;
  const { spot, canvas } = page;
  const from = draft.move ?? undefined;
  return {
    spot,
    page: { width: canvas.width, height: canvas.height },
    take: () => (dx, dy) => move(pulled(spot, from, dx, dy)),
    zoom: (by) => move(zoomed(spot, from, zoomOf(spot, from) * by)),
  };
}

const packageKey = (p: { readonly brand: string; readonly dir: string }) => `${p.brand}/${p.dir}`;
// Changes with each decision and skip the scan reads.
const decisionRead = (p: DecidablePackage) => (p.decision.kind === "read" ? `${p.decision.file.history.length}:${p.decision.file.skipped.join(",")}` : p.decision.kind);
