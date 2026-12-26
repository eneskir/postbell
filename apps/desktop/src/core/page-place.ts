import type { PageCheck, Keep, Move } from "./pages.ts";

export type Size = { readonly width: number; readonly height: number };
export type Box = Size & { readonly x: number; readonly y: number };

// Where a photo stands on the page and how much of it is enlarged; `subject` is its main subject on the page.
export type Placed = Box & { readonly scale: number; readonly subject: Box };

// The room the main subject takes of the free area, and how far a photo is enlarged to bring the subject closer.
const SUBJECT_ROOM = 0.92;
const CLOSER_MAX = 1.35;
const ENLARGE_MAX = 1.25;

const between = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

// Places a photo so that it covers `area` and its main subject stands in the middle of `free`, the part of the area that
// no text covers. The photo's edge never comes inside the area.
export function placePhoto(photo: Size, keep: Keep, area: Box, free: Box, move?: Move): Placed {
  const cover = Math.max(area.width / photo.width, area.height / photo.height);
  const subject = { width: (keep.right - keep.left) * photo.width, height: (keep.bottom - keep.top) * photo.height };
  const closer = Math.min((free.width * SUBJECT_ROOM) / subject.width, (free.height * SUBJECT_ROOM) / subject.height, cover * CLOSER_MAX, ENLARGE_MAX);
  const scale = Math.max(cover, Math.max(cover, closer) * (move?.zoom ?? 1));
  const width = photo.width * scale;
  const height = photo.height * scale;
  const toX = free.x + free.width / 2 - ((keep.left + keep.right) / 2) * width + (move?.x ?? 0) * area.width;
  const toY = free.y + free.height / 2 - ((keep.top + keep.bottom) / 2) * height + (move?.y ?? 0) * area.height;
  const x = between(toX, area.x + area.width - width, area.x);
  const y = between(toY, area.y + area.height - height, area.y);
  return { x, y, width, height, scale, subject: { x: x + keep.left * width, y: y + keep.top * height, width: subject.width * scale, height: subject.height * scale } };
}

// The share of `a` that `b` covers.
export function shareIn(a: Box, b: Box): number {
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return (width * height) / (a.width * a.height);
}

const SUBJECT_SEEN = 0.93;
const SUBJECT_COVERED = 0.1;
const SOFT = 1.3;
const SMALL_PHOTO = 0.3;

const percent = (share: number): number => Math.round(share * 100);

export const softCheck = (scale: number): PageCheck[] => (scale > SOFT ? [{ code: "soft", value: Math.round(scale * 10) / 10 }] : []);

// `texts` are the boxes of the texts that stand on the photo.
export function photoChecks(photo: Placed, area: Box, texts: readonly Box[], page: Size): PageCheck[] {
  const seen = shareIn(photo.subject, area);
  const covered = Math.max(0, ...texts.map((t) => shareIn(photo.subject, t)));
  return [
    ...(seen < SUBJECT_SEEN ? [{ code: "cut", value: percent(1 - seen) } as const] : []),
    ...(covered > SUBJECT_COVERED ? [{ code: "covered", value: percent(covered) } as const] : []),
    ...softCheck(photo.scale),
    ...(area.height < page.height * SMALL_PHOTO ? [{ code: "small-photo", value: Math.max(0, Math.round(area.height)) } as const] : []),
  ];
}
