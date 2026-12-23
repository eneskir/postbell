import { lowerWord } from "./names.ts";
import { networkOf, type Share } from "./shares.ts";
import type { LocalMs } from "./time.ts";

// The post to check, before it goes out; `content` is its own package, whose shares never count as a repeat.
export type Candidate = { readonly brand: string; readonly content: string; readonly platform: Share["platform"]; readonly text: string };
export type Repeat = { readonly share: Share; readonly at: LocalMs; readonly match: "same" | "similar" };

// Two texts of this many different words or more can be similar; shorter ones only the same.
const MIN_WORDS = 6;
// The share of both texts' different words that both hold.
const SIMILAR = 0.8;

const LINK = /https?:\/\/\S+/giu;
const TAG = /[#@][\p{L}\p{N}_.]+/gu;

// What a post says: no links, hashtags, mentions, punctuation or letter case, and none of the brand's snippets, which
// end many posts the same way. The longest snippet goes first, since a shorter one may be part of it; «ı» counts as «i»,
// so capitals read the same in Turkish and in other languages.
function wordsOf(text: string, snippets: readonly string[]): readonly string[] {
  const lines = (t: string) => t.replaceAll("\r\n", "\n");
  const own = snippets.map(lines).sort((a, b) => b.length - a.length).reduce((t, s) => (s === "" ? t : t.replaceAll(s, " ")), lines(text));
  return lowerWord(own.normalize("NFKC").replace(LINK, " ").replace(TAG, " ")).replaceAll("ı", "i").match(/[\p{L}\p{N}]+/gu) ?? [];
}

type Said = { readonly key: string; readonly words: ReadonlySet<string> };
const saidIn = (text: string, snippets: readonly string[]): Said => {
  const words = wordsOf(text, snippets);
  return { key: words.join(" "), words: new Set(words) };
};

function matchOf({ key, words: x }: Said, { key: old, words: y }: Said): Repeat["match"] | null {
  if (key === "") return null;
  if (key === old) return "same";
  if (Math.min(x.size, y.size) < MIN_WORDS) return null;
  const both = [...x].filter((w) => y.has(w)).length;
  return both / (x.size + y.size - both) >= SIMILAR ? "similar" : null;
}

// Finds the post already shared on the same network for the same brand that says what this one says: the same text before a
// similar one, then the latest. Null when there is none, or when its package has left the folder, since only the
// package holds its text. The Approval page asks for every row, so each shared text is read once.
export function repeatFinder(shares: readonly Share[], snippets: readonly string[] = []): (post: Candidate) => Repeat | null {
  const read = new Map<Share, Said>();
  const saidBy = (share: Share): Said => {
    const said = read.get(share) ?? saidIn(share.entry.text, snippets);
    read.set(share, said);
    return said;
  };
  return (post) => {
    const said = saidIn(post.text, snippets);
    let best: Repeat | null = null;
    for (const share of shares) {
      if (share.status.kind !== "done" || share.brand !== post.brand || share.content.id === post.content || networkOf(share.platform) !== networkOf(post.platform)) continue;
      const match = matchOf(said, saidBy(share));
      if (match === null) continue;
      const found: Repeat = { share, at: share.status.at, match };
      if (!best || (found.match === best.match ? found.at > best.at : found.match === "same")) best = found;
    }
    return best;
  };
}
