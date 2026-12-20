import type { ParseResult } from "./app-info.ts";
import type { BrandId } from "./shares.ts";

// A board: idea cards and images placed freely, and frames that group them (plan 12). The same file is written by
// Postbell and by an AI app through `postbell --mcp` (`src-tauri/src/board.rs` checks the same limits).
export type CardId = string & { readonly __card: unique symbol };
export type FrameId = string & { readonly __frame: unique symbol };
export type ImageId = string & { readonly __image: unique symbol };
export type ItemId = CardId | FrameId | ImageId;

// Who made an item: an AI app's are marked so the designer sees them.
export type By = "user" | "ai";
// A label color for a card or frame; none when absent.
export const COLORS = ["red", "yellow", "green", "purple"] as const;
export type Color = (typeof COLORS)[number];
const isColor = (v: unknown): v is Color => COLORS.includes(v as Color);

// A post the designer asked for from a card or frame: requested until an AI app writes it with `create_post`, then made,
// naming the brand and the post it wrote.
export type PostRequest = { readonly state: "requested" } | { readonly state: "made"; readonly brand: BrandId; readonly post: string };

export type Card = {
  readonly id: CardId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly text: string;
  readonly by: By;
  readonly color?: Color;
  readonly post?: PostRequest;
};

// `file` names an image the shell keeps in `boards/files`; `flip` mirrors it left to right.
export type Image = {
  readonly id: ImageId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly file: string;
  readonly flip: boolean;
  readonly by: By;
};

export type Frame = {
  readonly id: FrameId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly title: string;
  readonly color?: Color;
  readonly post?: PostRequest;
};

export type Board = { readonly cards: readonly Card[]; readonly frames: readonly Frame[]; readonly images: readonly Image[] };
// One general board, and one per brand.
export type BoardName = "general" | BrandId;
// The file as the shell read it: no text when the board was never written; `rev` names this text for the next write.
export type BoardText = { readonly text: string | null; readonly rev: string | null };
// An image the shell stored: its file name and its size in pixels.
export type StoredImage = { readonly file: string; readonly width: number; readonly height: number };

export function parseBoardText(raw: unknown): BoardText | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { text, rev } = raw as Record<string, unknown>;
  const ok = (v: unknown) => v === null || typeof v === "string";
  return ok(text) && ok(rev) && (text === null) === (rev === null) ? { text: text as string | null, rev: rev as string | null } : null;
}

export const isImageFile = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{16}\.(?:png|jpg|webp|gif)$/.test(s);

export function parseStoredImage(raw: unknown): StoredImage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { file, width, height } = raw as Record<string, unknown>;
  const px = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;
  return isImageFile(file) && px(width) && px(height) ? { file, width, height } : null;
}

// Version 2 adds `post` to cards and frames; a version 1 file is still read, and is written back as version 2.
export const BOARD_VERSION = 2;
export const EMPTY_BOARD: Board = { cards: [], frames: [], images: [] };
// Limits a hostile or broken file cannot get past.
export const LIMITS = { cards: 500, frames: 100, images: 300, text: 2000, title: 120, coord: 100_000, cardW: [120, 640], frameSide: [160, 8000], imageSide: [16, 8000] } as const;
export const CARD_W = 240;
// Card height is the text's; a frame holds a card or image when its top middle point is inside it.
const ID = /^[A-Za-z0-9_-]{1,40}$/;

const finite = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const text = (v: unknown, max: number): v is string => typeof v === "string" && [...v].length <= max;
const place = (x: unknown, y: unknown) => finite(x, -LIMITS.coord, LIMITS.coord) && finite(y, -LIMITS.coord, LIMITS.coord);
// A brand or post id as `postbell --mcp` takes it: lowercase letters and digits joined by single hyphens.
const key = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);

// Absent stays absent; a broken one is null, which refuses the whole file.
function parsePost(raw: unknown): { readonly post?: PostRequest } | null {
  if (raw === undefined) return {};
  if (typeof raw !== "object" || raw === null) return null;
  const { state, brand, post, ...rest } = raw as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  if (state === "requested" && brand === undefined && post === undefined) return { post: { state } };
  return state === "made" && key(brand, 40) && key(post, 80) ? { post: { state, brand: brand as BrandId, post } } : null;
}

function parseCard(raw: unknown): Card | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, x, y, w, text: t, by, color, post, ...rest } = raw as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  if (typeof id !== "string" || !ID.test(id) || !place(x, y) || !finite(w, LIMITS.cardW[0], LIMITS.cardW[1])) return null;
  if (!text(t, LIMITS.text) || (by !== "user" && by !== "ai") || (color !== undefined && !isColor(color))) return null;
  const asked = parsePost(post);
  if (!asked) return null;
  return { id: id as CardId, x: x as number, y: y as number, w, text: t, by, ...(color === undefined ? {} : { color }), ...asked };
}

function parseImage(raw: unknown): Image | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, x, y, w, h, file, flip, by, ...rest } = raw as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  const [min, max] = LIMITS.imageSide;
  if (typeof id !== "string" || !ID.test(id) || !place(x, y) || !finite(w, min, max) || !finite(h, min, max)) return null;
  if (!isImageFile(file) || typeof flip !== "boolean" || (by !== "user" && by !== "ai")) return null;
  return { id: id as ImageId, x: x as number, y: y as number, w, h, file, flip, by };
}

function parseFrame(raw: unknown): Frame | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, x, y, w, h, title, color, post, ...rest } = raw as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  const [min, max] = LIMITS.frameSide;
  if (typeof id !== "string" || !ID.test(id) || !place(x, y) || !finite(w, min, max) || !finite(h, min, max)) return null;
  if (!text(title, LIMITS.title) || (color !== undefined && !isColor(color))) return null;
  const asked = parsePost(post);
  if (!asked) return null;
  return { id: id as FrameId, x: x as number, y: y as number, w, h, title, ...(color === undefined ? {} : { color }), ...asked };
}

export function parseBoard(json: string): ParseResult<Board> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, code: "BOARD_INVALID" };
  }
  if (typeof raw !== "object" || raw === null) return { ok: false, code: "BOARD_INVALID" };
  const { version, cards, frames, images, ...rest } = raw as Record<string, unknown>;
  if (version !== 1 && version !== BOARD_VERSION) return { ok: false, code: "BOARD_VERSION" };
  if (Object.keys(rest).length > 0 || !Array.isArray(cards) || !Array.isArray(frames) || !Array.isArray(images)) return { ok: false, code: "BOARD_INVALID" };
  if (cards.length > LIMITS.cards || frames.length > LIMITS.frames || images.length > LIMITS.images) return { ok: false, code: "BOARD_TOO_BIG" };
  const c = cards.map(parseCard);
  const f = frames.map(parseFrame);
  const i = images.map(parseImage);
  if (c.includes(null) || f.includes(null) || i.includes(null)) return { ok: false, code: "BOARD_INVALID" };
  const ids = [...c, ...f, ...i].map((k) => k!.id as string);
  if (new Set(ids).size !== ids.length) return { ok: false, code: "BOARD_INVALID" };
  return { ok: true, value: { cards: c as Card[], frames: f as Frame[], images: i as Image[] } };
}

export const serializeBoard = (b: Board): string => JSON.stringify({ version: BOARD_VERSION, cards: b.cards, frames: b.frames, images: b.images }, null, 2) + "\n";

type Placed = { readonly x: number; readonly y: number; readonly w: number };

// The frame that holds an item: the smallest one its top middle point is inside, and of equal ones the last, which is
// drawn on top (a duplicated frame holds the copies laid over the original's), as in `holder_at` in board.rs.
export function holderOf(b: Board, item: Placed): Frame | undefined {
  const x = item.x + item.w / 2;
  return b.frames.filter((f) => x >= f.x && x <= f.x + f.w && item.y >= f.y && item.y <= f.y + f.h).reduce<Frame | undefined>((best, f) => (!best || f.w * f.h <= best.w * best.h ? f : best), undefined);
}

export const cardsIn = (b: Board, frame: FrameId): readonly Card[] => b.cards.filter((c) => holderOf(b, c)?.id === frame);
export const imagesIn = (b: Board, frame: FrameId): readonly Image[] => b.images.filter((i) => holderOf(b, i)?.id === frame);

// The frame a frame sits in: the smallest larger one its top middle point is inside, as in `parent_of` in board.rs. Only a
// larger frame holds another, so two frames never hold each other.
export function parentOf(b: Board, g: Frame): Frame | undefined {
  const x = g.x + g.w / 2;
  return b.frames.filter((f) => f.w * f.h > g.w * g.h && x >= f.x && x <= f.x + f.w && g.y >= f.y && g.y <= f.y + f.h).reduce<Frame | undefined>((best, f) => (!best || f.w * f.h <= best.w * best.h ? f : best), undefined);
}

const clampCoord = (v: number) => Math.max(-LIMITS.coord, Math.min(LIMITS.coord, Math.round(v)));
const cut = (s: string, max: number) => [...s].slice(0, max).join("");

export function addCard(b: Board, card: Card): Board {
  if (b.cards.length >= LIMITS.cards) return b;
  return { ...b, cards: [...b.cards, { ...card, x: clampCoord(card.x), y: clampCoord(card.y), text: cut(card.text, LIMITS.text) }] };
}

export function editCard(b: Board, id: CardId, value: string): Board {
  return { ...b, cards: b.cards.map((c) => (c.id === id ? { ...c, text: cut(value, LIMITS.text) } : c)) };
}

export function moveCard(b: Board, id: CardId, x: number, y: number): Board {
  return { ...b, cards: b.cards.map((c) => (c.id === id ? { ...c, x: clampCoord(x), y: clampCoord(y) } : c)) };
}

// An image keeps its shape: a picture `width` x `height` gets `w` and the matching height, within the limits.
export function sizeOf(width: number, height: number, w: number): { readonly w: number; readonly h: number } {
  const [min, max] = LIMITS.imageSide;
  const ratio = height / width;
  const fit = Math.max(min / Math.min(1, ratio), Math.min(max / Math.max(1, ratio), w));
  return { w: Math.round(fit), h: Math.max(min, Math.round(fit * ratio)) };
}

export function addImage(b: Board, image: Image): Board {
  if (b.images.length >= LIMITS.images) return b;
  return { ...b, images: [...b.images, { ...image, x: clampCoord(image.x), y: clampCoord(image.y) }] };
}

export function moveImage(b: Board, id: ImageId, x: number, y: number): Board {
  return { ...b, images: b.images.map((i) => (i.id === id ? { ...i, x: clampCoord(x), y: clampCoord(y) } : i)) };
}

// Resizing keeps the image's shape: the height follows the width.
export function resizeImage(b: Board, id: ImageId, w: number): Board {
  return { ...b, images: b.images.map((i) => (i.id === id ? { ...i, ...sizeOf(i.w, i.h, w) } : i)) };
}

export function flipImage(b: Board, id: ImageId): Board {
  return { ...b, images: b.images.map((i) => (i.id === id ? { ...i, flip: !i.flip } : i)) };
}

export function removeItems(b: Board, ids: ReadonlySet<string>): Board {
  return { cards: b.cards.filter((c) => !ids.has(c.id)), frames: b.frames.filter((f) => !ids.has(f.id)), images: b.images.filter((i) => !ids.has(i.id)) };
}

// The items `ids` names, with what a named frame holds.
// The items `ids` names with what each named frame holds, and what the frames in it hold, all the way down.
export function withHeld(b: Board, ids: ReadonlySet<string>): ReadonlySet<string> {
  const all = new Set(ids);
  const open = b.frames.filter((f) => ids.has(f.id));
  for (let f = open.pop(); f; f = open.pop()) {
    for (const k of [...cardsIn(b, f.id), ...imagesIn(b, f.id)]) all.add(k.id);
    for (const g of b.frames) if (!all.has(g.id) && parentOf(b, g)?.id === f.id) (all.add(g.id), open.push(g));
  }
  return all;
}

// Only the items `ids` names, with what a named frame holds: what a copy takes.
export function pick(b: Board, ids: ReadonlySet<string>): Board {
  const all = withHeld(b, ids);
  return { cards: b.cards.filter((k) => all.has(k.id)), frames: b.frames.filter((k) => all.has(k.id)), images: b.images.filter((k) => all.has(k.id)) };
}

// Adds every item of `from` to `to`, moved by `dx`, `dy`, as the designer's own and under new ids that `id` makes from
// each kind's prefix; the new ids come back so they can be selected. Items past a limit are left out. A copy asks for no
// post: a request and its link belong to the item they were made from.
export function copyItems(to: Board, from: Board, id: (prefix: "u" | "f" | "i") => string, dx: number, dy: number): { readonly board: Board; readonly ids: ReadonlySet<string> } {
  const made = new Set<string>();
  let next = to;
  const keep = (n: Board, nid: string) => {
    if (n !== next) made.add(nid);
    next = n;
  };
  for (const { post: _asked, ...f } of from.frames) {
    const nid = id("f") as FrameId;
    keep(addFrame(next, { ...f, id: nid, x: f.x + dx, y: f.y + dy }), nid);
  }
  for (const { post: _asked, ...c } of from.cards) {
    const nid = id("u") as CardId;
    keep(addCard(next, { ...c, id: nid, x: c.x + dx, y: c.y + dy, by: "user" }), nid);
  }
  for (const i of from.images) {
    const nid = id("i") as ImageId;
    keep(addImage(next, { ...i, id: nid, x: i.x + dx, y: i.y + dy, by: "user" }), nid);
  }
  return { board: next, ids: made };
}

export type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

// Each item's box; a card's height is the one shown, which `heights` gives (its text decides it).
export function boxesOf(b: Board, ids: ReadonlySet<string>, heights: ReadonlyMap<string, number>): Map<string, Box> {
  const out = new Map<string, Box>();
  for (const c of b.cards) if (ids.has(c.id)) out.set(c.id, { x: c.x, y: c.y, w: c.w, h: heights.get(c.id) ?? 0 });
  for (const k of [...b.frames, ...b.images]) if (ids.has(k.id)) out.set(k.id, k);
  return out;
}

export function bounds(boxes: Iterable<Box>): Box | null {
  const all = [...boxes];
  if (all.length === 0) return null;
  const x = Math.min(...all.map((k) => k.x));
  const y = Math.min(...all.map((k) => k.y));
  return { x, y, w: Math.max(...all.map((k) => k.x + k.w)) - x, h: Math.max(...all.map((k) => k.y + k.h)) - y };
}

export type Align = "left" | "center" | "right" | "top" | "middle" | "bottom";

// Lines the items up on one edge or the middle of the box around them; a frame takes what it holds along.
export function alignItems(b: Board, ids: ReadonlySet<string>, how: Align, heights: ReadonlyMap<string, number>): Board {
  const boxes = boxesOf(b, ids, heights);
  const all = bounds(boxes.values());
  if (!all || boxes.size < 2) return b;
  let next = b;
  for (const [id, k] of boxes) {
    const dx = how === "left" ? all.x - k.x : how === "center" ? all.x + all.w / 2 - (k.x + k.w / 2) : how === "right" ? all.x + all.w - (k.x + k.w) : 0;
    const dy = how === "top" ? all.y - k.y : how === "middle" ? all.y + all.h / 2 - (k.y + k.h / 2) : how === "bottom" ? all.y + all.h - (k.y + k.h) : 0;
    if (dx !== 0 || dy !== 0) next = moveItems(next, new Set([id]), dx, dy);
  }
  return next;
}

// Spaces three or more items evenly between the first and the last along one axis, keeping their order.
export function distributeItems(b: Board, ids: ReadonlySet<string>, axis: "x" | "y", heights: ReadonlyMap<string, number>): Board {
  const boxes = [...boxesOf(b, ids, heights)].sort(([, p], [, q]) => (axis === "x" ? p.x - q.x : p.y - q.y));
  if (boxes.length < 3) return b;
  const size = (k: Box) => (axis === "x" ? k.w : k.h);
  const start = (k: Box) => (axis === "x" ? k.x : k.y);
  const first = boxes[0]![1];
  const last = boxes.at(-1)![1];
  const gap = (start(last) + size(last) - start(first) - boxes.reduce((s, [, k]) => s + size(k), 0)) / (boxes.length - 1);
  let at = start(first);
  let next = b;
  for (const [id, k] of boxes) {
    const d = Math.round(at - start(k));
    if (d !== 0) next = moveItems(next, new Set([id]), axis === "x" ? d : 0, axis === "y" ? d : 0);
    at += size(k) + gap;
  }
  return next;
}

// Cards and images are drawn in list order, so the last of its kind is on top; frames stay below them, larger first.
export function restack(b: Board, ids: ReadonlySet<string>, front: boolean): Board {
  const order = <T extends { readonly id: string }>(list: readonly T[]): T[] => {
    const moved = list.filter((k) => ids.has(k.id));
    const rest = list.filter((k) => !ids.has(k.id));
    return front ? [...rest, ...moved] : [...moved, ...rest];
  };
  return { ...b, cards: order(b.cards), images: order(b.images) };
}

// Sets the label color of the named cards and frames; null takes it off.
export function colorItems(b: Board, ids: ReadonlySet<string>, color: Color | null): Board {
  const paint = <T extends { readonly id: string; readonly color?: Color }>(k: T): T => {
    if (!ids.has(k.id)) return k;
    const { color: _old, ...rest } = k;
    return (color === null ? rest : { ...rest, color }) as T;
  };
  return { ...b, cards: b.cards.map(paint), frames: b.frames.map(paint) };
}

// Asks for a post from the card or frame `id`, or takes the ask and its link off (null).
export function askPost(b: Board, id: CardId | FrameId, post: PostRequest | null): Board {
  const mark = <T extends { readonly id: string; readonly post?: PostRequest }>(k: T): T => {
    if (k.id !== id) return k;
    const { post: _old, ...rest } = k;
    return (post === null ? rest : { ...rest, post }) as T;
  };
  return { ...b, cards: b.cards.map(mark), frames: b.frames.map(mark) };
}

// A card line that is a to-do: «- [ ] text» or «- [x] text».
export const TODO = /^(\s*[-*] \[)([ xX])(\] )/;

// Ticks or unticks the to-do on line `line` of the card's text.
export function toggleTodo(b: Board, id: CardId, line: number): Board {
  const c = b.cards.find((k) => k.id === id);
  if (!c) return b;
  const lines = c.text.split("\n");
  const m = TODO.exec(lines[line] ?? "");
  if (!m) return b;
  lines[line] = lines[line]!.replace(TODO, `$1${m[2] === " " ? "x" : " "}$3`);
  return editCard(b, id, lines.join("\n"));
}

export function addFrame(b: Board, frame: Frame): Board {
  if (b.frames.length >= LIMITS.frames) return b;
  return { ...b, frames: [...b.frames, { ...frame, x: clampCoord(frame.x), y: clampCoord(frame.y) }] };
}

// Moving a frame moves what it holds with it, frames in it included.
export function moveFrame(b: Board, id: FrameId, x: number, y: number): Board {
  const f = b.frames.find((fr) => fr.id === id);
  if (!f) return b;
  return moveItems(b, new Set([id]), clampCoord(x) - f.x, clampCoord(y) - f.y);
}

// Moves several items by the same step; a frame takes what it holds, and an item held by a moved frame moves once.
export function moveItems(b: Board, ids: ReadonlySet<string>, dx: number, dy: number): Board {
  const all = withHeld(b, ids);
  const shift = <T extends { readonly id: string; readonly x: number; readonly y: number }>(k: T): T => (all.has(k.id) ? { ...k, x: clampCoord(k.x + dx), y: clampCoord(k.y + dy) } : k);
  return { cards: b.cards.map(shift), images: b.images.map(shift), frames: b.frames.map(shift) };
}

export function resizeFrame(b: Board, id: FrameId, w: number, h: number): Board {
  const [min, max] = LIMITS.frameSide;
  const side = (v: number) => Math.max(min, Math.min(max, Math.round(v)));
  return { ...b, frames: b.frames.map((f) => (f.id === id ? { ...f, w: side(w), h: side(h) } : f)) };
}

export function renameFrame(b: Board, id: FrameId, title: string): Board {
  return { ...b, frames: b.frames.map((f) => (f.id === id ? { ...f, title: cut(title, LIMITS.title) } : f)) };
}
