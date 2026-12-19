import { test } from "node:test";
import assert from "node:assert/strict";
import { addCard, cardsIn, EMPTY_BOARD, LIMITS, moveFrame, parseBoard, parseBoardText, removeCards, serializeBoard, type Board, type Card, type CardId, type Frame, type FrameId } from "./board.ts";

const card = (id: string, x: number, y: number, text = "idea"): Card => ({ id: id as CardId, x, y, w: 240, text, by: "user" });
const frame = (id: string, x: number, y: number, w: number, h: number): Frame => ({ id: id as FrameId, x, y, w, h, title: id });

test("a board survives writing and reading back", () => {
  const b: Board = { cards: [card("a", 10, 20, "Köpek, «tırnak»"), { ...card("b", -5, 0), by: "ai" }], frames: [frame("f", 0, 0, 400, 300)] };
  const r = parseBoard(serializeBoard(b));
  assert.deepEqual(r, { ok: true, value: b });
});

test("a broken or hostile board file is refused, never half read", () => {
  const ok = JSON.parse(serializeBoard({ cards: [card("a", 0, 0)], frames: [] }));
  const bad = (patch: (o: Record<string, unknown>) => void) => {
    const o = structuredClone(ok);
    patch(o);
    return parseBoard(JSON.stringify(o));
  };
  assert.deepEqual(parseBoard("{"), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => (o.version = 2)), { ok: false, code: "BOARD_VERSION" });
  assert.deepEqual(bad((o) => (o.extra = 1)), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => ((o.cards as Record<string, unknown>[])[0]!.x = Infinity)), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => ((o.cards as Record<string, unknown>[])[0]!.id = "../x")), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => ((o.cards as Record<string, unknown>[])[0]!.text = "x".repeat(LIMITS.text + 1))), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => ((o.cards as Record<string, unknown>[])[0]!.by = "admin")), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => (o.cards = [...(o.cards as unknown[]), ...(o.cards as unknown[])])), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => (o.cards = Array.from({ length: LIMITS.cards + 1 }, (_, i) => ({ ...(o.cards as object[])[0], id: `c${i}` })))), { ok: false, code: "BOARD_TOO_BIG" });
});

test("a frame holds the cards whose top middle is inside it, the smallest frame first", () => {
  const b: Board = { cards: [card("in", 0, 10), card("inner", 100, 60), card("out", 900, 10)], frames: [frame("big", 0, 0, 600, 400), frame("small", 150, 50, 200, 200)] };
  assert.deepEqual(cardsIn(b, "big" as FrameId).map((c) => c.id), ["in"]);
  assert.deepEqual(cardsIn(b, "small" as FrameId).map((c) => c.id), ["inner"]);
});

test("moving a frame moves its cards and nothing else", () => {
  const b: Board = { cards: [card("in", 10, 10), card("out", 900, 10)], frames: [frame("f", 0, 0, 400, 300)] };
  const m = moveFrame(b, "f" as FrameId, 100, 50);
  assert.deepEqual(m.frames[0], { ...b.frames[0], x: 100, y: 50 });
  assert.deepEqual(m.cards.map((c) => [c.id, c.x, c.y]), [["in", 110, 60], ["out", 900, 10]]);
});

test("adding stops at the limit and removing takes cards and frames by id", () => {
  let b: Board = EMPTY_BOARD;
  for (let i = 0; i <= LIMITS.cards; i++) b = addCard(b, card(`c${i}`, i, 0));
  assert.equal(b.cards.length, LIMITS.cards);
  const r = removeCards({ cards: [card("a", 0, 0), card("b", 0, 0)], frames: [frame("f", 0, 0, 200, 200)] }, new Set(["a", "f"]));
  assert.deepEqual([r.cards.map((c) => c.id), r.frames.length], [["b"], 0]);
});

test("the shell's board read is text with its name, or neither", () => {
  assert.deepEqual(parseBoardText({ text: "{}", rev: "a1" }), { text: "{}", rev: "a1" });
  assert.deepEqual(parseBoardText({ text: null, rev: null }), { text: null, rev: null });
  for (const bad of [null, "x", { text: "{}", rev: null }, { text: null, rev: "a1" }, { text: 1, rev: "a1" }]) assert.equal(parseBoardText(bad), null);
});
