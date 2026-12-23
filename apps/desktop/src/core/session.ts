import { canSchedule } from "./panel-steps.ts";
import { FORMATS, isMarked, isStale, networkOf, outBy, plannedDate, type BrandId, type Share, type ShareId } from "./shares.ts";
import type { LocalDate, LocalMs } from "./time.ts";

// The weekly session: a brand's posts of one week, given to the platforms' own schedulers one after another.
export type Session = {
  readonly brand: BrandId;
  readonly days: readonly LocalDate[];
  // Put off with «Later», in that order.
  readonly later: readonly ShareId[];
};

export type SessionView = {
  readonly current: Share | null;
  // Waiting, the current one included.
  readonly waiting: number;
  // Of these the platforms already hold `done`.
  readonly total: number;
  readonly done: number;
  // Posts of the week still ahead that the session passes over: Bluesky, which has no scheduler, those with a file missing
  // and those whose account is not in Postbell.
  readonly left: readonly Share[];
};

const timeKey = (s: Share): number => (s.plannedAt.kind === "at" ? s.plannedAt.at : outBy(s.plannedAt));
const byTime = (a: Share, b: Share) => timeKey(a) - timeKey(b) || a.content.id.localeCompare(b.content.id) || FORMATS.indexOf(a.platform) - FORMATS.indexOf(b.platform);
// One account's posts come together, so each platform is opened and signed in to once. The accounts' order comes from the
// whole week, so it stays the same while posts leave the queue.
const placeOf = (s: Share): string => s.account?.id ?? networkOf(s.platform);

const fits = (s: Share, now: LocalMs): boolean => s.account !== null && canSchedule(s, now);

export function sessionView(shares: readonly Share[], { brand, days, later }: Session, now: LocalMs): SessionView {
  const week = shares.filter((s) => s.brand === brand && days.includes(plannedDate(s))).sort(byTime);
  const waiting = week.filter((s) => fits(s, now) || (isStale(s) && now < outBy(s.plannedAt)));
  const places = [...new Set(week.map(placeOf))];
  const putOff = (s: Share) => later.indexOf(s.id);
  const queue = waiting.sort((a, b) => putOff(a) - putOff(b) || places.indexOf(placeOf(a)) - places.indexOf(placeOf(b)) || byTime(a, b));
  const done = week.filter((s) => s.status.kind === "scheduled" && !isStale(s)).length;
  const left = week.filter((s) => !isMarked(s) && !fits(s, now) && now < outBy(s.plannedAt));
  return { current: queue[0] ?? null, waiting: queue.length, total: queue.length + done, done, left };
}

// Puts the current post behind the others; put off again, it goes to the end again.
export const putOff = (s: Session, id: ShareId): Session => ({ ...s, later: [...s.later.filter((x) => x !== id), id] });
