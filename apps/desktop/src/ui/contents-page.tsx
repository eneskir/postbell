import type { ReactNode } from "react";
import { CONTENT_GROUPS, type ContentRow, type ContentsView, type ContentTag } from "../core/contents.ts";
import { isMarked, isStale, type ContentKey, type Share } from "../core/shares.ts";
import { timeOf, type LocalDate } from "../core/time.ts";
import type { BrandReading } from "./brand-data.ts";
import { Button, EmptyState, SkeletonList, Tag, TextThumb, Thumb, type Tone } from "./components.tsx";
import { folderBlock, RejectedNotice } from "./pages.tsx";
import { assertNever, type Route } from "./route.ts";
import { Preview } from "./share-panel.tsx";
import { text } from "./text.ts";

const TAG_TONE: Readonly<Record<ContentTag["kind"], Tone>> = { late: "danger", "file-missing": "danger", due: "warning", stale: "warning", skipped: "neutral" };

type PageProps = {
  readonly brand: ContentRow["brand"];
  readonly reading: BrandReading | null;
  readonly view: ContentsView;
  // Items on Approval still waiting for a decision.
  readonly pending: number;
  readonly today: LocalDate;
  readonly selected: ContentKey | null;
  readonly thumbUrl: (row: ContentRow) => string | null;
  readonly openPanel: (content: ContentKey) => void;
  readonly go: (r: Route) => void;
  readonly reread: () => void;
  // Opens a new post.
  readonly write: () => void;
};

export function ContentsPage({ brand, reading, view, pending, today, selected, thumbUrl, openPanel, go, reread, write }: PageProps) {
  if (!reading)
    return (
      <div className="page-body">
        <SkeletonList label={text.contents.loading} />
      </div>
    );
  const block = folderBlock(brand, reading, go, reread, write);
  if (block) return block;
  if (view.total === 0)
    return (
      <>
        {reading.rejected.length > 0 && (
          <div className="page-body">
            <RejectedNotice reading={reading} reread={reread} />
          </div>
        )}
        <EmptyState
          drawing="whirl-3"
          title={text.folder.emptyTitle}
          body={text.folder.emptyBody}
          action={{ label: text.post.new, onClick: write }}
          link={
            pending > 0
              ? { label: text.page.goApproval(pending), onClick: () => go({ kind: "brand", brand, page: "approval" }) }
              : { label: text.folder.settings, onClick: () => go({ kind: "brand-settings", brand }) }
          }
        />
      </>
    );
  return (
    <div className="contents">
      <RejectedNotice reading={reading} reread={reread} />
      <div className="page-top">
        <p className="page-summary">{text.contents.summary(view.total, view.groups.today.length)}</p>
        <Button variant="secondary" onClick={write}>
          {text.post.new}
        </Button>
      </div>
      <div className="today-groups">
        {CONTENT_GROUPS.map((g) =>
          view.groups[g].length === 0 ? null : (
            <section key={g} className="share-group" aria-labelledby={`contents-${g}`}>
              <h2 id={`contents-${g}`} className="share-group-label">
                {text.contents.groups[g]} <span className="share-group-count">{view.groups[g].length}</span>
              </h2>
              <ul className="share-list">
                {view.groups[g].map((r) => (
                  <ContentRowView key={r.key} row={r} today={today} url={thumbUrl(r)} selected={r.key === selected} openPanel={openPanel} />
                ))}
              </ul>
            </section>
          ),
        )}
      </div>
    </div>
  );
}

type RowProps = { row: ContentRow; today: LocalDate; url: string | null; selected: boolean; openPanel: (content: ContentKey) => void };

function ContentRowView({ row: r, today, url, selected, openPanel }: RowProps) {
  return (
    <li className={`share-row${r.group === "done" ? " share-row-finished" : ""}${selected ? " share-row-selected" : ""}`}>
      <button type="button" className="share-row-main" data-content={r.key} aria-current={selected ? "true" : undefined} onClick={() => openPanel(r.key)}>
        {r.file ? <Thumb file={r.file} url={url} /> : <TextThumb />}
        <span className="share-title">{r.content.title}</span>
        <span className="content-count">{text.contents.shared(r.done, r.shares.length, r.scheduled)}</span>
        <span className={`content-next${r.next?.status.kind === "late" ? " content-late" : ""}`}>{r.next ? text.contents.next(r.next, today) : text.contents.none}</span>
        <span className="share-status">{r.tag && <ContentTagView tag={r.tag} />}</span>
      </button>
    </li>
  );
}

export type ContentActions = {
  readonly reveal: () => void;
  readonly goTo: (share: Share) => void;
  readonly skipLeft: () => void;
};

type PanelProps = { readonly row: ContentRow; readonly size: number | null; readonly url: string | null; readonly actions: ContentActions; readonly tools: ReactNode };

export function ContentPanel({ row: r, size, url, actions, tools }: PanelProps) {
  const missing = size === null;
  const left = r.next !== null;
  return (
    <>
      <div className="share-head">
        {r.tag && <ContentTagView tag={r.tag} />}
        <h2 className="panel-heading">{r.content.title}</h2>
        {tools}
      </div>
      {r.file && (
        <>
          <Preview file={r.file} url={missing ? null : url} />
          <p className={`share-file${missing ? " share-file-missing" : ""}`}>{text.share.fileLine(r.file, size)}</p>
          {!missing && (
            <Button variant="tertiary" onClick={actions.reveal}>
              {text.share.reveal}
            </Button>
          )}
        </>
      )}
      <hr className="share-divider" />
      <section className="share-step">
        <h3 className="share-step-title">{text.contents.sharesTitle(r.done + r.scheduled, r.shares.length)}</h3>
        <ul className="share-minis">
          {r.shares.map((s) => (
            <li key={s.id} className={`share-mini${isMarked(s) && !isStale(s) ? " share-mini-finished" : ""}`}>
              <span className="share-mini-name">{text.contents.shareLine(s)}</span>
              <span className="share-mini-time">{s.plannedAt.kind === "at" ? text.time(timeOf(s.plannedAt.at)) : text.today.noTime}</span>
              <span className="share-mini-status">{miniTag(s)}</span>
            </li>
          ))}
        </ul>
      </section>
      {r.goTo && (
        <Button variant="primary" onClick={() => r.goTo && actions.goTo(r.goTo)}>
          {r.goTo.status.kind === "late" ? text.contents.goLate(r.goTo.platform) : text.contents.goNext(r.goTo.platform)}
        </Button>
      )}
      {left && (
        <>
          <hr className="share-divider" />
          <div className="share-defer">
            <Button variant="ghost-action" onClick={actions.skipLeft}>
              {text.contents.skipLeft}
            </Button>
            <p className="share-note">{text.contents.skipLeftNote}</p>
          </div>
        </>
      )}
    </>
  );
}

// Only a duration stands in a red label; a count or a word is red text.
function ContentTagView({ tag }: { tag: ContentTag }) {
  if (tag.kind === "late") return <span className="content-late">{text.contents.tag(tag)}</span>;
  return <Tag tone={TAG_TONE[tag.kind]}>{text.contents.tag(tag)}</Tag>;
}

function miniTag(s: Share) {
  switch (s.status.kind) {
    case "late":
      return <span className="content-late">{text.contents.late}</span>;
    case "due":
      return <Tag tone="warning">{text.today.due}</Tag>;
    case "done":
      return <Tag tone="success">{text.contents.done}</Tag>;
    case "skipped":
      return <Tag tone="neutral">{text.today.skipped}</Tag>;
    case "scheduled":
      return isStale(s) ? <Tag tone="warning">{text.today.stale}</Tag> : <Tag tone="success">{text.today.scheduled}</Tag>;
    case "upcoming":
      return null;
    default:
      return assertNever(s.status);
  }
}
