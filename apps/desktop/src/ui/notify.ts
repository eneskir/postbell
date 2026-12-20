import type { Alarm, Digest } from "../core/alarms.ts";
import type { AlarmPlan, WireAlarm } from "../core/port.ts";
import type { BrandId, Share } from "../core/shares.ts";
import { timeOf, type LocalMs } from "../core/time.ts";
import { text } from "./text.ts";

export function alarmPlan(
  alarms: readonly Alarm[],
  digests: readonly Digest[],
  shares: readonly Share[],
  brandName: (b: BrandId) => string,
  instant: (l: LocalMs) => number,
): AlarmPlan {
  const byId = new Map(shares.map((s) => [s.id, s]));
  const out: WireAlarm[] = [];
  for (const a of alarms) {
    const s = byId.get(a.share);
    if (!s?.account) continue;
    const { handle } = s.account;
    out.push({
      id: a.id,
      at: instant(a.at),
      title: a.kind === "due" ? text.notify.due(handle, s.platform) : text.notify.late(a.lateByMin, handle, s.platform),
      body: s.content.title,
      brand: brandName(a.brand),
      label: text.notify.format(s.platform),
      target: { brand: a.brand, share: a.share },
    });
  }
  return { alarms: out, digests: digests.map((d) => ({ id: d.id, at: instant(d.at), title: text.notify.digest(d.shares.length), body: digestBody(d, brandName) })), texts: { open: text.notify.open, openHome: text.notify.openHome, many: text.notify.many, snooze: text.notify.snooze } };
}

// «Initech: X 09:00, TikTok 18:30. Globex: Pinterest.»: by brand, each post with its time when it has one.
function digestBody(d: Digest, brandName: (b: BrandId) => string): string {
  const groups: { brand: BrandId; posts: string[] }[] = [];
  for (const s of d.shares) {
    const post = s.plannedAt.kind === "at" ? `${text.notify.format(s.platform)} ${text.time(timeOf(s.plannedAt.at))}` : text.notify.format(s.platform);
    const g = groups.find((x) => x.brand === s.brand);
    if (g) g.posts.push(post);
    else groups.push({ brand: s.brand, posts: [post] });
  }
  return groups.map((g) => `${brandName(g.brand)}: ${g.posts.join(", ")}.`).join(" ");
}
