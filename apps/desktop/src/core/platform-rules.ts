import { filesOf, type ContentFile, type Platform, type PlatformEntry } from "./manifest.ts";

// The share panel's checklist. Each limit is from the platform's own help or developer page, read on
// `RULES_READ` (the AI switch names on 2026-12-01, Threads and Bluesky on 2026-12-11); a limit no official page states is left out rather than guessed.
// Platforms change these, so re-read every source before a release.
export const RULES_READ = "2026-11-23";

// `text`: the share text's length (`Counting`); `hashtags`: over the limit the platform drops or ignores them;
// `ratio`: width / height; `short-side`: the smaller of width and height in pixels; `size`: file bytes.
export type Measure = "text" | "hashtags" | "duration" | "ratio" | "short-side" | "size";
// Code points; code points with each emoji as its UTF-8 bytes (Threads); user-perceived characters (grapheme
// clusters); X's weighted count (`xLength`).
export type Counting = "chars" | "emoji-bytes" | "graphemes" | "x-weighted";
// What the platform does with a share past the limit, as its page says. `may-refuse`: the page gives the limit but
// not what happens past it.
export type Effect = "cut" | "extra-hidden" | "one-topic" | "all-ignored" | "not-short" | "refused" | "may-refuse";
type Limit = {
  readonly measure: Measure;
  // Media limits apply only to that kind of file.
  readonly kind?: ContentFile["kind"];
  // Both ends included.
  readonly min?: number;
  readonly max?: number;
  readonly effect: Effect;
  readonly source: string;
};
// The creator's control for AI content under its name in the platform's English interface, and whether only the
// phone app has it.
export type AiSwitch = {
  readonly name: string;
  readonly control: "setting" | "question" | "toggle";
  readonly phoneOnly: boolean;
  readonly source: string;
};
export type PlatformRules = {
  readonly counting: Counting;
  readonly limits: readonly Limit[];
  // Null when no official page describes one.
  readonly aiSwitch: AiSwitch | null;
};

const X_COUNTING = "https://docs.x.com/fundamentals/counting-characters";
const X_VIDEO = "https://help.x.com/en/using-x/x-videos";
const X_MEDIA = "https://docs.x.com/x-api/media/quickstart/best-practices";
const IG_API = "https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media";
const IG_HASHTAGS = "https://www.socialmediatoday.com/news/instagram-implements-new-limits-on-hashtag-use/808309/";
const IG_REELS = "https://help.instagram.com/2720958398006062";
const IG_REELS_SPECS = "https://help.instagram.com/1038071743007909";
const IG_IMAGE = "https://help.instagram.com/1631821640426723";
const IG_AI = "https://help.instagram.com/761121959519495";
const TIKTOK_UPLOAD = "https://www.tiktok.com/support/faq_detail?id=7581821547946580492";
const TIKTOK_AI = "https://www.tiktok.com/creator-academy/en/article/ai-generated-content-label";
const YT_API = "https://developers.google.com/youtube/v3/docs/videos";
const YT_HASHTAGS = "https://support.google.com/youtube/answer/6390658";
const YT_SHORTS = "https://support.google.com/youtube/answer/15424877";
const YT_AI = "https://support.google.com/youtube/answer/14328491";
const PIN_SPECS = "https://help.pinterest.com/en/article/review-pin-specs";
const PIN_AI = "https://help.pinterest.com/en/article/create-a-pin-from-an-image-or-video";
// Developer pages only: no help page states these text limits.
const THREADS_POSTS = "https://developers.facebook.com/docs/threads/posts";
const BLUESKY_POST = "https://bsky.network/docs/intent-links/";
const BLUESKY_IMAGES = "https://github.com/bluesky-social/bsky/blob/main/lexicons/app/bsky/embed/images.json";

const MB = 1024 * 1024;

// Counters only the content card shows: X's photos in one post or reply and an image description's length
// (read 2026-12-06), a YouTube title's length (read 2026-12-07), the files of an Instagram or Threads carousel, Bluesky's
// images in one post, and Instagram's one orientation for every page of a post (read 2026-12-11).
export const CARD_LIMITS = {
  xPhotos: { max: 4, source: "https://help.x.com/en/using-x/posting-gifs-and-pictures" },
  xAlt: { max: 1000, source: "https://help.x.com/en/using-x/write-image-descriptions" },
  youtubeTitle: { max: 100, source: YT_API },
  // The `images` array's `maxLength` in Bluesky's own post schema.
  blueskyPhotos: { max: 4, source: BLUESKY_IMAGES },
} as const;
// Five since December 2025, from Instagram's own post quoted by the press; the API page still says 30.
const IG_HASHTAG_LIMIT: Limit = { measure: "hashtags", max: 5, effect: "extra-hidden", source: IG_HASHTAGS };
// The page's computer version says the feature is not available on computers.
const IG_AI_SWITCH: AiSwitch = { name: "Add AI label", control: "toggle", phoneOnly: true, source: IG_AI };

export const PLATFORM_RULES: Readonly<Record<Platform, PlatformRules>> = {
  // A free account sharing through the app or web; the API allows more.
  x: {
    counting: "x-weighted",
    limits: [
      { measure: "text", max: 280, effect: "cut", source: X_COUNTING },
      { measure: "duration", kind: "video", max: 140, effect: "refused", source: X_VIDEO },
      { measure: "size", kind: "video", max: 512 * MB, effect: "refused", source: X_VIDEO },
      { measure: "ratio", kind: "video", min: 1 / 3, max: 3, effect: "may-refuse", source: X_MEDIA },
      { measure: "size", kind: "image", max: 5 * MB, effect: "refused", source: X_MEDIA },
    ],
    // "Made with AI" is known only from user posts and the API's `made_with_ai`.
    aiSwitch: null,
  },
  "instagram-reels": {
    counting: "chars",
    limits: [
      { measure: "text", max: 2200, effect: "cut", source: IG_API },
      IG_HASHTAG_LIMIT,
      { measure: "duration", kind: "video", max: 20 * 60, effect: "refused", source: IG_REELS },
      { measure: "ratio", kind: "video", min: 9 / 16, max: 1.91, effect: "may-refuse", source: IG_REELS_SPECS },
      // "Minimum resolution of 720 pixels", read as the short side.
      { measure: "short-side", kind: "video", min: 720, effect: "may-refuse", source: IG_REELS_SPECS },
    ],
    aiSwitch: IG_AI_SWITCH,
  },
  // Feed video has no official limits of its own, so only images are measured.
  "instagram-post": {
    counting: "chars",
    limits: [
      { measure: "text", max: 2200, effect: "cut", source: IG_API },
      IG_HASHTAG_LIMIT,
      // The app page; the API page allows only 4:5 to 1.91:1, but Postbell's shares go through the app.
      { measure: "ratio", kind: "image", min: 3 / 4, max: 1.91, effect: "may-refuse", source: IG_IMAGE },
    ],
    aiSwitch: IG_AI_SWITCH,
  },
  // "Emojis are counted as the number of UTF-8 bytes." "Only one topic tag is allowed per post."
  threads: {
    counting: "emoji-bytes",
    limits: [
      { measure: "text", max: 500, effect: "may-refuse", source: THREADS_POSTS },
      { measure: "hashtags", max: 1, effect: "one-topic", source: THREADS_POSTS },
    ],
    aiSwitch: null,
  },
  // A Page post's limits are on no official page.
  facebook: { counting: "chars", limits: [], aiSwitch: null },
  bluesky: {
    counting: "graphemes",
    limits: [{ measure: "text", max: 300, effect: "may-refuse", source: BLUESKY_POST }],
    aiSwitch: null,
  },
  // TikTok's caption limit in the app, its ratios and hashtag cap are on no official page.
  tiktok: {
    counting: "chars",
    limits: [{ measure: "duration", kind: "video", max: 60 * 60, effect: "refused", source: TIKTOK_UPLOAD }],
    aiSwitch: { name: "AI-generated content", control: "setting", phoneOnly: false, source: TIKTOK_AI },
  },
  // The share text goes to the description; a Short is square or vertical and at most 3 minutes.
  "youtube-shorts": {
    counting: "chars",
    limits: [
      // Characters, not bytes (read again 2026-12-07).
      { measure: "text", max: 5000, effect: "cut", source: YT_API },
      { measure: "hashtags", max: 60, effect: "all-ignored", source: YT_HASHTAGS },
      { measure: "duration", kind: "video", max: 3 * 60, effect: "not-short", source: YT_SHORTS },
      { measure: "ratio", kind: "video", max: 1, effect: "not-short", source: YT_SHORTS },
    ],
    aiSwitch: { name: "AI use", control: "question", phoneOnly: false, source: YT_AI },
  },
  // The share text goes to the description. Video: 9:16 recommended, 1:2 to 1:1 allowed.
  pinterest: {
    counting: "chars",
    limits: [
      { measure: "text", max: 800, effect: "cut", source: PIN_SPECS },
      { measure: "duration", kind: "video", min: 4, max: 5 * 60, effect: "refused", source: PIN_SPECS },
      { measure: "ratio", kind: "video", min: 1 / 2, max: 1, effect: "may-refuse", source: PIN_SPECS },
      { measure: "size", kind: "image", max: 20 * MB, effect: "refused", source: PIN_SPECS },
    ],
    aiSwitch: { name: "Mark as AI-Modified", control: "toggle", phoneOnly: false, source: PIN_AI },
  },
};

// X's counting page, with the ranges of twitter-text's `config/v3.json`: these count 1, any other code point 2,
// an emoji sequence 2, a link 23.
const X_LIGHT: readonly (readonly [number, number])[] = [
  [0x0000, 0x10ff],
  [0x2000, 0x200d],
  [0x2010, 0x201f],
  [0x2032, 0x2037],
];
const X_LINK = 23;
// Links with a scheme or `www.`; X also links bare domains such as `example.com`, which this count treats as text.
const LINK = /\b(?:https?:\/\/|www\.)\S+/giu;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function xLength(text: string): number {
  let links = 0;
  const rest = text.normalize("NFC").replace(LINK, () => {
    links++;
    return " ";
  });
  // The space standing in for each link is not counted.
  let n = links * (X_LINK - 1);
  for (const { segment } of graphemes.segment(rest)) {
    if (/\p{Extended_Pictographic}/u.test(segment)) {
      n += 2;
      continue;
    }
    for (const ch of segment) {
      const c = ch.codePointAt(0) ?? 0;
      n += X_LIGHT.some(([lo, hi]) => c >= lo && c <= hi) ? 1 : 2;
    }
  }
  return n;
}

// A whole emoji as people use it: flags and keycaps count, a bare © or ✔ does not. Built from a string because the
// `v` flag is newer than the compile target.
const EMOJI = new RegExp("^\\p{RGI_Emoji}$", "v");
const utf8 = new TextEncoder();
export function textLength(text: string, counting: Counting): number {
  if (counting === "x-weighted") return xLength(text);
  if (counting === "graphemes") return [...graphemes.segment(text)].length;
  if (counting === "emoji-bytes") return [...graphemes.segment(text)].reduce((n, g) => n + (EMOJI.test(g.segment) ? utf8.encode(g.segment).length : [...g.segment].length), 0);
  return [...text].length;
}

// Where a text passes `max`: the index of its first grapheme that does not fit, or null when it fits. A prefix never
// counts more than the whole, so the cut is found by halving.
export function overAt(text: string, counting: Counting, max: number): number | null {
  if (textLength(text, counting) <= max) return null;
  const ends = [...graphemes.segment(text)].map((g) => g.index + g.segment.length);
  let [lo, hi] = [0, ends.length - 1];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (textLength(text.slice(0, ends[mid]), counting) > max) hi = mid;
    else lo = mid + 1;
  }
  return lo === 0 ? 0 : (ends[lo - 1] ?? 0);
}

// A hashtag starts after a space or punctuation and holds at least one letter (`#1` is not one).
const HASHTAG = /(?:^|[^\p{L}\p{N}_&])#[\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*/gu;
export const hashtagCount = (text: string): number => text.match(HASHTAG)?.length ?? 0;

// The panel's rows: the to-dos, each failed limit in rule order, and the measures that passed every limit, in rule order.
// `page`: a Page is posted to as itself, not as the profile that manages it.
export type Todo =
  | { readonly todo: "account" }
  | { readonly todo: "page" }
  | { readonly todo: "ai-label"; readonly aiSwitch: AiSwitch }
  | { readonly todo: "page-switches"; readonly aiLabel: boolean }
  | { readonly todo: "no-crosspost" }
  | { readonly todo: "link-preview" }
  | { readonly todo: "uploaded"; readonly video: boolean }
  | { readonly todo: "language"; readonly replies: boolean };
export type Failed = { readonly measure: Measure; readonly value: number; readonly min?: number; readonly max?: number; readonly effect: Effect };
export type Checklist = { readonly todos: readonly Todo[]; readonly failed: readonly Failed[]; readonly passed: readonly Measure[] };

// `sizeOf` gives a file's bytes when the package folder has the file; a file without one is left out of the size limit.
// A media limit applies when the entry or a reply has a file of its kind; a text limit applies to a text-only post too.
// A limit fails once, with the first failing file's value.
export function checklistOf(entry: PlatformEntry<Platform>, sizeOf: (f: ContentFile) => number | undefined): Checklist {
  const rules = PLATFORM_RULES[entry.platform];
  const all = filesOf(entry);
  const valuesOf = (l: Limit): readonly number[] => {
    const files = l.kind === undefined ? all : all.filter((f) => f.kind === l.kind);
    switch (l.measure) {
      case "text":
        return [textLength(entry.text, rules.counting)];
      case "hashtags":
        return [hashtagCount(entry.text)];
      case "duration":
        return files.flatMap((f) => f.durationSec ?? []);
      case "ratio":
        return files.map((f) => f.width / f.height);
      case "short-side":
        return files.map((f) => Math.min(f.width, f.height));
      case "size":
        return files.flatMap((f) => sizeOf(f) ?? []);
    }
  };
  const failed: Failed[] = [];
  const measured: Measure[] = [];
  for (const l of rules.limits) {
    const values = valuesOf(l);
    if (values.length === 0) continue;
    if (!measured.includes(l.measure)) measured.push(l.measure);
    const value = values.find((v) => (l.min !== undefined && v < l.min) || (l.max !== undefined && v > l.max));
    if (value !== undefined) failed.push({ measure: l.measure, value, min: l.min, max: l.max, effect: l.effect });
  }
  const todos: Todo[] = [entry.platform === "facebook" ? { todo: "page" } : { todo: "account" }];
  if (entry.aiLabel && rules.aiSwitch) todos.push({ todo: "ai-label", aiSwitch: rules.aiSwitch });
  return { todos: [...todos, ...composerTodos(entry)], failed, passed: measured.filter((m) => !failed.some((x) => x.measure === m)) };
}

// What a composer does unless told otherwise, measured on 2026-12-07: Threads' and a Page's uploads are slow and can
// drop a file, Instagram and Threads also share to their sister apps, Threads adds a link card, a Page post offers a
// story and a boost, and Bluesky marks each post with the app's language.
function composerTodos(e: PlatformEntry<Platform>): readonly Todo[] {
  const files = filesOf(e);
  // A text-only post has no upload to wait for.
  const uploaded: readonly Todo[] = files.length === 0 ? [] : [{ todo: "uploaded", video: files.some((f) => f.kind === "video") }];
  switch (e.platform) {
    case "instagram-post":
      return [{ todo: "no-crosspost" }];
    case "threads":
      return [...uploaded, { todo: "no-crosspost" }, { todo: "link-preview" }];
    case "facebook":
      return [{ todo: "page-switches", aiLabel: e.aiLabel }, ...uploaded];
    case "bluesky":
      return [{ todo: "language", replies: e.replies.length > 0 }];
    default:
      return [];
  }
}
