import type { ContentFile } from "./manifest.ts";
import type { FileStamp } from "./packages.ts";
import type { Sha256 } from "./sha256.ts";

// Instagram crops every page of a post to the first page's shape; the designer can crop a page of another shape in
// Postbell instead. The crop is kept in Postbell's data folder (`src-tauri/src/crop.rs`), never in the package.

// A rectangle in an image's pixels, whole numbers.
export type Rect = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
// `source`: the page file's sha256, so a crop follows the file's bytes, not its name; `file`: the stored image, `w`×`h`.
export type Crop = Rect & { readonly source: Sha256; readonly file: string };
// The page a crop is for: `path` in the package at `dir` of the brand folder `folder`, as last scanned.
export type CropTarget = Rect & { readonly folder: string; readonly dir: string; readonly path: string; readonly stamp: FileStamp | null };
// A package's crops by page file path.
export type PageCrops = ReadonlyMap<string, Crop>;
export const NO_CROPS: PageCrops = new Map();

type Shape = { readonly width: number; readonly height: number };

// Shapes within 1% of each other count as the same.
export const sameShape = (a: Shape, b: Shape) => Math.abs(a.width * b.height - b.width * a.height) <= 0.01 * b.width * a.height;

export type PageShapes = {
  // The pages, counted from 1, whose shape differs from the first page's and that no crop fixes.
  readonly odd: readonly number[];
  // The pages shown cropped: a page of another shape whose crop has the first page's shape.
  readonly cropped: ReadonlyMap<number, Crop>;
};

// A crop made for an earlier first page of another shape does not count, and the page is odd again.
export function pageShapes(pages: readonly ContentFile[], crops: PageCrops): PageShapes {
  const lead = pages[0];
  const odd: number[] = [];
  const cropped = new Map<number, Crop>();
  if (!lead) return { odd, cropped };
  pages.forEach((f, i) => {
    if (sameShape(f, lead)) return;
    const c = crops.get(f.path);
    if (c && f.kind === "image" && sameShape({ width: c.w, height: c.h }, lead)) cropped.set(i + 1, c);
    else odd.push(i + 1);
  });
  return { odd, cropped };
}

const SHA = /^[0-9a-f]{64}$/;
const FILE = /^[0-9a-f]{16}\.(png|jpg)$/;
const px = (v: unknown, min: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min;

export function parseCrop(raw: unknown): Crop | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { source, file, x, y, w, h } = raw as Record<string, unknown>;
  if (typeof source !== "string" || !SHA.test(source) || typeof file !== "string" || !FILE.test(file)) return null;
  return px(x, 0) && px(y, 0) && px(w, 1) && px(h, 1) ? { source: source as Sha256, file, x, y, w, h } : null;
}

// The shell's answer to `crops.find`: one crop or null per path asked.
export function parseFoundCrops(raw: unknown, n: number): readonly (Crop | null)[] | null {
  if (!Array.isArray(raw) || raw.length !== n) return null;
  const list = raw.map((c: unknown) => (c === null ? null : parseCrop(c)));
  return list.every((c, i) => c !== null || raw[i] === null) ? list : null;
}

// The largest rectangle of `ratio` (width / height) in a `sw`×`sh` image, centred.
export function largestRect(sw: number, sh: number, ratio: number): Rect {
  const w = Math.min(sw, Math.round(sh * ratio));
  const h = Math.min(sh, Math.round(w / ratio));
  return { x: Math.floor((sw - w) / 2), y: Math.floor((sh - h) / 2), w, h };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// `r` moved by `dx`, `dy` pixels, kept inside the image.
export function moveRect(r: Rect, dx: number, dy: number, sw: number, sh: number): Rect {
  return { ...r, x: clamp(Math.round(r.x + dx), 0, sw - r.w), y: clamp(Math.round(r.y + dy), 0, sh - r.h) };
}

// The corner a pointer drags; the opposite one stays where it is.
export type Corner = "nw" | "ne" | "sw" | "se";

// `r` at `w` pixels wide and `ratio`, kept inside the image and at least a tenth of the largest rectangle's width.
// From a corner the opposite corner stays; with none the centre does, as near as the image's edges allow.
export function resizeRect(r: Rect, w: number, ratio: number, sw: number, sh: number, corner: Corner | null = null): Rect {
  const largest = largestRect(sw, sh, ratio);
  const west = corner === "nw" || corner === "sw";
  const north = corner === "nw" || corner === "ne";
  // From a corner, the room the fixed corner leaves in the drag's direction.
  const ax = west ? r.x + r.w : r.x;
  const ay = north ? r.y + r.h : r.y;
  const room = corner === null ? largest.w : Math.min(west ? ax : sw - ax, (north ? ay : sh - ay) * ratio, largest.w);
  const nw = clamp(Math.round(w), Math.min(Math.max(1, Math.round(largest.w / 10)), Math.floor(room)), Math.floor(room));
  const nh = Math.min(sh, Math.max(1, Math.round(nw / ratio)));
  const x = corner === null ? r.x + (r.w - nw) / 2 : west ? ax - nw : ax;
  const y = corner === null ? r.y + (r.h - nh) / 2 : north ? ay - nh : ay;
  return { x: clamp(Math.round(x), 0, sw - nw), y: clamp(Math.round(y), 0, sh - nh), w: nw, h: nh };
}

// The pointer at `px`, `py` in image pixels drags `corner`: the width that reaches it, along whichever side it is farther.
export function dragWidth(r: Rect, corner: Corner, px: number, py: number, ratio: number): number {
  const ax = corner === "nw" || corner === "sw" ? r.x + r.w : r.x;
  const ay = corner === "nw" || corner === "ne" ? r.y + r.h : r.y;
  return Math.max(Math.abs(px - ax), Math.abs(py - ay) * ratio);
}

// The page files of a content worth asking the shell about: Instagram images of another shape than their post's first page.
export function cropCandidates(entries: readonly { readonly platform: string; readonly files: readonly ContentFile[] }[]): readonly string[] {
  const pages = entries.flatMap((e) => (e.platform === "instagram-post" ? pageShapes(e.files, NO_CROPS).odd.map((n) => e.files[n - 1]!) : []));
  return [...new Set(pages.filter((f) => f.kind === "image").map((f) => f.path))];
}
