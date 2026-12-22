import type { BrandId, Share, ShareId } from "../core/shares.ts";
import { dateOf, type LocalMs } from "../core/time.ts";
import { homeView, type BrandState } from "../core/today.ts";
import { EmptyState, Notice, SkeletonList } from "./components.tsx";
import type { Route } from "./route.ts";
import { ShareGroups, type BrandLabel } from "./share-list.tsx";
import { text } from "./text.ts";

type Props = {
  readonly brands: readonly BrandState[] | null;
  readonly shares: readonly Share[];
  readonly now: LocalMs;
  readonly selected: ShareId | null;
  readonly openPanel: (share: ShareId) => void;
  readonly undo: (share: ShareId) => void;
  readonly skipEarlier: () => void;
  readonly reread: () => void;
  readonly brandOf: (brand: BrandId) => BrandLabel;
  readonly go: (r: Route) => void;
};

export function HomePage({ brands, shares, now, selected, openPanel, undo, skipEarlier, reread, brandOf, go }: Props) {
  if (!brands)
    return (
      <div className="page-body">
        <SkeletonList label={text.sharesLoading} />
      </div>
    );
  const view = homeView(shares, brands, dateOf(now));
  const problems = view.problems.map((p) => [brandOf(p.brand).name, p] as const);
  const notice =
    problems.length > 0 ? (
      <Notice tone="danger" action={{ label: text.folder.retry, onClick: reread }} details={problemDetails(problems)}>
        {text.home.problems(problems)}
      </Notice>
    ) : null;
  if (view.total === 0)
    return (
      <>
        {notice && <div className="page-body">{notice}</div>}
        {view.next && view.next.plannedAt.kind === "at" ? (
          <EmptyState
            drawing="whirl-3"
            title={text.today.emptyTitle}
            body={text.today.next(view.next.plannedAt.at, dateOf(now), brandOf(view.next.brand).name)}
            action={{ label: text.today.openCalendar, onClick: () => view.next && go({ kind: "brand", brand: view.next.brand, page: "calendar" }) }}
          />
        ) : (
          <EmptyState drawing="whirl-3" title={text.today.emptyTitle} body={text.home.emptyBody} />
        )}
      </>
    );
  return (
    <div className="today">
      {notice}
      <p className="page-summary">{text.todaySummary(view.total, view.late, view.unscheduled)}</p>
      <ShareGroups groups={view.groups} today={dateOf(now)} selected={selected} openPanel={openPanel} undo={undo} brandOf={brandOf} skipEarlier={skipEarlier} />
    </div>
  );
}

// A rejected package is fixed in the folder, so its lines end with how to do that.
function problemDetails(problems: Parameters<typeof text.home.problemsDetail>[0]): readonly string[] {
  const lines = text.home.problemsDetail(problems);
  return problems.some(([, p]) => p.kind === "rejected") ? [...lines, text.folder.rejectedHelp] : lines;
}
