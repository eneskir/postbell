import type { ContentFile, EntryPlatform, PlatformEntry } from "./manifest.ts";
import { printOf } from "./post-print.ts";
import { isMarked, isStale, outBy, recordOf, type Share, type ShareBlocker, type ShareRecord } from "./shares.ts";
import type { LocalMs } from "./time.ts";

export type StepState = { readonly kind: "ready" } | { readonly kind: "blocked"; readonly reason: ShareBlocker } | { readonly kind: "done" };

// A share may have gone out from elsewhere (a phone), so a missing file or account never blocks marking.
export type MarkState = { readonly kind: "ready" } | { readonly kind: "done" };

export type PanelSteps = {
  readonly share: StepState;
  readonly mark: MarkState;
  readonly skip: boolean;
};

// No account or file fixes a post that has no picture or video where one is needed, so that comes first.
function firstBlocker(s: Share): ShareBlocker | null {
  if (s.blockers.includes("media-missing")) return "media-missing";
  if (s.blockers.includes("account-missing")) return "account-missing";
  if (s.blockers.includes("file-missing")) return "file-missing";
  return null;
}

export function panelSteps(s: Share): PanelSteps {
  const blocker = firstBlocker(s);
  const blocked = (reason: ShareBlocker): StepState => ({ kind: "blocked", reason });
  return {
    share: blocker ? blocked(blocker) : { kind: "ready" },
    mark: isMarked(s) ? { kind: "done" } : { kind: "ready" },
    skip: !isMarked(s),
  };
}

// A file to post, numbered as the card numbers it: across the entry and its replies.
// What the panel calls a listed file: a carousel's page or a post's image, numbered across the post and its replies; a
// video and its cover go by their role.
export type FileLabel = { readonly kind: "image" | "page" | "video" | "video-cover"; readonly n: number | null };
export type StepFile = { readonly file: ContentFile; readonly label: FileLabel };
// The entry (`reply` null) or one of its replies, with the files it carries.
export type StepPost = { readonly reply: number | null; readonly text: string; readonly files: readonly StepFile[] };
// The panel's numbered steps. Threads takes every post in one window and shares them once («Post n» of `of`); X and
// Bluesky take each reply after the post is out. A single post is prepared, not numbered.
export type FlowStep =
  | { readonly kind: "prepare"; readonly at: number; readonly post: StepPost }
  | { readonly kind: "post"; readonly at: number; readonly post: StepPost; readonly n: number; readonly of: number }
  | { readonly kind: "share"; readonly at: number }
  | { readonly kind: "reply"; readonly at: number; readonly post: StepPost; readonly n: number }
  | { readonly kind: "mark"; readonly at: number };
// `listed`: the files are listed one by one with their alt texts, not shown as one preview.
export type ShareFlow = { readonly steps: readonly FlowStep[]; readonly files: readonly StepFile[]; readonly listed: boolean };

const PAGED: readonly EntryPlatform[] = ["instagram-post", "threads"];

export function shareFlow(e: PlatformEntry): ShareFlow {
  let images = 0;
  const kind = PAGED.includes(e.platform) ? "page" : "image";
  const labelOf = (f: ContentFile): FileLabel =>
    f.kind === "video" ? { kind: "video", n: null } : f.role === "thumbnail" ? { kind: "video-cover", n: null } : { kind, n: ++images };
  const labelled = (files: readonly ContentFile[]) => files.map((file) => ({ file, label: labelOf(file) }));
  const lead: StepPost = { reply: null, text: e.text, files: labelled(e.files) };
  const replies: readonly StepPost[] = e.replies.map((r, i) => ({ reply: i, text: r.text, files: labelled(r.files) }));
  const before = e.platform === "threads" ? [lead, ...replies] : [lead];
  const after = e.platform === "threads" ? [] : replies;
  const share = before.length + 1;
  const steps: readonly FlowStep[] = [
    ...before.map((post, i): FlowStep => (before.length === 1 ? { kind: "prepare", at: 1, post } : { kind: "post", at: i + 1, post, n: i + 1, of: before.length })),
    { kind: "share", at: share },
    ...after.map((post, i): FlowStep => ({ kind: "reply", at: share + 1 + i, post, n: i + 1 })),
    { kind: "mark", at: share + after.length + 1 },
  ];
  const files = [lead, ...replies].flatMap((p) => p.files);
  return { steps, files, listed: files.length > 1 || files.some((f) => f.file.alt !== undefined) };
}

// Opening the share page and coming back to the window asks whether the share went out.
export type ReturnStep = "idle" | "opened" | "asking";
export type ReturnEvent = "opened" | "focused" | "answered";

const RETURN_STEPS = {
  idle: { opened: "opened", focused: "idle", answered: "idle" },
  opened: { opened: "opened", focused: "asking", answered: "opened" },
  asking: { opened: "opened", focused: "asking", answered: "idle" },
} as const satisfies Record<ReturnStep, Record<ReturnEvent, ReturnStep>>;

export const nextReturnStep = (step: ReturnStep, event: ReturnEvent): ReturnStep => RETURN_STEPS[step][event];

export type MarkResult = { readonly ok: true; readonly record: ShareRecord } | { readonly ok: false; readonly why: "finished" | "file-missing" };

// `link`: a checked post link (`postLinkOf`), only for a share marked done.
export function markShare(s: Share, status: ShareRecord["status"], at: LocalMs, link?: string): MarkResult {
  if (isMarked(s)) return { ok: false, why: "finished" };
  return { ok: true, record: recordOf(s, status, at, status === "done" ? link : undefined) };
}

// Replies written under the post once it is out; Threads takes them together with it.
const repliesAfter = (s: Share): boolean => s.platform !== "threads" && s.entry.replies.length > 0;

// Bluesky has no scheduler of its own. A post whose time has come is shared, not scheduled, and one with a file missing
// could not have been given to the platform from here. One with replies to write under it is shared by hand, or nothing
// would remind of them.
export const canSchedule = (s: Share, now: LocalMs): boolean => s.platform !== "bluesky" && !repliesAfter(s) && !isMarked(s) && !s.blockers.includes("file-missing") && now < outBy(s.plannedAt);

// Marks a post as scheduled on its platform for its planned time, or, for one changed since, that the platform's copy
// was brought up to date.
export function markScheduled(s: Share, at: LocalMs, sizeOf: (f: ContentFile) => number | undefined): MarkResult {
  if (isMarked(s) && !isStale(s)) return { ok: false, why: "finished" };
  const scheduled = printOf(s.entry, sizeOf);
  return scheduled === null ? { ok: false, why: "file-missing" } : { ok: true, record: { ...recordOf(s, "done", at), scheduled } };
}
