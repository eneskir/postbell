import { FORMATS, plannedDate, type BrandId, type Share, type ShareId } from "./shares.ts";
import type { Settings } from "./settings.ts";
import { at as atTime, MINUTE, type LocalDate, type LocalMs } from "./time.ts";

export type NotifySettings = Pick<Settings, "notifyOnTime" | "reminderInterval">;
export type MorningSettings = Pick<Settings, "notifyOnTime" | "morningNotice" | "morningTime">;

export type AlarmKind = "due" | "reminder";

export type Alarm = {
  readonly id: string;
  readonly at: LocalMs;
  readonly kind: AlarmKind;
  readonly share: ShareId;
  readonly brand: BrandId;
  readonly lateByMin: number;
};

// Past alarms stay in the list (the shell skips them); `brands` sets the order and drops brands not in it.
export function alarmsOf(shares: readonly Share[], brands: readonly BrandId[], settings: NotifySettings): Alarm[] {
  if (!settings.notifyOnTime) return [];
  const rank = new Map(brands.map((b, i) => [b, i]));
  const out: { readonly alarm: Alarm; readonly brand: number; readonly format: number }[] = [];
  for (const s of shares) {
    const brand = rank.get(s.brand);
    if (brand === undefined || s.plannedAt.kind !== "at") continue;
    const k = s.status.kind;
    if (k === "done" || k === "skipped") continue;
    const at = s.plannedAt.at;
    const format = FORMATS.indexOf(s.platform);
    out.push({ alarm: { id: `${s.id}#due`, at, kind: "due", share: s.id, brand: s.brand, lateByMin: 0 }, brand, format });
    const later = (at + settings.reminderInterval * MINUTE) as LocalMs;
    const reminder: Alarm = { id: `${s.id}#reminder`, at: later, kind: "reminder", share: s.id, brand: s.brand, lateByMin: settings.reminderInterval };
    out.push({ alarm: reminder, brand, format });
  }
  out.sort((a, b) => a.alarm.at - b.alarm.at || a.brand - b.brand || a.format - b.format || (a.alarm.id < b.alarm.id ? -1 : a.alarm.id > b.alarm.id ? 1 : 0));
  return out.map((e) => e.alarm);
}

// The morning notice of a day: every share planned that day and not yet shared or skipped, in brand order, then by time.
export type Digest = {
  readonly id: string;
  readonly at: LocalMs;
  readonly shares: readonly Share[];
};

// One digest for each day that has a share waiting; none while the share alarms are off.
export function digestsOf(shares: readonly Share[], brands: readonly BrandId[], settings: MorningSettings): Digest[] {
  if (!settings.notifyOnTime || !settings.morningNotice) return [];
  const rank = new Map(brands.map((b, i) => [b, i]));
  const days = new Map<LocalDate, Share[]>();
  for (const s of shares) {
    const k = s.status.kind;
    if (!rank.has(s.brand) || k === "done" || k === "skipped") continue;
    const day = plannedDate(s);
    days.set(day, [...(days.get(day) ?? []), s]);
  }
  const time = (s: Share) => (s.plannedAt.kind === "at" ? s.plannedAt.at : Infinity);
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, list]) => ({
      id: `digest:${day}`,
      at: atTime(day, settings.morningTime),
      shares: list.sort((a, b) => rank.get(a.brand)! - rank.get(b.brand)! || time(a) - time(b) || FORMATS.indexOf(a.platform) - FORMATS.indexOf(b.platform)),
    }));
}
