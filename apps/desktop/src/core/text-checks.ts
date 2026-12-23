import type { Content, PlatformEntry } from "./manifest.ts";
import type { Account } from "./shares.ts";
import type { Brand } from "./store.ts";

// What a post's texts hold that the designer may not notice: another brand's account, and characters that do not show.
// Both only warn; neither stops an approval or a share.

export type ForeignAccount = { readonly brand: string; readonly handle: string };

// An «@» after a letter or a digit is an e-mail address, not a mention.
const MENTION = /(?<![\p{L}\p{N}_.%+-])@([\p{L}\p{N}_][\p{L}\p{N}_.-]*)/gu;
// A profile link's account: the first part of the path, past the words a platform puts before it.
const PROFILE = /(?:^|[^\p{L}\p{N}.-])(?:(?:www|m|mobile|web)\.)?(?:x|twitter|instagram|threads|tiktok|youtube|facebook|fb|pinterest|bsky|linkedin)\.(?:com|net|app)\/(?:(?:profile|in|company|user|c)\/)?@?([\p{L}\p{N}_][\p{L}\p{N}_.-]*)/giu;

const keyOf = (handle: string) => handle.replace(/^@+/, "").replace(/[.-]+$/, "").toLowerCase();

function accountsNamed(text: string): readonly string[] {
  return [MENTION, PROFILE].flatMap((re) => [...text.matchAll(re)].map((m) => keyOf(m[1] ?? "")));
}

const textsOf = (e: PlatformEntry): readonly string[] => [e.title ?? "", e.text, ...e.replies.map((r) => r.text)];

// The accounts of other brands that the texts of `platforms` name, each once, in the store's order. An account two brands
// share is this brand's own.
export function foreignAccounts(content: Content, platforms: readonly PlatformEntry["platform"][], brand: string, brands: readonly Brand[], accounts: readonly Account[]): readonly ForeignAccount[] {
  const named = new Set(content.entries.filter((e) => platforms.includes(e.platform)).flatMap(textsOf).flatMap(accountsNamed));
  if (named.size === 0) return [];
  const own = new Set(accounts.filter((a) => a.brand === brand).map((a) => keyOf(a.handle)));
  const found = new Map<string, ForeignAccount>();
  for (const a of accounts) {
    const key = keyOf(a.handle);
    const name = brands.find((b) => b.id === a.brand)?.name;
    if (a.brand !== brand && name !== undefined && named.has(key) && !own.has(key)) found.set(`${a.brand} ${key}`, { brand: name, handle: a.handle });
  }
  return [...found.values()];
}

// `direction`: turns the reading direction, so the text shows in another order than it is stored. `n`: how many stand in a row.
export type Hidden = { readonly at: number; readonly length: number; readonly n: number; readonly kind: "hidden" | "direction" };

const TURNS = /[\u202a-\u202e]/u;
const MARKS = /[\u061c\u200e\u200f\u2066-\u2069]/u;
const BLANK = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u115f\u1160\u180b-\u180e\u200b\u2060-\u2065\u206a-\u206f\u3164\ufeff\uffa0\ufff0-\ufffb\u{e0000}-\u{e0fff}]/u;
const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const JOINER = /[\u200c\u200d]/u;
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f]/u;
// Letters of scripts that join or stack: there a joiner changes how the word looks.
const JOINING = /(?![\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])[\p{L}\p{M}]/u;
const TAG = /[\u{e0020}-\u{e007f}]/u;
const FLAG = "\u{1f3f4}";

function kindOf(chars: readonly string[], i: number, rightToLeft: boolean): Hidden["kind"] | null {
  const c = chars[i] ?? "";
  const [before, after] = [chars[i - 1] ?? "", chars[i + 1] ?? ""];
  if (TURNS.test(c)) return "direction";
  if (MARKS.test(c)) return rightToLeft ? null : "direction";
  if (JOINER.test(c)) return (EMOJI.test(before) && EMOJI.test(after)) || JOINING.test(before) ? null : "hidden";
  if (!BLANK.test(c)) return null;
  // The flags of England, Scotland and Wales: a black flag and tags.
  if (TAG.test(c)) {
    let at = i - 1;
    while (TAG.test(chars[at] ?? "")) at--;
    if (chars[at] === FLAG) return null;
  }
  // One alone on its line keeps an empty line where the platform would drop it.
  const alone = (before === "" || before === "\n") && (after === "" || after === "\n" || after === "\r");
  return alone && c === "\u200b" ? null : "hidden";
}

// Where the text holds characters that do not show, in order.
export function hiddenIn(text: string): readonly Hidden[] {
  const chars = [...text];
  const rightToLeft = RIGHT_TO_LEFT.test(text);
  const out: Hidden[] = [];
  let at = 0;
  chars.forEach((c, i) => {
    const kind = kindOf(chars, i, rightToLeft);
    const last = out.at(-1);
    if (kind !== null && last?.kind === kind && last.at + last.length === at) out[out.length - 1] = { ...last, length: last.length + c.length, n: last.n + 1 };
    else if (kind !== null) out.push({ at, length: c.length, n: 1, kind });
    at += c.length;
  });
  return out;
}

export type Piece = { readonly text: string } | { readonly hidden: Hidden };

// The stretch from `from` to `to` cut at its hidden characters, which `hidden` lists for the whole text: read alone, a
// stretch would take the joiner inside a cut emoji for a hidden character.
export function piecesOf(text: string, hidden: readonly Hidden[], from = 0, to = text.length): readonly Piece[] {
  const out: Piece[] = [];
  let at = from;
  for (const h of hidden) {
    if (h.at < from || h.at >= to) continue;
    if (h.at > at) out.push({ text: text.slice(at, h.at) });
    out.push({ hidden: h });
    at = h.at + h.length;
  }
  if (at < to) out.push({ text: text.slice(at, to) });
  return out;
}
