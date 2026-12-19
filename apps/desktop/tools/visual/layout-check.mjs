// What a page's text does that a reader would trip over, in any language. `layoutCheck()` is an expression to evaluate in
// the page; it returns one line per finding:
//   cut            a box hides or scrolls part of its text sideways (an ellipsis counts)
//   outside        a text is drawn outside the box that holds it, or outside the window
//   wraps          a short text, such as a label, takes more than one line
//   last line      a paragraph ends with one word on its own line
//   short word     a word of one or two letters ends a line
//   sentence start a sentence's first word ends a line
//   name split     a name is split over two lines
// The last four are about wording, so they are not asked of text that comes from a content package.

// Names that stay on one line.
const NAMES = ["Instagram Reels", "Instagram Post", "YouTube Shorts", "Microsoft Edge"];
// A text this short is a label, not a paragraph.
const LABEL = 40;
// Text the app does not choose the words of: a content package's, and the cards and frame names on a board.
const CONTENT = ".share-caption, .share-item-alt, .chip-title, .board-card-text, .board-frame-name";

function check(names, label, content) {
  const found = new Set();
  const shown = (e) => {
    if (e.closest(".visually-hidden, [hidden], [aria-hidden='true'], script, style, noscript, option")) return false;
    for (let a = e; a; a = a.parentElement) if (getComputedStyle(a).opacity === "0") return false;
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
  };
  const name = (e) => e.tagName.toLowerCase() + (e.classList[0] ? "." + e.classList[0] : "");
  const short = (s) => s.trim().replace(/\s+/g, " ").slice(0, 48);

  if (document.documentElement.scrollWidth > innerWidth) found.add("outside: the page is wider than the window");

  // A block is the nearest box that is not inline: its text nodes wrap together.
  const blocks = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.data.trim() || !shown(n.parentElement)) continue;
    let block = n.parentElement;
    while (block.parentElement && getComputedStyle(block).display === "inline") block = block.parentElement;
    blocks.set(block, [...(blocks.get(block) ?? []), n]);
  }
  const clipOf = (e) => {
    for (let a = e; a; a = a.parentElement) if (getComputedStyle(a).overflowX !== "visible") return a;
    return null;
  };
  // Where a box starts to hide its text. An ellipsis appears as soon as the text passes the padding by any fraction of a pixel.
  const inside = (e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    const dots = s.textOverflow === "ellipsis";
    const px = (side) => parseFloat(s[`border${side}Width`]) + (dots ? parseFloat(s[`padding${side}`]) : 0);
    return { left: r.left + px("Left"), right: r.right - px("Right"), slack: dots ? 0.01 : 1 };
  };
  for (const [block, textNodes] of blocks) {
    const nodes = [];
    let text = "";
    for (const n of textNodes) {
      nodes.push({ n, start: text.length });
      text += n.data;
    }
    const pos = (off, end) => {
      const x = nodes.findLast((k) => (end ? k.start < off : k.start <= off));
      return [x.n, off - x.start];
    };
    const words = [];
    for (const m of text.matchAll(/\S+/g)) {
      const r = document.createRange();
      r.setStart(...pos(m.index, false));
      r.setEnd(...pos(m.index + m[0].length, true));
      const rect = r.getClientRects()[0];
      if (rect && rect.width > 0) words.push({ w: m[0], top: rect.top, left: rect.left, right: rect.right });
    }
    if (!words.length) continue;
    const head = short(text);
    const box = block.getBoundingClientRect();
    const clip = clipOf(block);
    const edge = clip ? inside(clip) : { left: 0, right: innerWidth, slack: 1 };
    const left = Math.min(...words.map((x) => x.left));
    const right = Math.max(...words.map((x) => x.right));
    if (right > innerWidth + 1 || left < -1) found.add(`outside: ${name(block)} «${head}» leaves the window`);
    else if (clip && (right > edge.right + edge.slack || left < edge.left - edge.slack)) found.add(`cut: ${name(block)} «${head}» by ${name(clip)}`);
    else if (right > box.right + 1 || left < box.left - 1) found.add(`outside: ${name(block)} «${head}» leaves its box`);

    let line = 0;
    words.forEach((x, i) => {
      if (i > 0 && Math.abs(x.top - words[i - 1].top) >= 4 && x.left <= words[i - 1].left) line++;
      x.line = line;
    });
    if (line === 0 || block.closest(content)) continue;
    if (text.trim().length <= label) found.add(`wraps: ${name(block)} «${head}» on ${line + 1} lines`);
    const last = words.filter((x) => x.line === line);
    if (last.length === 1) found.add(`last line: one word «${last[0].w}» in ${name(block)} «${head}»`);
    words.forEach((x, i) => {
      const next = words[i + 1];
      if (!next || next.line === x.line) return;
      const letters = x.w.replace(/[^\p{L}\p{N}]/gu, "").length;
      if (letters === 1 || letters === 2) found.add(`short word: «${x.w}» ends a line in ${name(block)} «${head}»`);
      else if (i === 0 || /[.!?:]$/.test(words[i - 1].w)) found.add(`sentence start: «${x.w}» ends a line in ${name(block)} «${head}»`);
    });
    for (const full of names) {
      const parts = full.split(" ");
      words.forEach((x, i) => {
        const seq = words.slice(i, i + parts.length);
        if (seq.length === parts.length && seq.every((s, k) => s.w.replace(/[.,:;)]+$/, "") === parts[k]) && seq[0].line !== seq[seq.length - 1].line) found.add(`name split: «${full}» in ${name(block)} «${head}»`);
      });
    }
  }
  return [...found];
}

// Findings that are decisions, not faults; each names the language it is expected in.
// The panel of a content lists its posts in 400 px: in English (US) the 12-hour time takes 12 px more, so the longest
// account line, «@initech · Instagram Reels», ends in an ellipsis.
export const ALLOWED = [
  { lang: "en-US", finding: "cut: span.share-mini-name «@initech · Instagram Reels» by span.share-mini-name" },
  // Hesaplar beside an open panel: a Bluesky handle is longer than the username column, so it ends in an ellipsis, as
  // in the `accounts/V1 · facebook-page` frame; the cell's tooltip and the account's panel show it whole.
  ...["en-US", "en-GB", "tr", "de", "es", "fr", "pt-BR"].map((lang) => ({ lang, finding: "cut: span.account-handle «@initech.bsky.social» by span.account-handle" })),
  // A content on five platforms: the panel bar's day and networks end in an ellipsis, as in the frames
  // `approval/V1 · card-threads`, `· card-facebook`, `· card-bluesky`; the sections below name every platform.
  ...[
    ["en-US", "Fri, Nov 20 · X, Instagram, Threads, Facebook an"],
    ["en-GB", "Fri 20 Nov · X, Instagram, Threads, Facebook and"],
    ["tr", "Cum 20 Kasım · X, Instagram, Threads, Facebook v"],
    ["de", "Fr, 20. Nov. · X, Instagram, Threads, Facebook u"],
    ["fr", "ven. 20 nov. · X, Instagram, Threads, Facebook e"],
  ].map(([lang, head]) => ({ lang, finding: `outside: span.panel-eyebrow «${head}» leaves the window` })),
  ...[
    ["es", "Vie, 20 nov · X, Instagram, Threads, Facebook y "],
    ["pt-BR", "sex, 20 nov · X, Instagram, Threads, Facebook e "],
  ].map(([lang, head]) => ({ lang, finding: `cut: span.panel-eyebrow «${head}» by span.panel-eyebrow` })),
  // A Bluesky share: the panel bar's handle, network and time end in an ellipsis, as in the frame `today/V2 · bluesky`;
  // the share step names the handle whole.
  ...[
    ["en-US", "@initech.bsky.social · Bluesky · 6:00 PM"],
    ["en-GB", "@initech.bsky.social · Bluesky · 18:00"],
    ...["tr", "de", "es", "fr", "pt-BR"].map((lang) => [lang, "@initech.bsky.social · Bluesky · 18:00"]),
  ].map(([lang, head]) => ({ lang, finding: `cut: span.panel-eyebrow «${head}» by span.panel-eyebrow` })),
];

export const layoutCheck = () => `(${check})(${JSON.stringify(NAMES)}, ${LABEL}, ${JSON.stringify(CONTENT)})`;
