import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { waitingIn } from "../core/approval.ts";
import { weekStart, weekView } from "../core/calendar.ts";
import { sessionView } from "../core/session.ts";
import { decidable } from "../core/decision-write.ts";
import type { ReviewedPackage } from "../core/packages.ts";
import { contentKeyOf, isMarked, isStale, plannedDate, type BrandId, type ContentId, type ContentKey, type Share, type ShareId } from "../core/shares.ts";
import { timeOf, type LocalDate, type LocalMs } from "../core/time.ts";
import type { BrandReading } from "./brand-data.ts";
import { Button, EmptyState } from "./components.tsx";
import { MoveBox, useDayDrag } from "./move-day.tsx";
import { folderBlock, RejectedNotice } from "./pages.tsx";
import type { Route } from "./route.ts";
import { text } from "./text.ts";

type Props = {
  readonly brand: BrandId;
  readonly reading: BrandReading | null;
  readonly shares: readonly Share[];
  readonly packages: readonly ReviewedPackage[];
  readonly today: LocalDate;
  readonly now: LocalMs;
  readonly selected: ShareId | null;
  // With the panel open the columns narrow and cards drop to their short form.
  readonly compact: boolean;
  readonly openPanel: (share: ShareId) => void;
  // Null while a decision is being written.
  readonly move: ((share: Share, day: LocalDate) => void) | null;
  // The day files are dragged over.
  readonly dropDay: LocalDate | null;
  // Opens a new post, on the day given.
  readonly write: (day: LocalDate | null) => void;
  // Starts the weekly session with the days shown.
  readonly startSession: (days: readonly LocalDate[]) => void;
  readonly go: (r: Route) => void;
  readonly reread: () => void;
};

const SKELETON_DAYS = 5;
const SKELETON_CARDS = 3;

export function CalendarPage({ brand, reading, shares, packages, today, now, selected, compact, openPanel, move, dropDay, write, startSession, go, reread }: Props) {
  const [weeks, setWeeks] = useState(0);
  const drag = useDayDrag(today, (s: Share, day) => move?.(s, day));
  const block = reading && folderBlock(brand, reading, go, reread, () => write(null));
  if (block) return block;
  const view = weekView(shares, brand, weekStart(today, weeks));
  const loading = reading === null;
  const empty = !loading && view.total === 0;
  const days = view.days.map((d) => d.date);
  const schedulable = !loading && sessionView(shares, { brand, days, later: [] }, now).waiting > 0;
  const waiting = loading ? 0 : waitingIn(packages, brand, days);
  // A content moves with all its platforms, so one already shared or skipped on any platform stays on its day.
  const settled = new Set<ContentKey>(shares.filter((s) => s.status.kind === "done" || s.status.kind === "skipped").map(keyOf));
  // The new day goes into the decision file, which an old package version does not have.
  const movable = new Set<ContentKey>(packages.filter((p) => decidable(p)).map((p) => contentKeyOf(p.brand, p.content.id as ContentId)));
  return (
    <div className={`calendar${compact ? " calendar-compact" : ""}`}>
      {reading && <RejectedNotice reading={reading} reread={reread} />}
      {!empty && (
        <p className="page-summary" role={loading ? "status" : undefined}>
          {loading ? text.calendar.loading : text.calendar.summary(view.total, view.finished)}
        </p>
      )}
      {waiting > 0 && (
        <p className="page-summary">
          {text.calendar.waiting(waiting)}{" "}
          <button type="button" className="inline-action" onClick={() => go({ kind: "brand", brand, page: "approval" })}>
            {text.page.goApproval()}
          </button>
        </p>
      )}
      <div className="calendar-bar">
        <h2 className="calendar-range">{text.calendar.range(view.days[0]!.date, view.days[6]!.date)}</h2>
        <div className="calendar-nav">
          <Button variant="tertiary" label={text.calendar.previous} onClick={() => setWeeks((w) => w - 1)}>
            ‹
          </Button>
          <Button variant="tertiary" onClick={() => setWeeks(0)}>
            {text.calendar.thisWeek}
          </Button>
          <Button variant="tertiary" label={text.calendar.next} onClick={() => setWeeks((w) => w + 1)}>
            ›
          </Button>
          {schedulable && (
            <Button variant="secondary" onClick={() => startSession(days)}>
              {text.session.start}
            </Button>
          )}
          <Button variant="secondary" onClick={() => write(null)}>
            {text.post.new}
          </Button>
        </div>
      </div>
      <div className="calendar-head" aria-hidden={empty || undefined}>
        {view.days.map((d) => (
          <span key={d.date} className={`calendar-day${d.date === today ? " calendar-day-today" : ""}`}>
            {text.calendar.day(d.date)}
            {d.date === today && !compact && ` · ${text.calendar.today}`}
          </span>
        ))}
      </div>
      {empty ? (
        <EmptyState drawing="spiral-4" title={text.calendar.emptyTitle} body={text.calendar.emptyBody} />
      ) : (
        <div className="calendar-grid" onKeyDown={moveFocus} aria-busy={loading || undefined}>
          {view.days.map((d, day) => (
            <section
              key={d.date}
              className={`calendar-column${d.date === today ? " calendar-column-today" : ""}`}
              data-move-day={d.date}
              data-drop={drag.active?.day === d.date || dropDay === d.date || undefined}
              aria-label={text.calendar.day(d.date)}
            >
              {loading
                ? day < SKELETON_DAYS && Array.from({ length: SKELETON_CARDS }, (_, i) => <span key={i} className="chip chip-skeleton" />)
                : d.shares.map((s, i) => (
                    <Chip
                      key={s.id}
                      share={s}
                      day={day}
                      index={i}
                      compact={compact}
                      selected={s.id === selected}
                      dragging={drag.active?.key === keyOf(s)}
                      openPanel={openPanel}
                      onPointerDown={move && movable.has(keyOf(s)) && !settled.has(keyOf(s)) ? drag.start(s, keyOf(s), plannedDate(s)) : undefined}
                    />
                  ))}
              {!loading && d.date >= today && (
                <button type="button" className="calendar-add" aria-label={text.post.newOn(d.date)} title={text.post.newOn(d.date)} onClick={() => write(d.date)}>
                  +
                </button>
              )}
            </section>
          ))}
        </div>
      )}
      <MoveBox drag={drag.active} />
    </div>
  );
}

const keyOf = (s: Share): ContentKey => contentKeyOf(s.brand, s.content.id as ContentId);

type ChipProps = {
  share: Share;
  day: number;
  index: number;
  compact: boolean;
  selected: boolean;
  dragging: boolean;
  openPanel: (id: ShareId) => void;
  onPointerDown: ((e: PointerEvent<HTMLElement>) => void) | undefined;
};

function Chip({ share: s, day, index, compact, selected, dragging, openPanel, onPointerDown }: ChipProps) {
  const st = s.status.kind;
  const stale = isStale(s);
  const status = st === "upcoming" ? null : text.calendar.status[stale ? "stale" : st];
  const time = s.plannedAt.kind === "at" ? text.time(timeOf(s.plannedAt.at)) : text.calendar.noTime;
  const tone = stale ? " chip-due" : st === "late" || st === "due" ? ` chip-${st}` : isMarked(s) ? " chip-finished" : "";
  // The short card has no room beside the time: its status word takes the title's line.
  const swapped = compact && status !== null;
  return (
    <button
      type="button"
      className={`chip${tone}${selected ? " chip-selected" : ""}`}
      data-share={s.id}
      data-day={day}
      data-index={index}
      data-dragging={dragging || undefined}
      aria-current={selected ? "true" : undefined}
      aria-label={[time, text.formats[s.platform], s.content.title, status].filter(Boolean).join(", ")}
      onClick={() => openPanel(s.id)}
      onPointerDown={onPointerDown}
    >
      {/* The status goes under the time as a whole when the two do not fit on one line. */}
      <span className="chip-meta">
        <span>{time}</span>
        {!compact && status && <span>{status}</span>}
      </span>
      {/* A day's column is too narrow for «Instagram Reels» at the smallest window: every card takes the short name. */}
      <span className="chip-platform">{text.shortFormats[s.platform]}</span>
      <span className={swapped ? "chip-status" : "chip-title"}>{swapped ? status : s.content.title}</span>
    </button>
  );
}

// Arrow keys move between cards: up and down within a day, left and right to the nearest card of the next day that has any.
function moveFocus(e: KeyboardEvent<HTMLDivElement>) {
  const from = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>(".chip[data-day]") : null;
  if (!from) return;
  const day = Number(from.dataset.day);
  const index = Number(from.dataset.index);
  const card = (d: number, i: number) => e.currentTarget.querySelector<HTMLElement>(`.chip[data-day="${d}"][data-index="${i}"]`);
  const count = (d: number) => e.currentTarget.querySelectorAll(`.chip[data-day="${d}"]`).length;
  let to: HTMLElement | null = null;
  if (e.key === "ArrowUp") to = card(day, index - 1);
  else if (e.key === "ArrowDown") to = card(day, index + 1);
  else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const step = e.key === "ArrowLeft" ? -1 : 1;
    for (let d = day + step; d >= 0 && d < 7 && !to; d += step) {
      const n = count(d);
      if (n) to = card(d, Math.min(index, n - 1));
    }
  } else return;
  e.preventDefault();
  to?.focus();
}
