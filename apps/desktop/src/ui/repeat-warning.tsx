import type { Repeat } from "../core/repeats.ts";
import { text } from "./text.ts";

// `noRepost`: the designer marked the earlier post «Don't repost» in History.
export type ShownRepeat = Repeat & { readonly noRepost: boolean };

// Says that a post repeats one already shared; it never stops the approval or the share.
export function RepeatWarning({ repeats }: { repeats: readonly ShownRepeat[] }) {
  const t = text.repeat;
  if (repeats.length === 0) return null;
  return (
    <div className="card-warning">
      <p className="card-warning-label">{repeats.some((r) => r.match === "same") ? t.same : t.similar}</p>
      {repeats.map((r) => (
        <p key={r.share.id} className="card-warning-text">
          {t.line(r.share.content.title, r.share.platform, r.at)}
          {r.noRepost && ` ${t.noRepost}`}
        </p>
      ))}
    </div>
  );
}
