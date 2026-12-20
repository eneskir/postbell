import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { moveDays, type ApprovalRow, type ApprovalView } from "../core/approval.ts";
import type { LocalDate } from "../core/time.ts";
import { swallowNextClick } from "./sidebar-drag.tsx";
import { text } from "./text.ts";

const THRESHOLD = 4;
// The box sits below and right of the pointer, clear of the cursor.
const BOX_OFFSET = { x: 12, y: 16 };
const MENU_OFFSET = 4;
const WEEK = 7;

export type DayDrag = {
  // What moves: a package folder on the Approval page, a content on the Calendar.
  readonly key: string;
  // The day under the pointer, if it can take the content; else null.
  readonly day: LocalDate | null;
  readonly x: number;
  readonly y: number;
};

// A pointer drag onto anything marked with a day: the drop moves the content to that day. A day before today, or the
// content's own day, takes no drop.
export function useDayDrag<T>(today: LocalDate, drop: (item: T, day: LocalDate) => void) {
  const [active, setActive] = useState<DayDrag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const start = (item: T, key: string, from: LocalDate) => (e: ReactPointerEvent<HTMLElement>) => {
      stop.current?.();
      if (e.button !== 0) return;
      const origin = { x: e.clientX, y: e.clientY };
      let current: DayDrag | null = null;
      let cancelled = false;
      const move = (ev: PointerEvent) => {
        if (cancelled || (!current && Math.hypot(ev.clientX - origin.x, ev.clientY - origin.y) < THRESHOLD)) return;
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-move-day]")?.dataset.moveDay as LocalDate | undefined;
        const day = over !== undefined && over >= today && over !== from ? over : null;
        current = { key, day, x: ev.clientX, y: ev.clientY };
        setActive(current);
      };
      const end = (commit: boolean) => {
        const day = current?.day ?? null;
        current = null;
        setActive(null);
        if (commit && day !== null) drop(item, day);
      };
      const up = () => {
        const dragged = current !== null || cancelled;
        stop.current?.();
        if (!dragged) return;
        swallowNextClick();
        end(!cancelled);
      };
      const cancel = () => {
        stop.current?.();
        end(false);
      };
      const onKey = (ev: globalThis.KeyboardEvent) => {
        if (ev.key !== "Escape" || !current) return;
        ev.preventDefault();
        ev.stopPropagation();
        cancelled = true;
        end(false);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
      window.addEventListener("keydown", onKey, true);
      stop.current = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        window.removeEventListener("keydown", onKey, true);
        stop.current = null;
      };
    };

  return { active, start };
}

// Fixed at the end of body, beside the pointer.
export function MoveBox({ drag }: { drag: DayDrag | null }) {
  if (!drag?.day) return null;
  return createPortal(
    <div className="tip move-box" style={{ left: drag.x + BOX_OFFSET.x, top: drag.y + BOX_OFFSET.y }} aria-hidden="true">
      {text.approval.move.to(drag.day)}
    </div>,
    document.body,
  );
}

// A line where the dragged row will stand after the drop: under the row before it in the moved list, or else over the
// row after it. A day's rows keep their own order, so the drop can land above the row the pointer is on.
export function DropLine({ drag, moved }: { drag: DayDrag | null; moved: ApprovalView }) {
  if (!drag?.day) return null;
  const rows = moved.weeks.find((w) => w.rows.some((r) => r.pkg.dir === drag.key))?.rows ?? [];
  const at = rows.findIndex((r) => r.pkg.dir === drag.key);
  const near = (r: ApprovalRow | undefined) => (r ? document.querySelector<HTMLElement>(`[data-move-dir="${CSS.escape(r.pkg.dir)}"]`)?.getBoundingClientRect() : undefined);
  const before = near(rows[at - 1]);
  const box = before ?? near(rows[at + 1]);
  if (!box) return null;
  return createPortal(<div className="nav-drop-line" style={{ left: box.left, top: (before ? box.bottom : box.top) - 1, width: box.width }} aria-hidden="true" />, document.body);
}

export type MenuAt ={ readonly row: ApprovalRow; readonly x: number; readonly y: number };

type MenuProps = {
  readonly at: MenuAt | null;
  readonly view: ApprovalView;
  readonly today: LocalDate;
  // False while a decision file is written: the menu still opens, but its item waits.
  readonly ready: boolean;
  readonly close: () => void;
  readonly pick: (row: ApprovalRow, day: LocalDate) => void;
};

// The row's menu: «Move to another day…» opens a grid of the weeks the list shows.
export function MoveMenu({ at, view, today, ready, close, pick }: MenuProps) {
  if (!at) return null;
  const days = moveDays(view, today, at.row.day);
  const focusRow = (e: Event) => {
    e.preventDefault();
    document.querySelector<HTMLElement>(`[data-move-dir="${CSS.escape(at.row.pkg.dir)}"] .share-row-main`)?.focus();
  };
  return (
    <DropdownMenu.Root key={`${at.row.pkg.dir}:${at.x}:${at.y}`} open onOpenChange={(open) => !open && close()}>
      <DropdownMenu.Trigger asChild>
        <span className="move-anchor" style={{ left: at.x, top: at.y }} aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu" side="bottom" align="start" sideOffset={MENU_OFFSET} onCloseAutoFocus={focusRow}>
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger className="menu-item" disabled={!ready}>
              <span className="menu-label">{text.approval.move.menu}</span>
            </DropdownMenu.SubTrigger>
            <DropdownMenu.Portal>
              <DropdownMenu.SubContent className="menu move-grid" sideOffset={MENU_OFFSET}>
                <p className="move-grid-title">{text.approval.move.months(days[0]!.day, days.at(-1)!.day)}</p>
                <div className="move-grid-days" onKeyDownCapture={gridKeys}>
                  {text.approval.move.weekdays.map((w) => (
                    <span key={w} className="move-grid-weekday" aria-hidden="true">
                      {w}
                    </span>
                  ))}
                  {days.map((d, i) => (
                    <DropdownMenu.Item
                      key={d.day}
                      className="move-grid-day"
                      data-index={i}
                      disabled={!d.open}
                      aria-label={text.approval.move.day(d.day, d.current)}
                      onSelect={() => pick(at.row, d.day)}
                    >
                      {Number(d.day.slice(8))}
                    </DropdownMenu.Item>
                  ))}
                </div>
              </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
          </DropdownMenu.Sub>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

// The menu moves through its items in a line; the grid moves by day sideways and by week up and down, past the days it
// cannot pick. It listens before the items, whose own handler would move in a line. A left arrow on the first column
// falls through to the menu, which closes the grid.
function gridKeys(e: KeyboardEvent<HTMLDivElement>) {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -WEEK, ArrowDown: WEEK }[e.key];
  const from = Number((document.activeElement as HTMLElement | null)?.dataset.index);
  if (step === undefined || Number.isNaN(from)) return;
  if (e.key === "ArrowLeft" && from % WEEK === 0) return;
  e.preventDefault();
  e.stopPropagation();
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>(".move-grid-day")];
  const sideways = Math.abs(step) === 1;
  for (let i = from + step; i >= 0 && i < items.length; i += step) {
    if (sideways && Math.floor(i / WEEK) !== Math.floor(from / WEEK)) return;
    const item = items[i]!;
    if (!item.hasAttribute("data-disabled")) return item.focus();
  }
}
