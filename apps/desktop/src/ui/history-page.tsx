import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { csv, firstDays, HISTORY_FILTERS, historyView, matcher, type HistoryFilter, type HistoryRow } from "../core/history.ts";
import type { Platform } from "../core/manifest.ts";
import type { BrandId, Share, ShareId, ShareRecord } from "../core/shares.ts";
import { dateOf, formatTime, timeOf, type LocalDate } from "../core/time.ts";
import { stickers } from "./assets.gen.ts";
import { Button, EmptyState, SkeletonList, Tag } from "./components.tsx";
import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "./menu.tsx";
import type { BrandLabel } from "./share-list.tsx";
import { text } from "./text.ts";

type Props = {
  readonly records: readonly ShareRecord[];
  // Null while the brand folders are being read: titles and planned times come from the packages.
  readonly shares: readonly Share[] | null;
  readonly today: LocalDate;
  readonly brandOf: (brand: BrandId) => BrandLabel;
  readonly undo: (share: ShareId) => void;
  readonly openPost: (platform: Platform, url: string) => void;
  readonly markNoRepost: (share: ShareId, on: boolean) => void;
  // Saves the rows shown, as a CSV file, through a Windows dialog.
  readonly exportCsv: (file: string) => void;
};

type RowActions = {
  readonly undo: (id: ShareId) => void;
  readonly openPost: (platform: Platform, url: string) => void;
  readonly markNoRepost: (share: ShareId, on: boolean) => void;
  readonly menu: ShareId | null;
  readonly setMenu: (id: ShareId | null) => void;
};

const TIP_DELAY = 500;
const MENU_SIDE = 4;
// Rows drawn at first and added by each «Daha eskileri göster»: about 30 ms in a production build.
const PAGE = 200;

type Tip = { readonly text: string; readonly left: number; readonly top: number };

export function HistoryPage({ records, shares, today, brandOf, undo, openPost, markNoRepost, exportCsv }: Props) {
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [query, setQuery] = useState("");
  // The row whose menu is open: one at a time, opened by ⋯, a right click or the menu key.
  const [menu, setMenu] = useState<ShareId | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [tip, setTip] = useState<Tip | null>(null);
  const tipTimer = useRef<number | undefined>(undefined);
  const focusAfter = useRef<ShareId | null>(null);
  const loading = shares === null;
  const words = (r: HistoryRow) => [r.title ?? r.content, brandOf(r.brand).name, r.platform === null ? "" : text.formats[r.platform]];
  const view = historyView(records, shares ?? [], filter, matcher(query, words));
  const page = firstDays(view.days, limit);
  // Every row the filter and the search keep, not only the drawn page; dates and times as a spreadsheet sorts them.
  const saveCsv = () => {
    const h = text.history.csv;
    const rows = view.days.flatMap((d) =>
      d.rows.map((r) => [
        r.day,
        r.time === null ? "" : formatTime(r.time),
        r.scheduled ? h.scheduled : r.status === "done" ? h.shared : h.skipped,
        r.platform === null ? "" : text.formats[r.platform],
        brandOf(r.brand).name,
        r.title ?? r.content,
        r.link ?? "",
        `${dateOf(r.markedAt)} ${formatTime(timeOf(r.markedAt))}`,
      ]),
    );
    exportCsv(csv([h.header, ...rows], h.separator));
  };
  const rows = page.days.flatMap((d) => d.rows);
  // After an undo the row is gone: focus moves to the next row's button, else the previous one, else the page.
  useEffect(() => {
    const id = focusAfter.current;
    if (id === null) return;
    focusAfter.current = null;
    document.querySelector<HTMLElement>(`[data-undo="${CSS.escape(id)}"]`)?.focus();
  });
  useEffect(() => () => window.clearTimeout(tipTimer.current), []);
  // Ctrl+F goes to the search field.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.key.toLowerCase() !== "f") return;
      e.preventDefault();
      document.querySelector<HTMLInputElement>("#history-search")?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const undoAndFocus = (id: ShareId) => {
    const i = rows.findIndex((r) => r.share === id);
    const undoable = (r: HistoryRow) => !r.gone;
    const next = rows.slice(i + 1).find(undoable) ?? rows.slice(0, i).reverse().find(undoable);
    focusAfter.current = next?.share ?? null;
    setTip(null);
    undo(id);
    if (!next) document.querySelector<HTMLElement>("main.page")?.focus();
  };
  // One tip for the whole list: a tooltip component per row made 5,000 rows take seconds to open.
  const showTip = (target: EventTarget, wait: number) => {
    window.clearTimeout(tipTimer.current);
    const row = target instanceof Element ? target.closest<HTMLElement>(".share-row[data-tip]") : null;
    if (!row) return setTip(null);
    tipTimer.current = window.setTimeout(() => {
      const r = row.getBoundingClientRect();
      setTip({ text: row.dataset.tip ?? "", left: r.left, top: r.top });
    }, wait);
  };
  const hideTip = () => {
    window.clearTimeout(tipTimer.current);
    setTip(null);
  };
  if (!loading && view.total === 0) return <EmptyState drawing="spiral-1" title={text.history.emptyTitle} body={text.history.emptyBody} />;
  return (
    <div className="history">
      <div className="history-bar">
        <p className="page-summary" role={loading ? "status" : undefined}>
          {loading ? text.history.loading : text.history.summary(view.total, view.skipped)}
        </p>
        <div className="history-tools">
          <input
            id="history-search"
            className="field history-search"
            type="search"
            value={query}
            disabled={loading}
            placeholder={text.history.searchPlaceholder}
            aria-label={text.history.searchLabel}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE);
            }}
          />
          <Menu>
            <MenuTrigger asChild>
              <button type="button" className="button button-tertiary history-filter" disabled={loading} aria-label={`${text.history.filterLabel}: ${text.history.filters[filter]}`}>
                {text.history.filters[filter]}
                <span className="history-caret" aria-hidden="true">
                  ▾
                </span>
              </button>
            </MenuTrigger>
            <MenuContent sideOffset={MENU_SIDE} alignOffset={0}>
              <MenuRadioGroup value={filter}>
                {HISTORY_FILTERS.map((f) => (
                  <MenuRadioItem
                    key={f}
                    value={f}
                    onSelect={() => {
                      setFilter(f);
                      setLimit(PAGE);
                    }}
                  >
                    {text.history.filters[f]}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuContent>
          </Menu>
          <Button variant="tertiary" disabled={loading || view.days.length === 0} onClick={saveCsv}>
            {text.history.exportCsv}
          </Button>
        </div>
      </div>
      {loading ? (
        <SkeletonList />
      ) : page.days.length === 0 ? (
        <p className="page-summary" role="status">
          {query.trim() === "" ? text.history.noMatch[filter] : text.history.noResults(query.trim())}
        </p>
      ) : (
        <div
          className="today-groups"
          onPointerOver={(e: PointerEvent) => showTip(e.target, TIP_DELAY)}
          onPointerLeave={hideTip}
          onFocus={(e: FocusEvent) => showTip(e.target, 0)}
          onBlur={hideTip}
        >
          {page.days.map((d) => (
            <section key={d.date} className="share-group" aria-labelledby={`history-${d.date}`}>
              <h2 id={`history-${d.date}`} className="share-group-label">
                {text.history.day(d.date, today)} <span className="share-group-count">{d.rows.length}</span>
              </h2>
              <ul className="share-list">
                {d.rows.map((r) => (
                  <Row key={r.share} row={r} brand={brandOf(r.brand)} actions={{ undo: undoAndFocus, openPost, markNoRepost, menu, setMenu }} />
                ))}
              </ul>
            </section>
          ))}
          {page.hidden > 0 && (
            <div className="history-more">
              <Button variant="secondary" onClick={() => setLimit((n) => n + PAGE)}>
                {text.history.more(page.hidden)}
              </Button>
            </div>
          )}
        </div>
      )}
      {tip && (
        <div className="tip history-tip" role="tooltip" style={{ left: tip.left, top: tip.top }}>
          {tip.text}
        </div>
      )}
    </div>
  );
}

function Row({ row: r, brand, actions }: { row: HistoryRow; brand: BrandLabel; actions: RowActions }) {
  const format = r.platform === null ? (r.share.split("/").at(-1) ?? "") : text.formats[r.platform];
  const title = r.title ?? r.content;
  const marked = text.history.marked(r.scheduled ? "scheduled" : r.status, r.markedAt);
  const { platform, link } = r;
  // A skipped share has nothing to open or mark.
  const hasMenu = r.status === "done" && platform !== null;
  const open = () => hasMenu && actions.setMenu(r.share);
  const onContextMenu = (e: MouseEvent) => {
    if (!hasMenu) return;
    e.preventDefault();
    open();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      e.preventDefault();
      open();
    }
  };
  return (
    <li className="share-row share-row-finished history-row" data-tip={marked} data-share={r.share} onContextMenu={onContextMenu} onKeyDown={onKeyDown}>
      <div className="share-row-main">
        <span className="share-time">{r.time === null ? text.today.noTime : text.time(r.time)}</span>
        <span className="share-platform">{format}</span>
        <span className="share-brand">
          <img className="share-brand-sticker" src={stickers[brand.sticker]} alt="" />
          <span className="share-brand-name">{brand.name}</span>
        </span>
        <span className="share-title">{r.title ?? r.content}</span>
        <span className="share-status">
          {r.status === "skipped" && <Tag tone="neutral">{text.today.skipped}</Tag>}
          {r.scheduled && <Tag tone="success">{text.today.scheduled}</Tag>}
          {r.noRepost && <Tag tone="danger">{text.history.tag}</Tag>}
        </span>
      </div>
      <span className="history-post">
        {link !== null && platform !== null && (
          <button type="button" className="share-undo" aria-label={text.history.postLabel(title, format)} onClick={() => actions.openPost(platform, link)}>
            {text.history.post} <span aria-hidden="true">↗</span>
          </button>
        )}
      </span>
      {r.gone ? (
        <span className="history-gone">{text.history.gone}</span>
      ) : (
        <button type="button" className="share-undo" data-undo={r.share} aria-label={text.today.undoLabel(title, format)} aria-description={marked} onClick={() => actions.undo(r.share)}>
          {text.today.undo}
        </button>
      )}
      <span className="history-row-more">
        {hasMenu && (
          <Menu open={actions.menu === r.share} onOpenChange={(o) => actions.setMenu(o ? r.share : null)}>
            <MenuTrigger asChild>
              <button type="button" className="nav-action" aria-label={text.history.menuLabel(title, format)}>
                <span aria-hidden="true">⋯</span>
              </button>
            </MenuTrigger>
            <MenuContent sideOffset={MENU_SIDE} alignOffset={0} grow>
              {link !== null && <MenuItem onSelect={() => actions.openPost(platform, link)}>{text.history.openPost}</MenuItem>}
              <MenuItem onSelect={() => actions.markNoRepost(r.share, !r.noRepost)}>{r.noRepost ? text.history.clearMark : text.history.noRepost}</MenuItem>
            </MenuContent>
          </Menu>
        )}
      </span>
    </li>
  );
}
