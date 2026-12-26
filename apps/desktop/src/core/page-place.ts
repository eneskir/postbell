import type { PageCheck, Keep, Move } from "./pages.ts";

export type Size = { readonly width: number; readonly height: number };
export type Box = Size & { readonly x: number; readonly y: number };

// Where a photo stands on the page and how much of it is enlarged. `subject` is its main subject on the page, null when
// nobody named one. `move` is the change that gives this very place: what the photo's edges refused is not in it.
export type Placed = Box & { readonly scale: number; readonly subject: Box | null; readonly move: Move };

// A photo and the room it is placed in: the area it covers, and the part of that no text covers.
export type Spot = { readonly photo: Size; readonly keep: Keep | null; readonly area: Box; readonly free: Box };

// The room the main subject takes of the free area, and how far a photo is enlarged to bring the subject closer.
const SUBJECT_ROOM = 0.92;
const CLOSER_MAX = 1.35;
const ENLARGE_MAX = 1.25;

const WHOLE: Keep = { left: 0, top: 0, right: 1, bottom: 1 };
const NO_MOVE: Move = { x: 0, y: 0, zoom: 1 };

// The most a photo is moved, as the pages file has it.
const FARTHEST = 20;
// A text that leaves its photo no room gives an area without a height.
const shareOf = (v: number, side: number): number => (side > 0 ? between(v / side, -FARTHEST, FARTHEST) : 0);

const between = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

// How large a photo is at least, so that it covers the area, and how large it is when nobody changed it.
function scales({ photo, keep, area, free }: Spot): { readonly cover: number; readonly own: number } {
  const { left, top, right, bottom } = keep ?? WHOLE;
  const cover = Math.max(area.width / photo.width, area.height / photo.height);
  const closer = Math.min((free.width * SUBJECT_ROOM) / ((right - left) * photo.width), (free.height * SUBJECT_ROOM) / ((bottom - top) * photo.height), cover * CLOSER_MAX, ENLARGE_MAX);
  return { cover, own: Math.max(cover, closer) };
}

// The photo's corner at a scale when its main subject stands in the middle of the free part.
function cornerAt({ photo, keep, free }: Spot, scale: number): { readonly x: number; readonly y: number } {
  const { left, top, right, bottom } = keep ?? WHOLE;
  return { x: free.x + free.width / 2 - ((left + right) / 2) * photo.width * scale, y: free.y + free.height / 2 - ((top + bottom) / 2) * photo.height * scale };
}

// Places a photo so that it covers its area and its main subject stands in the middle of the free part. The photo's edge
// never comes inside the area.
export function placePhoto(spot: Spot, move: Move = NO_MOVE): Placed {
  const { photo, keep, area } = spot;
  const { cover, own } = scales(spot);
  const scale = Math.max(cover, own * move.zoom);
  const width = photo.width * scale;
  const height = photo.height * scale;
  const corner = cornerAt(spot, scale);
  const x = between(corner.x + move.x * area.width, area.x + area.width - width, area.x);
  const y = between(corner.y + move.y * area.height, area.y + area.height - height, area.y);
  return {
    x,
    y,
    width,
    height,
    scale,
    subject: keep && { x: x + keep.left * width, y: y + keep.top * height, width: (keep.right - keep.left) * width, height: (keep.bottom - keep.top) * height },
    move: { x: shareOf(x - corner.x, area.width), y: shareOf(y - corner.y, area.height), zoom: scale / own },
  };
}

export const ZOOM_MAX = 3;
const DIGITS = 10_000;
const rounded = ({ x, y, zoom }: Move): Move => ({ x: Math.round(x * DIGITS) / DIGITS, y: Math.round(y * DIGITS) / DIGITS, zoom: Math.round(zoom * DIGITS) / DIGITS });

// The move after the photo is pulled by so many pixels of the page, as far as its edges let it.
export function pulled(spot: Spot, from: Move | undefined, dx: number, dy: number): Move {
  const { move } = placePhoto(spot, from);
  return rounded(placePhoto(spot, { ...move, x: move.x + shareOf(dx, spot.area.width), y: move.y + shareOf(dy, spot.area.height) }).move);
}

// How much larger a photo is than it has to be to cover its area: from 1 to `ZOOM_MAX`.
export const zoomOf = (spot: Spot, move: Move | undefined): number => placePhoto(spot, move).scale / scales(spot).cover;

// The move after the photo is enlarged that much, with what stands in the middle of the area staying there.
export function zoomed(spot: Spot, from: Move | undefined, zoom: number): Move {
  const { cover, own } = scales(spot);
  const { area } = spot;
  const now = placePhoto(spot, from);
  const scale = cover * between(zoom, 1, ZOOM_MAX);
  const by = scale / now.scale;
  const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const corner = cornerAt(spot, scale);
  const to = { x: shareOf(middle.x - (middle.x - now.x) * by - corner.x, area.width), y: shareOf(middle.y - (middle.y - now.y) * by - corner.y, area.height), zoom: scale / own };
  return rounded(placePhoto(spot, to).move);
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
  const { subject } = photo;
  const seen = subject ? shareIn(subject, area) : 1;
  const covered = subject ? Math.max(0, ...texts.map((t) => shareIn(subject, t))) : 0;
  return [
    ...(seen < SUBJECT_SEEN ? [{ code: "cut", value: percent(1 - seen) } as const] : []),
    ...(covered > SUBJECT_COVERED ? [{ code: "covered", value: percent(covered) } as const] : []),
    ...softCheck(photo.scale),
    ...(area.height < page.height * SMALL_PHOTO ? [{ code: "small-photo", value: Math.max(0, Math.round(area.height)) } as const] : []),
  ];
}
