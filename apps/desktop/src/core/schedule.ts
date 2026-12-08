import { FORMATS, formatsOf, NETWORKS, type Account, type AccountId, type BrandId } from "./shares.ts";
import type { Platform } from "./manifest.ts";
import type { StoreFile } from "./store.ts";
import type { TimeOfDay } from "./time.ts";

export type ScheduleRow = { readonly account: Account; readonly format: Platform; readonly time: TimeOfDay | null };

export function scheduleRows(s: StoreFile, brand: BrandId): ScheduleRow[] {
  const own = s.accounts.filter((a) => a.brand === brand);
  return NETWORKS.flatMap((n) => own.filter((a) => a.network === n)).flatMap((account) =>
    FORMATS.filter((f) => formatsOf(account.network).includes(f)).map((format) => ({ account, format, time: account.times[format] ?? null })),
  );
}

export function setTime(s: StoreFile, account: AccountId, format: Platform, time: TimeOfDay | null): StoreFile {
  const a = s.accounts.find((x) => x.id === account);
  if (!a || !formatsOf(a.network).includes(format) || (a.times[format] ?? null) === time) return s;
  const times = { ...a.times };
  if (time === null) delete times[format];
  else times[format] = time;
  return { ...s, accounts: s.accounts.map((x) => (x.id === account ? { ...x, times } : x)) };
}

// `partial`: the start of a valid time, shown without an error while typing.
export type TimeInput =
  | { readonly kind: "empty" }
  | { readonly kind: "time"; readonly time: TimeOfDay }
  | { readonly kind: "partial" }
  | { readonly kind: "invalid" };

// `meridiem`: the language writes «2:20 PM», so the field reads that and «2:20pm» too; «14:20» is read everywhere.
export function readTimeInput(text: string, meridiem: boolean): TimeInput {
  const t = text.trim();
  if (t === "") return { kind: "empty" };
  const m = /^([0-9]{1,2})[:.]([0-9]{2})(?: ?([ap])m)?$/i.exec(t);
  if (m) {
    const [h, min, half] = [Number(m[1]), Number(m[2]), m[3]?.toLowerCase()];
    if (min >= 60) return { kind: "invalid" };
    if (half === undefined) return h < 24 ? { kind: "time", time: (h * 60 + min) as TimeOfDay } : { kind: "invalid" };
    if (!meridiem || h < 1 || h > 12) return { kind: "invalid" };
    return { kind: "time", time: (((h % 12) + (half === "p" ? 12 : 0)) * 60 + min) as TimeOfDay };
  }
  if (meridiem && /^[0-9]{1,2}[:.][0-9]{2} ?[ap]$/i.test(t)) return { kind: "partial" };
  return /^[0-9]{1,2}([:.][0-9]?)?$/.test(t) ? { kind: "partial" } : { kind: "invalid" };
}
