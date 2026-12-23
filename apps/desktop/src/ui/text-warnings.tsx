import { hiddenIn, piecesOf, type ForeignAccount, type Hidden } from "../core/text-checks.ts";
import { text } from "./text.ts";

// Says that a post names another brand's account; like the repeat warning, it stops nothing.
export function ForeignWarning({ accounts }: { accounts: readonly ForeignAccount[] }) {
  if (accounts.length === 0) return null;
  return (
    <div className="card-warning">
      <p className="card-warning-label">{text.foreign.title}</p>
      {accounts.map((a) => (
        <p key={`${a.brand} ${a.handle}`} className="card-warning-text">
          {text.foreign.line(a.brand, a.handle)}
        </p>
      ))}
    </div>
  );
}

// A post's text, or the stretch of it from `from` to `to`, with a label where it holds a character that does not show.
// Such a character is left out of the page, so one that turns the reading direction cannot reorder what the designer reads.
export function PostText({ text: post, from, to }: { text: string; from?: number; to?: number }) {
  return piecesOf(post, hiddenIn(post), from, to).map((p) =>
    "text" in p ? (
      p.text
    ) : (
      <span key={p.hidden.at} className="post-hidden">
        {text.hidden.label(p.hidden.kind, p.hidden.n)}
      </span>
    ),
  );
}

const total = (hidden: readonly Hidden[]) => hidden.reduce((n, h) => n + h.n, 0);

export function HiddenNote({ text: post }: { text: string }) {
  const n = total(hiddenIn(post));
  return n > 0 && <p className="card-changed">{text.hidden.note(n)}</p>;
}
