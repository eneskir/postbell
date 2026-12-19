import type { ParseResult } from "./app-info.ts";
import type { BrandId } from "./shares.ts";

// A board: idea cards placed freely and frames that group them (plan 12). The same file is written by Postbell and by
// an AI app through `postbell --mcp` (`src-tauri/src/board.rs` checks the same limits).
export type CardId = string & { readonly __card: unique symbol };
export type FrameId = string & { readonly __frame: unique symbol };

export type Card = {
  readonly id: CardId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly text: string;
  // Who wrote the card: an AI app's cards are marked so the designer sees them.
  readonly by: "user" | "ai";
};

export type Frame = {
  readonly id: FrameId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly title: string;
};

export type Board = { readonly cards: readonly Card[]; readonly frames: readonly Frame[] };
// One general board, and one per brand.
export type BoardName = "general" | BrandId;
// The file as the shell read it: no text when the board was never written; `rev` names this text for the next write.
export type BoardText = { readonly text: string | null; readonly rev: string | null };

export function parseBoardText(raw: unknown): BoardText | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { text, rev } = raw as Record<string, unknown>;
  const ok = (v: unknown) => v === null || typeof v === "string";
  return ok(text) && ok(rev) && (text === null) === (rev === null) ? { text: text as string | null, rev: rev as string | null } : null;
}

export const BOARD_VERSION = 1;
export const EMPTY_BOARD: Board = { cards: [], frames: [] };
// Limits a hostile or broken file cannot get past; the shell reads at most `MAX_BOARD_BYTES`.
export const LIMITS = { cards: 500, frames: 100, text: 2000, title: 120, coord: 100_000, cardW: [120, 640], frameSide: [160, 8000] } as const;
export const CARD_W = 240;
// Card height is the text's; a frame contains a card when the card's top middle point is inside it.
const ID = /^[A-Za-z0-9_-]{1,40}$/;

const finite = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const text = (v: unknown, max: number): v is string => typeof v === "string" && [...v].length <= max;

function parseCard(raw: unknown): Card | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, x, y, w, text: t, by, ...rest } = raw as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  const c = LIMITS.coord;
  if (typeof id !== "string" || !ID.test(id) || !finite(x, -c, c) || !finite(y, -c, c) || !finite(w, LIMITS.cardW[0], LIMITS.cardW[1])) return null;
  if (!text(t, LIMITS.text) || (by !== "user" && by !== "ai")) return null;
  return { id: id as CardId, x, y, w, text: t, by };
}

function parseFrame(raw: unknown): Frame | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, x, y, w, h, title, ...rest } = raw as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return null;
  const [min, max] = LIMITS.frameSide;
  const c = LIMITS.coord;
  if (typeof id !== "string" || !ID.test(id) || !finite(x, -c, c) || !finite(y, -c, c) || !finite(w, min, max) || !finite(h, min, max)) return null;
  if (!text(title, LIMITS.title)) return null;
  return { id: id as FrameId, x, y, w, h, title };
}

export function parseBoard(json: string): ParseResult<Board> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, code: "BOARD_INVALID" };
  }
  if (typeof raw !== "object" || raw === null) return { ok: false, code: "BOARD_INVALID" };
  const { version, cards, frames, ...rest } = raw as Record<string, unknown>;
  if (version !== BOARD_VERSION) return { ok: false, code: "BOARD_VERSION" };
  if (Object.keys(rest).length > 0 || !Array.isArray(cards) || !Array.isArray(frames)) return { ok: false, code: "BOARD_INVALID" };
  if (cards.length > LIMITS.cards || frames.length > LIMITS.frames) return { ok: false, code: "BOARD_TOO_BIG" };
  const parsedCards = cards.map(parseCard);
  const parsedFrames = frames.map(parseFrame);
  if (parsedCards.includes(null) || parsedFrames.includes(null)) return { ok: false, code: "BOARD_INVALID" };
  const ids = [...parsedCards, ...parsedFrames].map((i) => i!.id as string);
  if (new Set(ids).size !== ids.length) return { ok: false, code: "BOARD_INVALID" };
  return { ok: true, value: { cards: parsedCards as Card[], frames: parsedFrames as Frame[] } };
}

export const serializeBoard = (b: Board): string => JSON.stringify({ version: BOARD_VERSION, cards: b.cards, frames: b.frames }, null, 2) + "\n";

const inside = (f: Frame, c: Card) => {
  const x = c.x + c.w / 2;
  return x >= f.x && x <= f.x + f.w && c.y >= f.y && c.y <= f.y + f.h;
};

// The cards a frame holds; with nested or overlapping frames, a card belongs to the smallest one that holds it.
export function cardsIn(b: Board, frame: FrameId): readonly Card[] {
  const area = (f: Frame) => f.w * f.h;
  return b.cards.filter((c) => {
    const holders = b.frames.filter((f) => inside(f, c)).sort((p, q) => area(p) - area(q));
    return holders[0]?.id === frame;
  });
}

const clampCoord = (v: number) => Math.max(-LIMITS.coord, Math.min(LIMITS.coord, Math.round(v)));

export function addCard(b: Board, card: Card): Board {
  if (b.cards.length >= LIMITS.cards) return b;
  return { ...b, cards: [...b.cards, { ...card, x: clampCoord(card.x), y: clampCoord(card.y), text: [...card.text].slice(0, LIMITS.text).join("") }] };
}

export function editCard(b: Board, id: CardId, text: string): Board {
  return { ...b, cards: b.cards.map((c) => (c.id === id ? { ...c, text: [...text].slice(0, LIMITS.text).join("") } : c)) };
}

export function moveCard(b: Board, id: CardId, x: number, y: number): Board {
  return { ...b, cards: b.cards.map((c) => (c.id === id ? { ...c, x: clampCoord(x), y: clampCoord(y) } : c)) };
}

export function removeCards(b: Board, ids: ReadonlySet<string>): Board {
  return { cards: b.cards.filter((c) => !ids.has(c.id)), frames: b.frames.filter((f) => !ids.has(f.id)) };
}

export function addFrame(b: Board, frame: Frame): Board {
  if (b.frames.length >= LIMITS.frames) return b;
  return { ...b, frames: [...b.frames, { ...frame, x: clampCoord(frame.x), y: clampCoord(frame.y) }] };
}

// Moving a frame moves the cards it holds with it.
export function moveFrame(b: Board, id: FrameId, x: number, y: number): Board {
  const f = b.frames.find((fr) => fr.id === id);
  if (!f) return b;
  const dx = clampCoord(x) - f.x;
  const dy = clampCoord(y) - f.y;
  const held = new Set(cardsIn(b, id).map((c) => c.id));
  return {
    cards: b.cards.map((c) => (held.has(c.id) ? { ...c, x: clampCoord(c.x + dx), y: clampCoord(c.y + dy) } : c)),
    frames: b.frames.map((fr) => (fr.id === id ? { ...fr, x: f.x + dx, y: f.y + dy } : fr)),
  };
}

export function resizeFrame(b: Board, id: FrameId, w: number, h: number): Board {
  const [min, max] = LIMITS.frameSide;
  const side = (v: number) => Math.max(min, Math.min(max, Math.round(v)));
  return { ...b, frames: b.frames.map((f) => (f.id === id ? { ...f, w: side(w), h: side(h) } : f)) };
}

export function renameFrame(b: Board, id: FrameId, title: string): Board {
  return { ...b, frames: b.frames.map((f) => (f.id === id ? { ...f, title: [...title].slice(0, LIMITS.title).join("") } : f)) };
}
