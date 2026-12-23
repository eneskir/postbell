import { useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { allApproved, movedView, type ApprovalRow, type ApprovalView } from "../core/approval.ts";
import { decidable } from "../core/decision-write.ts";
import type { Review } from "../core/packages.ts";
import type { BrandId } from "../core/shares.ts";
import type { LocalDate } from "../core/time.ts";
import type { BrandReading } from "./brand-data.ts";
import { Button, EmptyState, Tag, TextThumb, Thumb } from "./components.tsx";
import { DropLine, MoveBox, MoveMenu, useDayDrag, type MenuAt } from "./move-day.tsx";
import { folderBlock, RejectedNotice } from "./pages.tsx";
import { assertNever, type Route } from "./route.ts";
import { text } from "./text.ts";

type PageProps = {
  readonly brand: BrandId;
  readonly reading: BrandReading | null;
  // Null until the packages load.
  readonly view: ApprovalView | null;
  readonly today: LocalDate;
  readonly thumbUrl: (row: ApprovalRow) => string | null;
  // The open card's package folder.
  readonly selected: string | null;
  // The package folders whose card warns that they repeat a shared post.
  readonly repeated: ReadonlySet<string>;
  readonly openPanel: (dir: string) => void;
  // Moves a row's content to another day, by drag or by the row's menu.
  readonly move: (row: ApprovalRow, day: LocalDate) => Promise<void>;
  // A decision file is being written: no drag starts and the menu's item waits.
  readonly writing: boolean;
  readonly go: (r: Route) => void;
  readonly reread: () => void;
  // Opens a new post.
  readonly write: () => void;
};

export function ApprovalPage({ brand, reading, view, today, thumbUrl, selected, repeated, openPanel, move, writing, go, reread, write }: PageProps) {
  // The moved row is drawn again in its new place; focus follows it there.
  const moveRow = (row: ApprovalRow, day: LocalDate) =>
    void move(row, day).then(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-move-dir="${CSS.escape(row.pkg.dir)}"] .share-row-main`)?.focus()));
  const drag = useDayDrag(today, moveRow);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  // Weeks the designer opened although every item in them is approved.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  if (!reading || !view) return <ApprovalSkeleton />;
  // An empty folder is an empty Onay.
  const block = reading.folder.kind === "empty" ? null : folderBlock(brand, reading, go, reread);
  if (block) return block;
  if (view.total === 0)
    return (
      <>
        {reading.rejected.length > 0 && (
          <div className="page-body">
            <RejectedNotice reading={reading} reread={reread} />
          </div>
        )}
        <EmptyState drawing="whirl-3" title={text.approval.emptyTitle} body={text.approval.emptyBody} action={{ label: text.post.new, onClick: write }} />
      </>
    );
  // While a row is dragged over a day, the weeks count it there.
  const counted = drag.active?.day ? movedView(view, drag.active.key, drag.active.day) : view;
  return (
    <div className="contents">
      <RejectedNotice reading={reading} reread={reread} />
      <div className="page-top">
        <p className="page-summary">{text.approval.summary(view.total, view.tally.pending, view.tally.revision)}</p>
        <Button variant="secondary" onClick={write}>
          {text.post.new}
        </Button>
      </div>
      <div className="today-groups" data-moving={drag.active ? true : undefined}>
        {view.weeks.map((w) => {
          const c = counted.weeks.find((x) => x.start === w.start) ?? w;
          const foldable = allApproved(w) && !w.rows.some((r) => r.pkg.dir === selected);
          const folded = foldable && !unfolded.has(w.start);
          const toggle = () => setUnfolded((s) => (s.has(w.start) ? new Set([...s].filter((x) => x !== w.start)) : new Set([...s, w.start])));
          return (
          <section key={w.start} aria-labelledby={`approval-${w.start}`}>
            <div className="week-label">
              <div className="week-label-main">
                <h2 id={`approval-${w.start}`} className="week-label-name">
                  {text.approval.week(w.start, w.offset, today)}
                </h2>
                <span className="week-label-tally">{text.approval.tally(c.tally)}</span>
                {foldable && (
                  <button type="button" className="share-group-action" aria-expanded={!folded} aria-controls={`approval-rows-${w.start}`} onClick={toggle}>
                    {folded ? text.approval.showWeek : text.approval.hideWeek}
                  </button>
                )}
              </div>
              {text.approval.mix(c.mix) && <p className="week-label-mix">{text.approval.mix(c.mix)}</p>}
            </div>
            <ul className="share-list" id={`approval-rows-${w.start}`} hidden={folded}>
              {w.rows.map((r) => {
                const movable = decidable(r.pkg) !== null;
                const dragging = drag.active?.key === r.pkg.dir;
                return (
                  <ApprovalRowView
                    key={r.pkg.dir}
                    row={r}
                    url={thumbUrl(r)}
                    selected={r.pkg.dir === selected}
                    repeated={repeated.has(r.pkg.dir)}
                    dragging={dragging}
                    lit={menu?.row.pkg.dir === r.pkg.dir}
                    openPanel={openPanel}
                    onPointerDown={movable && !writing ? drag.start(r, r.pkg.dir, r.day) : undefined}
                    openMenu={movable ? (x, y) => setMenu({ row: r, x, y }) : undefined}
                  />
                );
              })}
            </ul>
          </section>
          );
        })}
      </div>
      <DropLine drag={drag.active} moved={counted} />
      <MoveBox drag={drag.active} />
      <MoveMenu at={menu} view={view} today={today} ready={!writing} close={() => setMenu(null)} pick={moveRow} />
    </div>
  );
}

type RowProps = {
  readonly row: ApprovalRow;
  readonly url: string | null;
  readonly selected: boolean;
  readonly repeated: boolean;
  readonly dragging: boolean;
  // This row's menu is open.
  readonly lit: boolean;
  readonly openPanel: (dir: string) => void;
  readonly onPointerDown: ((e: PointerEvent<HTMLElement>) => void) | undefined;
  readonly openMenu: ((x: number, y: number) => void) | undefined;
};

function ApprovalRowView({ row: r, url, selected, repeated, dragging, lit, openPanel, onPointerDown, openMenu }: RowProps) {
  const { content, review } = r.pkg;
  // Under the title when no pointer places it.
  const underTitle = (li: HTMLElement) => {
    const box = li.getBoundingClientRect();
    openMenu?.(li.querySelector(".share-title")?.getBoundingClientRect().left ?? box.left, box.bottom);
  };
  const onContextMenu = (e: MouseEvent<HTMLLIElement>) => {
    if (!openMenu) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    if (e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom) openMenu(e.clientX, e.clientY);
    else underTitle(e.currentTarget);
  };
  // Prevented here, the menu key and Shift+F10 fire no contextmenu of their own.
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!openMenu || !(e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) return;
    e.preventDefault();
    const li = e.currentTarget.closest("li");
    if (li) underTitle(li);
  };
  return (
    <li
      className={`share-row${review.kind === "approved" ? " approval-row-done" : ""}${selected || lit ? " share-row-selected" : ""}${selected ? " approval-row-selected" : ""}`}
      data-move-day={r.day}
      data-move-dir={r.pkg.dir}
      data-dragging={dragging || undefined}
      onContextMenu={onContextMenu}
    >
      <button type="button" className="share-row-main" aria-current={selected ? "true" : undefined} onClick={() => openPanel(r.pkg.dir)} onPointerDown={onPointerDown} onKeyDown={onKeyDown}>
        <span className="approval-day">{text.calendar.day(r.day)}</span>
        {r.file ? <Thumb file={r.file} url={url} /> : <TextThumb />}
        <span className="share-title">{content.title}</span>
        <span className="approval-rights">{content.rights && text.approval.rights[content.rights]}</span>
        <span className="approval-risk">
          {content.risk !== null && <span>{text.approval.risk}</span>}
          {repeated && <span>{text.approval.repeat}</span>}
        </span>
        <span className="approval-status">
          <Status review={review} />
        </span>
      </button>
    </li>
  );
}

// A tag only for the designer's two exceptions; a package that changed or could not be checked is a warning in plain text.
function Status({ review }: { review: Review }) {
  const word = text.approval.status[review.kind];
  switch (review.kind) {
    case "revision":
      return <Tag tone="warning">{word}</Tag>;
    case "held":
      return <Tag tone="neutral">{word}</Tag>;
    case "changed":
    case "unchecked":
      return <span className="approval-status-text approval-status-warning">{word}</span>;
    case "pending":
      return <span className="approval-status-text approval-status-pending">{word}</span>;
    case "approved":
      return <span className="approval-status-text">{word}</span>;
    default:
      return assertNever(review);
  }
}

// Two weeks of rows, the bars' widths from the Figma frame `approval/V1 · loading`.
const TITLES = [
  ["--skeleton-text-2", "--skeleton-text-3", "--skeleton-text-1", "--skeleton-text-4", "--skeleton-text-5", "--skeleton-text-6", "--skeleton-text-2", "--skeleton-text-3", "--skeleton-text-5"],
  ["--skeleton-text-2", "--skeleton-text-3", "--skeleton-text-1", "--skeleton-text-4", "--skeleton-text-5"],
] as const;
const bar = (width: string) => <span className="skeleton" style={{ width: `var(${width})` }} />;

function ApprovalSkeleton() {
  return (
    <div className="page-body">
      <div className="skeleton-block" role="status" aria-busy="true">
        <p className="page-summary">{text.approval.loading}</p>
        <div className="skeleton-list" aria-hidden="true">
          {TITLES.map((titles, g) => (
            <div key={g}>
              <div className="week-label">
                <div className="week-label-main">
                  {bar("--skeleton-week-name")}
                  <span className="skeleton-spacer" />
                  {bar("--skeleton-week-tally")}
                </div>
                <div className="week-label-mix">{bar("--skeleton-week-mix")}</div>
              </div>
              {titles.map((t, i) => (
                <div key={i} className="skeleton-row">
                  {bar("--skeleton-day")}
                  <span className="skeleton skeleton-thumb" />
                  {bar(t)}
                  <span className="skeleton-spacer" />
                  {bar("--skeleton-rights")}
                  {bar("--skeleton-standing")}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
