import { useEffect, useRef, type ReactNode } from "react";
import { isMarked, isStale, plannedDate, type BrandId, type Share, type ShareId, type TodayGroups } from "../core/shares.ts";
import type { LocalDate } from "../core/time.ts";
import { lateBefore, rowTagOf, rowTimeOf, type RowTag } from "../core/today.ts";
import { stickers, type StickerName } from "./assets.gen.ts";
import { Tag } from "./components.tsx";
import { assertNever } from "./route.ts";
import { text } from "./text.ts";

export type BrandLabel = { readonly name: string; readonly sticker: StickerName };

type Props = {
  readonly groups: TodayGroups;
  readonly today: LocalDate;
  readonly selected: ShareId | null;
  readonly openPanel: (share: ShareId) => void;
  readonly undo: (share: ShareId) => void;
  readonly brandOf?: (brand: BrandId) => BrandLabel;
  // Skips the late shares planned before today; shown on the Late group when there are some.
  readonly skipEarlier: () => void;
};

const GROUPS: readonly (keyof TodayGroups)[] = ["late", "upcoming", "unscheduled", "finished"];

export function ShareGroups({ groups, today, selected, openPanel, undo, brandOf, skipEarlier }: Props) {
  const focusAfter = useRef<ShareId | null>(null);
  useEffect(() => {
    const id = focusAfter.current;
    if (id === null) return;
    focusAfter.current = null;
    document.querySelector<HTMLElement>(`[data-share="${CSS.escape(id)}"]`)?.focus();
  });
  const undoAndFocus = (id: ShareId) => {
    focusAfter.current = id;
    undo(id);
  };
  const earlier = lateBefore(groups, today).length > 0;
  // A share from another day (late, or changed after it was scheduled) shows its day before the time, so every row's
  // time cell widens to keep the columns.
  const otherDay = earlier || groups.upcoming.some((s) => isStale(s) && plannedDate(s) !== today);
  return (
    <div className="today-groups" data-days={otherDay ? "" : undefined}>
      {GROUPS.map((g) =>
        groups[g].length === 0 ? null : (
          <section key={g} className="share-group" aria-labelledby={`today-${g}`}>
            <div className="share-group-label">
              <h2 id={`today-${g}`} className="share-group-name">
                {text.today.groups[g]} <span className="share-group-count">{groups[g].length}</span>
              </h2>
              {g === "late" && earlier && (
                <button type="button" className="share-group-action" onClick={skipEarlier}>
                  {text.today.skipEarlier}
                </button>
              )}
            </div>
            <ul className="share-list">
              {groups[g].map((s) => (
                <ShareRow key={s.id} share={s} today={today} brand={brandOf?.(s.brand)} selected={s.id === selected} openPanel={openPanel} undo={undoAndFocus} />
              ))}
            </ul>
          </section>
        ),
      )}
    </div>
  );
}

function rowTime(s: Share, today: LocalDate): string {
  if ((s.status.kind === "late" && plannedDate(s) < today) || (isStale(s) && plannedDate(s) !== today)) return text.contents.next(s, today);
  const t = rowTimeOf(s);
  return t === null ? text.today.noTime : text.time(t);
}

function statusTag(t: RowTag | null): ReactNode {
  if (t === null) return null;
  switch (t.kind) {
    case "file-missing":
      return <Tag tone="danger">{text.today.fileMissing}</Tag>;
    case "late":
      return <Tag tone="danger">{text.delay(t.lateByMin)}</Tag>;
    case "due":
      return <Tag tone="warning">{text.today.due}</Tag>;
    case "skipped":
      return <Tag tone="neutral">{text.today.skipped}</Tag>;
    case "scheduled":
      return <Tag tone="success">{text.today.scheduled}</Tag>;
    case "stale":
      return <Tag tone="warning">{text.today.stale}</Tag>;
    default:
      return assertNever(t);
  }
}

type RowProps = { share: Share; today: LocalDate; brand: BrandLabel | undefined; selected: boolean; openPanel: (id: ShareId) => void; undo: (id: ShareId) => void };

function ShareRow({ share: s, today, brand, selected, openPanel, undo }: RowProps) {
  const done = s.status.kind === "done" || s.status.kind === "scheduled";
  const finished = isMarked(s) && !isStale(s);
  const format = text.formats[s.platform];
  return (
    <li className={`share-row${finished ? " share-row-finished" : ""}${selected ? " share-row-selected" : ""}`}>
      <button type="button" className="share-row-main" data-share={s.id} aria-current={selected ? "true" : undefined} onClick={() => openPanel(s.id)}>
        <span className="share-time">{rowTime(s, today)}</span>
        <span className="share-platform">{format}</span>
        {brand && (
          <span className="share-brand">
            <img className="share-brand-sticker" src={stickers[brand.sticker]} alt="" />
            <span className="share-brand-name">{brand.name}</span>
          </span>
        )}
        <span className="share-title">{s.content.title}</span>
        <span className="share-status">{statusTag(rowTagOf(s))}</span>
      </button>
      {done && (
        <button type="button" className="share-undo" aria-label={text.today.undoLabel(s.content.title, format)} onClick={() => undo(s.id)}>
          {text.today.undo}
        </button>
      )}
    </li>
  );
}
