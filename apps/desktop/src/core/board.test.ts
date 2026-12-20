import { test } from "node:test";
import assert from "node:assert/strict";
import { addCard, alignItems, askPost, cardsIn, colorItems, copyItems, distributeItems, EMPTY_BOARD, flipImage, imagesIn, LIMITS, moveFrame, moveItems, parseBoard, parseBoardText, parseStoredImage, pick, removeItems, resizeImage, restack, serializeBoard, sizeOf, toggleTodo, type Board, type Card, type CardId, type Frame, type FrameId, type Image, type ImageId } from "./board.ts";
import type { BrandId } from "./shares.ts";
import fixture from "./board.fixture.json" with { type: "json" };

const card = (id: string, x: number, y: number, text = "idea"): Card => ({ id: id as CardId, x, y, w: 240, text, by: "user" });
const image = (id: string, x: number, y: number, w = 200, h = 100): Image => ({ id: id as ImageId, x, y, w, h, file: "0123456789abcdef.png", flip: false, by: "user" });
const frame = (id: string, x: number, y: number, w: number, h: number): Frame => ({ id: id as FrameId, x, y, w, h, title: id });

test("a board survives writing and reading back", () => {
  const b: Board = { cards: [card("a", 10, 20, "Köpek, «tırnak»"), { ...card("b", -5, 0), by: "ai" }], frames: [frame("f", 0, 0, 400, 300)], images: [] };
  const r = parseBoard(serializeBoard(b));
  assert.deepEqual(r, { ok: true, value: b });
});

test("a broken or hostile board file is refused, never half read", () => {
  const ok = JSON.parse(serializeBoard({ cards: [card("a", 0, 0)], frames: [], images: [] }));
  const bad = (patch: (o: Record<string, unknown>) => void) => {
    const o = structuredClone(ok);
    patch(o);
    return parseBoard(JSON.stringify(o));
  };
  assert.deepEqual(parseBoard("{"), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => (o.version = 3)), { ok: false, code: "BOARD_VERSION" });
  assert.deepEqual(bad((o) => (o.extra = 1)), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => ((o.cards as Record<string, unknown>[])[0]!.x = Infinity)), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => ((o.cards as Record<string, unknown>[])[0]!.id = "../x")), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => ((o.cards as Record<string, unknown>[])[0]!.text = "x".repeat(LIMITS.text + 1))), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => ((o.cards as Record<string, unknown>[])[0]!.by = "admin")), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => (o.cards = [...(o.cards as unknown[]), ...(o.cards as unknown[])])), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(bad((o) => (o.cards = Array.from({ length: LIMITS.cards + 1 }, (_, i) => ({ ...(o.cards as object[])[0], id: `c${i}` })))), { ok: false, code: "BOARD_TOO_BIG" });
});

test("a frame holds the cards whose top middle is inside it, the smallest frame first", () => {
  const b: Board = { cards: [card("in", 0, 10), card("inner", 100, 60), card("out", 900, 10)], frames: [frame("big", 0, 0, 600, 400), frame("small", 150, 50, 200, 200)], images: [] };
  assert.deepEqual(cardsIn(b, "big" as FrameId).map((c) => c.id), ["in"]);
  assert.deepEqual(cardsIn(b, "small" as FrameId).map((c) => c.id), ["inner"]);
});

test("a frame holds the smaller frames in it, and moving it moves them with what they hold", () => {
  const b: Board = { cards: [card("deep", 200, 120), card("out", 900, 10)], frames: [frame("outer", 0, 0, 800, 600), frame("inner", 150, 50, 400, 300), frame("twin", 150, 50, 400, 300)], images: [] };
  const m = moveFrame(b, "outer" as FrameId, 100, 0);
  assert.deepEqual(m.frames.map((f) => f.x), [100, 250, 250]);
  assert.deepEqual(m.cards.map((c) => c.x), [300, 900]);
  // Frames of the same size never hold each other; the card is held by the later one, which is drawn on top.
  assert.deepEqual(moveFrame(b, "inner" as FrameId, 160, 50).frames.map((f) => f.x), [0, 160, 150]);
  assert.deepEqual(cardsIn(b, "twin" as FrameId).map((c) => c.id), ["deep"]);
});

test("moving a frame moves its cards and nothing else", () => {
  const b: Board = { cards: [card("in", 10, 10), card("out", 900, 10)], frames: [frame("f", 0, 0, 400, 300)], images: [] };
  const m = moveFrame(b, "f" as FrameId, 100, 50);
  assert.deepEqual(m.frames[0], { ...b.frames[0], x: 100, y: 50 });
  assert.deepEqual(m.cards.map((c) => [c.id, c.x, c.y]), [["in", 110, 60], ["out", 900, 10]]);
});

test("adding stops at the limit and removing takes cards and frames by id", () => {
  let b: Board = EMPTY_BOARD;
  for (let i = 0; i <= LIMITS.cards; i++) b = addCard(b, card(`c${i}`, i, 0));
  assert.equal(b.cards.length, LIMITS.cards);
  const r = removeItems({ cards: [card("a", 0, 0), card("b", 0, 0)], frames: [frame("f", 0, 0, 200, 200)], images: [] }, new Set(["a", "f"]));
  assert.deepEqual([r.cards.map((c) => c.id), r.frames.length], [["b"], 0]);
});

test("the shell's board read is text with its name, or neither", () => {
  assert.deepEqual(parseBoardText({ text: "{}", rev: "a1" }), { text: "{}", rev: "a1" });
  assert.deepEqual(parseBoardText({ text: null, rev: null }), { text: null, rev: null });
  for (const bad of [null, "x", { text: "{}", rev: null }, { text: null, rev: "a1" }, { text: 1, rev: "a1" }]) assert.equal(parseBoardText(bad), null);
});

test("images are read back, flip and keep their shape when resized, and move with their frame", () => {
  const b: Board = { cards: [], frames: [frame("f", 0, 0, 600, 400)], images: [image("in", 0, 10), image("out", 900, 10)] };
  assert.deepEqual(parseBoard(serializeBoard(b)), { ok: true, value: b });
  assert.deepEqual(imagesIn(b, "f" as FrameId).map((i) => i.id), ["in"]);
  assert.deepEqual(moveFrame(b, "f" as FrameId, 50, 50).images.map((i) => [i.x, i.y]), [[50, 60], [900, 10]]);
  assert.equal(flipImage(b, "in" as ImageId).images[0]!.flip, true);
  assert.deepEqual(resizeImage(b, "in" as ImageId, 400).images[0], { ...b.images[0], w: 400, h: 200 });
  assert.deepEqual(sizeOf(4000, 3000, 480), { w: 480, h: 360 });
  assert.deepEqual(sizeOf(100, 4000, 1), { w: 16, h: 640 });
  const bad = JSON.parse(serializeBoard(b));
  bad.images[0].file = "../store.json";
  assert.deepEqual(parseBoard(JSON.stringify(bad)), { ok: false, code: "BOARD_INVALID" });
  assert.deepEqual(parseStoredImage({ file: "0123456789abcdef.jpg", width: 10, height: 20 }), { file: "0123456789abcdef.jpg", width: 10, height: 20 });
  assert.equal(parseStoredImage({ file: "x.exe", width: 10, height: 20 }), null);
});

test("several items move together, and an item in a moved frame moves once", () => {
  const b: Board = { cards: [card("in", 10, 50), card("out", 900, 50)], frames: [frame("f", 0, 0, 600, 400)], images: [image("pic", 300, 60)] };
  const moved = moveItems(b, new Set(["f", "in", "out"]), 5, -5);
  assert.deepEqual(moved.cards.map((c) => [c.x, c.y]), [[15, 45], [905, 45]]);
  assert.deepEqual(moved.images.map((i) => [i.x, i.y]), [[305, 55]]);
  assert.deepEqual(moved.frames.map((f) => [f.x, f.y]), [[5, -5]]);
});

test("a label color survives writing and reading back, is taken off, and an unknown one is refused", () => {
  const b = colorItems({ cards: [card("a", 0, 0)], frames: [frame("f", 0, 0, 400, 300)], images: [] }, new Set(["a", "f"]), "purple");
  assert.equal(b.cards[0]!.color, "purple");
  assert.equal(b.frames[0]!.color, "purple");
  assert.deepEqual(parseBoard(serializeBoard(b)), { ok: true, value: b });
  const off = colorItems(b, new Set(["a"]), null);
  assert.equal("color" in off.cards[0]!, false);
  const o = JSON.parse(serializeBoard(b));
  o.cards[0].color = "pink";
  assert.deepEqual(parseBoard(JSON.stringify(o)), { ok: false, code: "BOARD_INVALID" });
});

test("a copy takes a frame's items along, gets new ids, is the designer's own and stops at the limit", () => {
  const b: Board = { cards: [{ ...card("in", 10, 10), by: "ai" }, card("out", 900, 10)], frames: [frame("f", 0, 0, 400, 300)], images: [image("i", 20, 100)] };
  let n = 0;
  const d = copyItems(b, pick(b, new Set(["f"])), (p) => `${p}-${++n}`, 24, 24);
  assert.equal(d.ids.size, 3);
  assert.deepEqual(d.board.cards.slice(2).map((c) => [c.x, c.y, c.by]), [[34, 34, "user"]]);
  assert.deepEqual(d.board.frames.map((f) => f.x), [0, 24]);
  assert.equal(d.board.images.length, 2);
  const full: Board = { ...EMPTY_BOARD, cards: Array.from({ length: LIMITS.cards }, (_, i) => card(`c${i}`, i, 0)) };
  assert.equal(copyItems(full, { ...EMPTY_BOARD, cards: [card("x", 0, 0)] }, (p) => `${p}-new`, 0, 0).ids.size, 0);
});

test("items line up on an edge or middle, and three or more space evenly", () => {
  const b: Board = { cards: [card("a", 0, 0), card("b", 300, 50), card("c", 1000, 20)], frames: [], images: [] };
  const h = new Map([["a", 40], ["b", 100], ["c", 60]]);
  const all = new Set(["a", "b", "c"]);
  assert.deepEqual(alignItems(b, all, "top", h).cards.map((c) => c.y), [0, 0, 0]);
  assert.deepEqual(alignItems(b, all, "bottom", h).cards.map((c) => c.y + h.get(c.id)!), [150, 150, 150]);
  assert.deepEqual(alignItems(b, all, "right", h).cards.map((c) => c.x), [1000, 1000, 1000]);
  assert.deepEqual(distributeItems(b, all, "x", h).cards.map((c) => c.x), [0, 500, 1000]);
  assert.deepEqual(distributeItems(b, new Set(["a", "b"]), "x", h), b);
});

test("bringing to front moves cards and images to the end of their lists, keeping their order", () => {
  const b: Board = { cards: [card("a", 0, 0), card("b", 0, 0), card("c", 0, 0)], frames: [], images: [image("i", 0, 0), image("j", 0, 0)] };
  assert.deepEqual(restack(b, new Set(["a", "i"]), true).cards.map((c) => c.id), ["b", "c", "a"]);
  assert.deepEqual(restack(b, new Set(["a", "i"]), true).images.map((c) => c.id), ["j", "i"]);
  assert.deepEqual(restack(b, new Set(["c"]), false).cards.map((c) => c.id), ["c", "a", "b"]);
});

test("a to-do line ticks and unticks; another line is left as it is", () => {
  const b: Board = { cards: [card("a", 0, 0, "# Launch\n- [ ] Teaser\n- [x] Logo\nNote")], frames: [], images: [] };
  const id = "a" as CardId;
  assert.equal(toggleTodo(b, id, 1).cards[0]!.text, "# Launch\n- [x] Teaser\n- [x] Logo\nNote");
  assert.equal(toggleTodo(b, id, 2).cards[0]!.text, "# Launch\n- [ ] Teaser\n- [ ] Logo\nNote");
  assert.equal(toggleTodo(b, id, 3), b);
});

test("a version 1 board is read, and written back as version 2", () => {
  const v1 = JSON.stringify({ version: 1, cards: [card("a", 0, 0)], frames: [], images: [] });
  const r = parseBoard(v1);
  assert.ok(r.ok);
  assert.equal(JSON.parse(serializeBoard(r.value)).version, 2);
});

test("a post request and its link survive writing and reading back; a broken one refuses the file", () => {
  const made = { state: "made", brand: "initech" as BrandId, post: "initech-week-1" } as const;
  const b: Board = { cards: [{ ...card("a", 0, 0), post: { state: "requested" } }], frames: [{ ...frame("f", 0, 0, 400, 300), post: made }], images: [] };
  assert.deepEqual(parseBoard(serializeBoard(b)), { ok: true, value: b });
  for (const post of [{ state: "done" }, { state: "requested", post: "x" }, { state: "made", post: "x" }, { state: "made", brand: "initech", post: "../x" }, { state: "made", brand: "Initech", post: "x" }, null, "requested"]) {
    const o = JSON.parse(serializeBoard(b));
    o.cards[0].post = post;
    assert.deepEqual(parseBoard(JSON.stringify(o)), { ok: false, code: "BOARD_INVALID" }, JSON.stringify(post));
  }
});

test("the shared board file reads here as board.rs reads it, and is written back as it is", () => {
  const text = JSON.stringify(fixture, null, 2) + "\n";
  const r = parseBoard(text);
  assert.ok(r.ok);
  assert.deepEqual(
    [...r.value.cards, ...r.value.frames].map((k) => [k.id, k.post ?? null]),
    [["c-1", { state: "requested" }], ["ai-1", null], ["f-1", { state: "made", brand: "initech", post: "initech-week-1" }]],
  );
  assert.equal(r.value.images[0]?.file, "0123456789abcdef.png");
  assert.equal(serializeBoard(r.value), text);
});

test("asking marks only the named card or frame, null takes the ask off, and a copy asks for nothing", () => {
  const b: Board = { cards: [card("a", 0, 10), card("b", 300, 10)], frames: [frame("f", 0, 0, 600, 400)], images: [] };
  const asked = askPost(askPost(b, "a" as CardId, { state: "requested" }), "f" as FrameId, { state: "requested" });
  assert.deepEqual([...asked.cards, ...asked.frames].map((k) => k.post?.state ?? null), ["requested", null, "requested"]);
  assert.equal("post" in askPost(asked, "a" as CardId, null).cards[0]!, false);
  const copy = copyItems(asked, pick(asked, new Set(["f"])), (p) => `${p}-new`, 24, 24).board;
  assert.deepEqual([...copy.cards, ...copy.frames].filter((k) => k.id.endsWith("-new")).map((k) => "post" in k), [false, false, false]);
});
