import type { ApprovalRow, ApprovalView } from "../core/approval.ts";
import type { Review } from "../core/packages.ts";
import type { BrandId } from "../core/shares.ts";
import type { LocalDate } from "../core/time.ts";
import type { BrandReading } from "./brand-data.ts";
import { EmptyState, Tag, Thumb } from "./components.tsx";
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
  readonly openPanel: (dir: string) => void;
  readonly go: (r: Route) => void;
  readonly reread: () => void;
};

export function ApprovalPage({ brand, reading, view, today, thumbUrl, selected, openPanel, go, reread }: PageProps) {
  if (!reading || !view) return <ApprovalSkeleton />;
  // An empty folder is an empty Onay: the next step is the producer's, so it offers no button.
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
        <EmptyState drawing="whirl-3" title={text.approval.emptyTitle} body={text.approval.emptyBody} />
      </>
    );
  return (
    <div className="contents">
      <RejectedNotice reading={reading} reread={reread} />
      <p className="page-summary">{text.approval.summary(view.total, view.tally.pending, view.tally.revision)}</p>
      <div className="today-groups">
        {view.weeks.map((w) => (
          <section key={w.start} aria-labelledby={`approval-${w.start}`}>
            <div className="week-label">
              <div className="week-label-main">
                <h2 id={`approval-${w.start}`} className="week-label-name">
                  {text.approval.week(w.start, w.offset, today)}
                </h2>
                <span className="week-label-tally">{text.approval.tally(w.tally)}</span>
              </div>
              {text.approval.mix(w.mix) && <p className="week-label-mix">{text.approval.mix(w.mix)}</p>}
            </div>
            <ul className="share-list">
              {w.rows.map((r) => (
                <ApprovalRowView key={r.pkg.dir} row={r} url={thumbUrl(r)} selected={r.pkg.dir === selected} openPanel={openPanel} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

type RowProps = { row: ApprovalRow; url: string | null; selected: boolean; openPanel: (dir: string) => void };

function ApprovalRowView({ row: r, url, selected, openPanel }: RowProps) {
  const { content, review } = r.pkg;
  return (
    <li className={`share-row${review.kind === "approved" ? " approval-row-done" : ""}${selected ? " share-row-selected approval-row-selected" : ""}`}>
      <button type="button" className="share-row-main" aria-current={selected ? "true" : undefined} onClick={() => openPanel(r.pkg.dir)}>
        <span className="approval-day">{text.calendar.day(r.day)}</span>
        <Thumb file={r.file} url={url} />
        <span className="share-title">{content.title}</span>
        <span className="approval-rights">{content.rights && text.approval.rights[content.rights]}</span>
        <span className="approval-risk">{content.risk !== null && text.approval.risk}</span>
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
    case "approved":
    case "pending":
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
