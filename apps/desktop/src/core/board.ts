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

export type Card = {
  readonly id: CardId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly text: string;
  readonly by: By;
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

export const BOARD_VERSION = 1;
export const EMPTY_BOARD: Board = { cards: [], frames: [], images: [] };
// Limits a hostile or broken file cannot get past.
export const LIMITS = { cards: 500, frames: 100, images: 300, text: 2000, title: 120, coord: 100_000, cardW: [120, 640], frameSide: [160, 8000], imageSide: [16, 8000] } as const;
export const CARD_W = 240;
// Card height is the text's; a frame holds a card or image when its top middle point is inside it.
const ID = /^[A-Za-z0-9_-]{1,40}$/;

const finite = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const text = (v: unknown, max: number): v is string => typeof v === "string" && [...v].length <= max;
const place = (x: unknown, y: unknown) => finite(x, -LIMITS.coord, LIMITS.coord) && finite(y, -LIMITS.coord, LIMITS.coord);

function parseCard(raw: unknown): Card | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, x, y, w, text: t, by, ...rest } = raw as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  if (typeof id !== "string" || !ID.test(id) || !place(x, y) || !finite(w, LIMITS.cardW[0], LIMITS.cardW[1])) return null;
  if (!text(t, LIMITS.text) || (by !== "user" && by !== "ai")) return null;
  return { id: id as CardId, x: x as number, y: y as number, w, text: t, by };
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
  const { id, x, y, w, h, title, ...rest } = raw as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  const [min, max] = LIMITS.frameSide;
  if (typeof id !== "string" || !ID.test(id) || !place(x, y) || !finite(w, min, max) || !finite(h, min, max)) return null;
  if (!text(title, LIMITS.title)) return null;
  return { id: id as FrameId, x: x as number, y: y as number, w, h, title };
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
  if (version !== BOARD_VERSION) return { ok: false, code: "BOARD_VERSION" };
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

// The frame that holds an item: the smallest one its top middle point is inside, as in `holder_at` in board.rs.
export function holderOf(b: Board, item: Placed): Frame | undefined {
  const x = item.x + item.w / 2;
  return b.frames.filter((f) => x >= f.x && x <= f.x + f.w && item.y >= f.y && item.y <= f.y + f.h).sort((p, q) => p.w * p.h - q.w * q.h)[0];
}

export const cardsIn = (b: Board, frame: FrameId): readonly Card[] => b.cards.filter((c) => holderOf(b, c)?.id === frame);
export const imagesIn = (b: Board, frame: FrameId): readonly Image[] => b.images.filter((i) => holderOf(b, i)?.id === frame);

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

// Copies the items `ids` names, with what a copied frame holds, `step` to the right and down, as the designer's own.
// `id` makes each new id from its kind's prefix; the copies' ids come back so they can be selected.
export function duplicateItems(b: Board, ids: ReadonlySet<string>, id: (prefix: "u" | "f" | "i") => string, step: number): { readonly board: Board; readonly ids: ReadonlySet<string> } {
  const all = new Set(ids);
  for (const f of b.frames) if (ids.has(f.id)) for (const k of [...cardsIn(b, f.id), ...imagesIn(b, f.id)]) all.add(k.id);
  const made = new Set<string>();
  let next = b;
  const keep = (n: Board, nid: string) => {
    if (n !== next) made.add(nid);
    next = n;
  };
  for (const f of b.frames.filter((k) => all.has(k.id))) {
    const nid = id("f") as FrameId;
    keep(addFrame(next, { ...f, id: nid, x: f.x + step, y: f.y + step }), nid);
  }
  for (const c of b.cards.filter((k) => all.has(k.id))) {
    const nid = id("u") as CardId;
    keep(addCard(next, { ...c, id: nid, x: c.x + step, y: c.y + step, by: "user" }), nid);
  }
  for (const i of b.images.filter((k) => all.has(k.id))) {
    const nid = id("i") as ImageId;
    keep(addImage(next, { ...i, id: nid, x: i.x + step, y: i.y + step, by: "user" }), nid);
  }
  return { board: next, ids: made };
}

export function addFrame(b: Board, frame: Frame): Board {
  if (b.frames.length >= LIMITS.frames) return b;
  return { ...b, frames: [...b.frames, { ...frame, x: clampCoord(frame.x), y: clampCoord(frame.y) }] };
}

// Moving a frame moves the cards and images it holds with it.
export function moveFrame(b: Board, id: FrameId, x: number, y: number): Board {
  const f = b.frames.find((fr) => fr.id === id);
  if (!f) return b;
  const dx = clampCoord(x) - f.x;
  const dy = clampCoord(y) - f.y;
  const held = new Set<string>([...cardsIn(b, id), ...imagesIn(b, id)].map((k) => k.id));
  const shift = <T extends { readonly id: string; readonly x: number; readonly y: number }>(k: T): T => (held.has(k.id) ? { ...k, x: clampCoord(k.x + dx), y: clampCoord(k.y + dy) } : k);
  return {
    cards: b.cards.map(shift),
    images: b.images.map(shift),
    frames: b.frames.map((fr) => (fr.id === id ? { ...fr, x: f.x + dx, y: f.y + dy } : fr)),
  };
}

// Moves several items by the same step; a frame takes what it holds, and an item held by a moved frame moves once.
export function moveItems(b: Board, ids: ReadonlySet<string>, dx: number, dy: number): Board {
  const all = new Set(ids);
  for (const f of b.frames) if (ids.has(f.id)) for (const k of [...cardsIn(b, f.id), ...imagesIn(b, f.id)]) all.add(k.id);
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
