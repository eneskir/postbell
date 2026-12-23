import type { SetupStep } from "../core/accounts.ts";
import type { BrandId, Share, ShareId } from "../core/shares.ts";
import { dateOf, type LocalMs } from "../core/time.ts";
import { todayView } from "../core/today.ts";
import type { BrandReading } from "./brand-data.ts";
import { Button, EmptyState, Notice, SkeletonList } from "./components.tsx";
import { folderBlock, RejectedNotice } from "./pages.tsx";
import type { Route } from "./route.ts";
import { ShareGroups } from "./share-list.tsx";
import { text } from "./text.ts";

type Props = {
  readonly brand: BrandId;
  readonly reading: BrandReading | null;
  readonly setup: SetupStep | null;
  readonly shares: readonly Share[];
  readonly now: LocalMs;
  readonly selected: ShareId | null;
  readonly openPanel: (share: ShareId) => void;
  readonly undo: (share: ShareId) => void;
  readonly skipEarlier: () => void;
  readonly go: (r: Route) => void;
  readonly reread: () => void;
  // Opens a new post.
  readonly write: () => void;
};

export function TodayPage({ brand, reading, setup, shares, now, selected, openPanel, undo, skipEarlier, go, reread, write }: Props) {
  if (!reading)
    return (
      <div className="page-body">
        <SkeletonList label={text.sharesLoading} />
      </div>
    );
  const block = folderBlock(brand, reading, go, reread, write);
  if (block) return block;
  const today = dateOf(now);
  const view = todayView(shares, brand, today);
  const rejected = <RejectedNotice reading={reading} reread={reread} />;
  if (view.total === 0)
    return (
      <>
        {(reading.rejected.length > 0 || setup) && (
          <div className="page-body">
            {rejected}
            {/* Only on an empty day: beside a list, each post's panel says what its account needs. */}
            {setup && (
              <Notice
                tone="neutral"
                action={{
                  label: text.today.setupAction[setup],
                  onClick: () => go(setup === "add-account" ? { kind: "brand", brand, page: "accounts" } : { kind: "brand-settings", brand }),
                }}
              >
                {text.today.setupNotice}
              </Notice>
            )}
          </div>
        )}
        <EmptyState
          drawing="spiral-1"
          title={text.today.emptyTitle}
          body={
            view.next !== null
              ? text.today.next(view.next, today)
              : view.later
                ? text.today.later(view.later)
                : text.today.noNext
          }
          action={{ label: text.today.openCalendar, onClick: () => go({ kind: "brand", brand, page: "calendar" }) }}
          link={{ label: text.post.new, onClick: write }}
        />
      </>
    );
  return (
    <div className="today">
      {rejected}
      <div className="page-top">
        <p className="page-summary">{text.todaySummary(view.total, view.late, view.unscheduled)}</p>
        <Button variant="secondary" onClick={write}>
          {text.post.new}
        </Button>
      </div>
      <ShareGroups groups={view.groups} today={today} selected={selected} openPanel={openPanel} undo={undo} skipEarlier={skipEarlier} />
    </div>
  );
}
