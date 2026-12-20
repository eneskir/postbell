import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import {
  addCard,
  addFrame,
  addImage,
  alignItems,
  askPost,
  bounds,
  CARD_W,
  colorItems,
  COLORS,
  copyItems,
  distributeItems,
  editCard,
  EMPTY_BOARD,
  holderOf,
  flipImage,
  moveFrame,
  moveImage,
  moveItems,
  parseBoard,
  pick,
  removeItems,
  restack,
  renameFrame,
  resizeFrame,
  resizeImage,
  serializeBoard,
  sizeOf,
  TODO,
  toggleTodo,
  withHeld,
  type Align,
  type Board,
  type BoardName,
  type BoardText,
  type CardId,
  type Color,
  type FrameId,
  type ImageId,
  type PostRequest,
  type StoredImage,
} from "../core/board.ts";
import type { PortResult } from "../core/port.ts";
import type { BrandId } from "../core/shares.ts";
import type { Brand } from "../core/store.ts";
import { stickers } from "./assets.gen.ts";
import { Button, Notice, Tag } from "./components.tsx";
import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger, SubMenu } from "./menu.tsx";
import { stickerOf } from "./stickers.ts";
import { text } from "./text.ts";

type Props = {
  readonly brands: readonly Brand[];
  readonly read: (board: BoardName) => Promise<PortResult<BoardText>>;
  readonly write: (board: BoardName, text: string, previous: string | null) => Promise<PortResult<string>>;
  readonly putImage: (bytes: Uint8Array) => Promise<PortResult<StoredImage>>;
  readonly imageUrl: (file: string) => string;
  // Approval, open on the post an AI app wrote from a board item.
  readonly openPost: (brand: BrandId, post: string) => void;
};

type View = { readonly x: number; readonly y: number; readonly z: number };
type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
type Drag =
  | { readonly kind: "pan"; readonly sx: number; readonly sy: number; readonly ox: number; readonly oy: number }
  // A selection box from a board point; `add` is what Shift or Ctrl kept selected, `heights` the cards' drawn heights.
  | { readonly kind: "marquee"; readonly sx: number; readonly sy: number; readonly add: ReadonlySet<string>; readonly heights: ReadonlyMap<string, number> }
  // `click` is an item of a larger selection pressed without a modifier: released without moving, it becomes the only one.
  | { readonly kind: "move"; readonly ids: ReadonlySet<string>; readonly click: string | null; readonly sx: number; readonly sy: number; readonly base: Board; moved: boolean }
  | { readonly kind: "resize" | "image-size"; readonly id: string; readonly sx: number; readonly sy: number; readonly ox: number; readonly oy: number; readonly base: Board; moved: boolean };

const ZOOM = { min: 0.25, max: 2 } as const;
// A change is written this long after the last one, so a drag or a burst of typing is one write.
const SAVE_MS = 300;
// How often an open board looks for changes an AI app made through `postbell --mcp`.
const POLL_MS = 1500;
const FIT_MARGIN = 48;
const NEW_FRAME = { w: 560, h: 360 } as const;
// A dropped or pasted image starts at its own size, never wider than this.
const IMAGE_W = 480;
const STEP = 24;

// Undo keeps this many steps.
const UNDO_STEPS = 100;
const NONE: ReadonlySet<string> = new Set();

const clampZoom = (z: number) => Math.min(ZOOM.max, Math.max(ZOOM.min, z));
const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
type Point = { readonly x: number; readonly y: number };
// Items copied or cut on any board, kept while Postbell runs; the system clipboard gets the same as `CLIP_TYPE`.
let copied: Board | null = null;
// The text that went to the system clipboard with them: pasting it back pastes the items.
let copiedText = "";
const clipText = (b: Board) => [...b.frames.map((f) => f.title), ...b.cards.map((c) => c.text)].filter((s) => s !== "").join("\n\n") || "Postbell";
const CLIP_TYPE = "application/x-postbell-board";

export function BoardPage({ brands, read, write, putImage, imageUrl, openPost }: Props) {
  const [name, setName] = useState<BoardName>("general");
  const [board, setBoard] = useState<Board | null>(null);
  const [failed, setFailed] = useState<"open" | "save" | null>(null);
  const [view, setView] = useState<View>({ x: FIT_MARGIN, y: FIT_MARGIN, z: 1 });
  const [selected, setSelected] = useState<ReadonlySet<string>>(NONE);
  const [marquee, setMarquee] = useState<Box | null>(null);
  // Space held: a left drag moves around the board, as in Figma; "active" while it does.
  const [pan, setPan] = useState<"ready" | "active" | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // The right-click menu, outside the viewport since React passes a portal's events up its tree: where it opens in the window, the board point under it, and the item pressed, if any.
  const [menu, setMenu] = useState<{ readonly x: number; readonly y: number; readonly at: Point; readonly item: string | null } | null>(null);
  // Where "Add image" from the menu puts the picked files.
  const pickAt = useRef<Point | null>(null);
  // A rename or edit picked in the menu starts once the menu has closed, or the menu's focus trap takes the field's focus.
  const afterMenu = useRef<(() => void) | null>(null);
  // Find on the board, always in the bar: the words typed and which match is shown.
  const [find, setFind] = useState("");
  const [findAt, setFindAt] = useState(0);
  const findField = useRef<HTMLInputElement>(null);
  // Whether Enter has shown a match since the words last changed: the first Enter shows the first match.
  const findShown = useRef(false);
  // A short message under the bar: an image that could not be added.
  const [note, setNote] = useState<string | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  // Refs the pointer, wheel and timer callbacks read: they outlive the render that made them.
  const live = useRef({ name, board, view, editing, space: false, rev: null as string | null, pending: null as Board | null, saving: false, timer: 0, fit: true, fresh: false, pointer: null as { x: number; y: number } | null });
  // Undo steps of this board as last read; reading it again, after an AI app wrote, starts them afresh.
  const history = useRef({ past: [] as Board[], future: [] as Board[], committed: null as Board | null });
  live.current.name = name;
  live.current.board = board;
  live.current.view = view;
  live.current.editing = editing;
  const drag = useRef<Drag | null>(null);

  const load = async (n: BoardName) => {
    const r = await read(n);
    if (live.current.name !== n) return;
    const parsed = !r.ok ? null : r.value.text === null ? { ok: true as const, value: EMPTY_BOARD } : parseBoard(r.value.text);
    if (!r.ok || !parsed?.ok) {
      setFailed("open");
      return;
    }
    live.current.rev = r.value.rev;
    history.current = { past: [], future: [], committed: parsed.value };
    setFailed(null);
    setBoard(parsed.value);
  };

  const flush = async (): Promise<void> => {
    const l = live.current;
    window.clearTimeout(l.timer);
    if (!l.pending) return;
    if (l.saving) {
      l.timer = window.setTimeout(() => void flush(), SAVE_MS);
      return;
    }
    const next = l.pending;
    const n = l.name;
    l.pending = null;
    l.saving = true;
    const r = await write(n, serializeBoard(next), l.rev);
    l.saving = false;
    if (r.ok) {
      l.rev = r.value;
      setFailed(null);
    } else if (r.error.code === "board-changed") {
      // An AI app wrote in between: its board wins and this change is dropped, never merged into a shape neither made.
      // The dropped board stays one undo away, and the note says so.
      await load(n);
      if (live.current.name === n) {
        history.current.past = [next];
        setNote(text.board.aiWon);
      }
    } else {
      setFailed("save");
    }
  };

  const save = (next: Board, record = true) => {
    const h = history.current;
    if (record && h.committed && h.committed !== next) {
      h.past = [...h.past, h.committed].slice(-UNDO_STEPS);
      h.future = [];
    }
    h.committed = next;
    setBoard(next);
    live.current.pending = next;
    window.clearTimeout(live.current.timer);
    live.current.timer = window.setTimeout(() => void flush(), SAVE_MS);
  };

  const undo = (back: boolean) => {
    const h = history.current;
    const from = back ? h.past : h.future;
    const to = back ? h.future : h.past;
    const step = from.pop();
    if (!step || !h.committed) return;
    to.push(h.committed);
    save(step, false);
    setSelected(NONE);
  };

  const open = async (n: BoardName) => {
    await flush();
    live.current.name = n;
    live.current.rev = null;
    live.current.fit = true;
    setName(n);
    setBoard(null);
    setSelected(NONE);
    setEditing(null);
    await load(n);
  };

  useEffect(() => {
    void load(live.current.name);
    const poll = window.setInterval(() => {
      const l = live.current;
      if (l.pending || l.saving || l.editing || drag.current) return;
      void read(l.name).then((r) => {
        if (!r.ok || r.value.rev === live.current.rev || live.current.pending || live.current.name !== l.name) return;
        void load(l.name);
      });
    }, POLL_MS);
    return () => {
      window.clearInterval(poll);
      void flush();
    };
    // Once per page: `load` and `flush` read everything through `live`.
  }, []);

  // A board opens fitted to the window once its content is known.
  useLayoutEffect(() => {
    if (!board || !live.current.fit || !viewport.current) return;
    live.current.fit = false;
    setView(fitted(board, viewport.current.getBoundingClientRect()));
  }, [board]);

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const l = live.current;
      const field = document.activeElement?.closest("input, textarea, [contenteditable]");
      if (!l.board || l.editing || field) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      const pasted = e.clipboardData?.getData("text/plain").trim() ?? "";
      // Items copied in Postbell come back as items, checked like a board file.
      const items = e.clipboardData?.getData(CLIP_TYPE) ?? "";
      const parsed = items === "" ? null : parseBoard(items);
      const own = parsed?.ok ? parsed.value : files.length === 0 && copied && pasted === copiedText.trim() ? copied : null;
      if (own) {
        e.preventDefault();
        pasteItems(own, spot());
        return;
      }
      if (files.length === 0 && pasted === "") return;
      e.preventDefault();
      if (files.length > 0) {
        void addFiles(files, spot());
        return;
      }
      // Pasted text becomes a card, as in PureRef's notes.
      const c = spot();
      const id = newId("u") as CardId;
      save(addCard(l.board, { id, x: Math.round(c.x - CARD_W / 2), y: Math.round(c.y), w: CARD_W, text: pasted, by: "user" }));
      setSelected(new Set([id]));
    };
    // Ctrl+C and Ctrl+X take the items (`copyItems` below); the clipboard event that follows gets them as items, and their
    // text for other apps.
    const copy = (e: ClipboardEvent) => {
      const field = document.activeElement?.closest("input, textarea, [contenteditable]");
      if (!live.current.fresh || field || !copied || !e.clipboardData) return;
      live.current.fresh = false;
      e.preventDefault();
      e.clipboardData.setData(CLIP_TYPE, serializeBoard(copied));
      e.clipboardData.setData("text/plain", copiedText);
    };
    document.addEventListener("paste", paste);
    document.addEventListener("copy", copy);
    document.addEventListener("cut", copy);
    return () => {
      document.removeEventListener("paste", paste);
      document.removeEventListener("copy", copy);
      document.removeEventListener("cut", copy);
    };
  });

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    // Native, not React's passive wheel listener: the page must not scroll while the board zooms or pans.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = live.current.view;
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        const z = clampZoom(v.z * Math.exp(-e.deltaY * 0.0015));
        const cx = e.clientX - r.left;
        const cy = e.clientY - r.top;
        setView({ x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z, z });
      } else if (e.shiftKey && e.deltaX === 0) {
        // A mouse wheel with Shift moves sideways.
        setView({ ...v, x: v.x - e.deltaY });
      } else {
        setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // Space is read on the window: the board may not have focus when it is pressed, and its release must always end it.
  useEffect(() => {
    const typing = (target: EventTarget | null) => target instanceof HTMLElement && target.closest("input, textarea, [contenteditable]") !== null;
    const set = (on: boolean) => {
      live.current.space = on;
      setPan((p) => (on ? (p ?? "ready") : p === "active" ? p : null));
    };
    const down = (e: globalThis.KeyboardEvent) => {
      if (e.code !== "Space" || typing(e.target) || live.current.editing) return;
      const t = e.target;
      if (t !== document.body && !(t instanceof Node && viewport.current?.contains(t))) return;
      e.preventDefault();
      if (!e.repeat) set(true);
    };
    const up = (e: globalThis.KeyboardEvent) => {
      if (e.code === "Space") set(false);
    };
    const blur = () => set(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  const zoomBy = (factor: number) => {
    const el = viewport.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const z = clampZoom(view.z * factor);
    setView({ x: r.width / 2 - ((r.width / 2 - view.x) * z) / view.z, y: r.height / 2 - ((r.height / 2 - view.y) * z) / view.z, z });
  };

  // The middle of what the window shows, in board units.
  const centre = () => {
    const r = viewport.current?.getBoundingClientRect();
    return r ? { x: (r.width / 2 - view.x) / view.z, y: (r.height / 2 - view.y) / view.z } : { x: 0, y: 0 };
  };

  // Where the pointer is over the board, else the middle of the window: Ctrl+V pastes there.
  const spot = () => {
    const p = live.current.pointer;
    return p ? pointAt(p.x, p.y) : centre();
  };

  // At `at` (its top left) from the right-click menu, else in the middle of the window.
  const newCard = (at?: Point) => {
    if (!board) return;
    const c = centre();
    let x = Math.round(at ? at.x : c.x - CARD_W / 2);
    let y = Math.round(at ? at.y : c.y - STEP * 2);
    while (board.cards.some((k) => k.x === x && k.y === y)) {
      x += STEP;
      y += STEP;
    }
    const id = newId("u") as CardId;
    save(addCard(board, { id, x, y, w: CARD_W, text: "", by: "user" }));
    setSelected(new Set([id]));
    setEditing(id);
  };

  // Files dropped, pasted or picked, laid out from `at` one after another; one write for all of them.
  const addFiles = async (files: readonly File[], at: { readonly x: number; readonly y: number }) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) return;
    setNote(null);
    const placed: { file: StoredImage; x: number; y: number }[] = [];
    let x = at.x;
    for (const f of images) {
      const r = await putImage(new Uint8Array(await f.arrayBuffer()));
      if (!r.ok) {
        setNote(text.board.imageFailed(f.name));
        continue;
      }
      placed.push({ file: r.value, x, y: at.y });
      x += Math.min(r.value.width, IMAGE_W) + STEP;
    }
    let b = live.current.board;
    if (!b || placed.length === 0) return;
    const added = new Set<string>();
    for (const p of placed) {
      const id = newId("i") as ImageId;
      added.add(id);
      b = addImage(b, { id, x: Math.round(p.x), y: Math.round(p.y), ...sizeOf(p.file.width, p.file.height, Math.min(p.file.width, IMAGE_W)), file: p.file.file, flip: false, by: "user" });
    }
    save(b);
    setSelected(added);
  };

  const pointAt = (clientX: number, clientY: number) => {
    const r = viewport.current?.getBoundingClientRect();
    return r ? { x: (clientX - r.left - view.x) / view.z, y: (clientY - r.top - view.y) / view.z } : centre();
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    if (files.some((f) => f.type.startsWith("image/"))) void addFiles(files, pointAt(e.clientX, e.clientY));
    // A browser that drags only the image's address: Postbell does not download it.
    else if (e.dataTransfer.types.includes("text/uri-list")) setNote(text.board.dropLink);
  };

  const newFrame = (at?: Point) => {
    if (!board) return;
    const c = centre();
    const id = newId("f") as FrameId;
    save(addFrame(board, { id, x: Math.round(at ? at.x : c.x - NEW_FRAME.w / 2), y: Math.round(at ? at.y : c.y - NEW_FRAME.h / 2), ...NEW_FRAME, title: "" }));
    setSelected(new Set([id]));
  };

  const finishCard = (id: CardId, value: string) => {
    setEditing(null);
    const b = live.current.board;
    if (!b) return;
    // An empty card is dropped rather than kept as a blank box.
    save(value.trim() === "" ? removeItems(b, new Set([id])) : editCard(b, id, value));
    viewport.current?.focus();
  };

  const finishFrame = (id: FrameId, value: string) => {
    setEditing(null);
    const b = live.current.board;
    if (b) save(renameFrame(b, id, value.trim()));
    viewport.current?.focus();
  };

  const begin = (e: PointerEvent, d: Drag) => {
    viewport.current?.setPointerCapture(e.pointerId);
    drag.current = d;
  };

  // Presses on an item: a middle-button or Space drag is left to the board, which moves around.
  const takes = (e: PointerEvent) => e.button === 0 && !live.current.space && !editing;

  // An item pressed: Shift or Ctrl adds it to the selection or takes it out; the drag moves everything selected.
  const grab = (e: PointerEvent, id: string) => {
    if (!takes(e) || !board) return;
    e.stopPropagation();
    viewport.current?.focus();
    let ids = selected;
    let click: string | null = null;
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      ids = next;
      setSelected(ids);
      if (!ids.has(id)) return;
    } else if (!selected.has(id)) {
      ids = new Set([id]);
      setSelected(ids);
    } else if (selected.size > 1) {
      click = id;
    }
    begin(e, { kind: "move", ids, click, sx: e.clientX, sy: e.clientY, base: board, moved: false });
  };

  const handle = (e: PointerEvent, d: Drag & { readonly id: string }) => {
    if (!takes(e)) return;
    e.stopPropagation();
    setSelected(new Set([d.id]));
    begin(e, d);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    viewport.current?.focus();
    if (e.button === 1 || (e.button === 0 && live.current.space)) {
      // No autoscroll circle for the middle button: it moves the board.
      e.preventDefault();
      setPan("active");
      begin(e, { kind: "pan", sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y });
      return;
    }
    if (e.button !== 0 || editing) return;
    const p = pointAt(e.clientX, e.clientY);
    const add = e.shiftKey || e.ctrlKey || e.metaKey ? selected : NONE;
    setSelected(add);
    const heights = new Map<string, number>();
    viewport.current?.querySelectorAll<HTMLElement>(".board-card[data-id]").forEach((el) => heights.set(el.dataset.id!, el.offsetHeight));
    begin(e, { kind: "marquee", sx: p.x, sy: p.y, add, heights });
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    live.current.pointer = { x: e.clientX, y: e.clientY };
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") {
      setView({ ...view, x: d.ox + e.clientX - d.sx, y: d.oy + e.clientY - d.sy });
      return;
    }
    if (d.kind === "marquee") {
      if (!board) return;
      const p = pointAt(e.clientX, e.clientY);
      const box = { x: Math.min(d.sx, p.x), y: Math.min(d.sy, p.y), w: Math.abs(p.x - d.sx), h: Math.abs(p.y - d.sy) };
      setMarquee(box);
      // Cards and images the box touches; a frame only when the box holds all of it, so a box inside a frame picks its cards.
      const hit = new Set(d.add);
      for (const c of board.cards) if (touches(box, { x: c.x, y: c.y, w: c.w, h: d.heights.get(c.id) ?? 0 })) hit.add(c.id);
      for (const i of board.images) if (touches(box, i)) hit.add(i.id);
      for (const f of board.frames) if (holds(box, f)) hit.add(f.id);
      setSelected(hit);
      return;
    }
    let dx = (e.clientX - d.sx) / view.z;
    let dy = (e.clientY - d.sy) / view.z;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3 / view.z) return;
    d.moved = true;
    if (d.kind === "move") {
      // Shift keeps the move on one axis.
      if (e.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      setBoard(moveItems(d.base, d.ids, dx, dy));
    } else if (d.kind === "image-size") setBoard(resizeImage(d.base, d.id as ImageId, d.ox + dx));
    else setBoard(resizeFrame(d.base, d.id as FrameId, d.ox + dx, d.oy + dy));
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    setMarquee(null);
    if (d?.kind === "pan") setPan(live.current.space ? "ready" : null);
    else if (d?.kind === "move" && !d.moved && d.click) setSelected(new Set([d.click]));
    else if (d && d.kind !== "marquee" && d.moved && live.current.board) save(live.current.board);
  };

  const zoomTo = (b: Board) => viewport.current && setView(fitted(b, viewport.current.getBoundingClientRect(), ZOOM.max));

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing || !board) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const done = () => e.preventDefault();
    const only = (ids: ReadonlySet<string>): Board => ({ cards: board.cards.filter((c) => ids.has(c.id)), frames: board.frames.filter((f) => ids.has(f.id)), images: board.images.filter((i) => ids.has(i.id)) });
    const arrows: Record<string, readonly [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    if (mod && key === "z") {
      done();
      undo(!e.shiftKey);
    } else if (mod && key === "y") {
      done();
      undo(false);
    } else if (mod && key === "a") {
      done();
      selectAll();
    } else if (mod && key === "d") {
      done();
      duplicate();
    } else if (mod && (key === "c" || key === "x") && selected.size > 0) {
      // Not prevented: the copy or cut event that follows puts the items on the system clipboard.
      copyItemsOut(key === "x");
      live.current.fresh = true;
      window.setTimeout(() => (live.current.fresh = false), 0);
    } else if (mod && key === "f") {
      done();
      openFind();
    } else if (mod && (e.key === "]" || e.key === "[" || e.code === "BracketRight" || e.code === "BracketLeft") && selected.size > 0) {
      done();
      toFront(e.key === "]" || (e.key !== "[" && e.code === "BracketRight"));
    } else if (key === "contextmenu" || (e.shiftKey && key === "f10")) {
      done();
      const r = viewport.current?.getBoundingClientRect();
      if (r) openMenu(r.left + r.width / 2, r.top + r.height / 2, selected.size > 0 ? [...selected][0]! : null);
    } else if (mod && (key === "+" || key === "=" || e.code === "NumpadAdd")) {
      done();
      zoomBy(1.25);
    } else if (mod && (key === "-" || e.code === "NumpadSubtract")) {
      done();
      zoomBy(1 / 1.25);
    } else if ((mod || e.shiftKey) && e.code === "Digit0") {
      done();
      zoomBy(1 / view.z);
    } else if (e.shiftKey && e.code === "Digit1") {
      done();
      if (viewport.current) setView(fitted(board, viewport.current.getBoundingClientRect()));
    } else if (e.shiftKey && e.code === "Digit2" && selected.size > 0) {
      done();
      zoomTo(only(selected));
    } else if (arrows[key] && selected.size > 0) {
      done();
      const [x, y] = arrows[key]!;
      const step = e.shiftKey ? 10 : 1;
      save(moveItems(board, selected, x * step, y * step));
    } else if ((key === "delete" || key === "backspace") && selected.size > 0) {
      done();
      remove();
    } else if (key === "enter" && selected.size === 1) {
      const [id] = selected;
      if (board.images.some((i) => i.id === id)) return;
      done();
      setEditing(id!);
    } else if (key === "h" && !mod && selectedImages.length > 0) {
      done();
      flipAll();
    } else if (key === "escape") {
      setSelected(NONE);
    }
  };

  const choices: readonly { readonly id: BoardName; readonly label: string; readonly sticker?: string }[] = [
    { id: "general", label: text.board.general },
    ...brands.map((b) => ({ id: b.id, label: b.name, sticker: stickers[stickerOf(b)] })),
  ];
  const current = choices.find((c) => c.id === name) ?? choices[0]!;
  const others = choices.filter((c) => c.id !== name);
  const recolorable = board ? [...board.cards, ...board.frames].some((k) => selected.has(k.id)) : false;
  const stackable = board ? [...board.cards, ...board.images].some((k) => selected.has(k.id)) : false;

  // Find: cards by their text, frames by their name; the shown match is selected and brought into view.
  const query = find.trim().toLocaleLowerCase();
  const matches = !board || query === "" ? [] : [...board.frames.filter((f) => f.title.toLocaleLowerCase().includes(query)), ...board.cards.filter((c) => c.text.toLocaleLowerCase().includes(query))].map((k): string => k.id);
  const showMatch = (n: number) => {
    if (!board || matches.length === 0) return;
    const at = ((n % matches.length) + matches.length) % matches.length;
    setFindAt(at);
    const id = matches[at]!;
    setSelected(new Set([id]));
    if (viewport.current) setView(fitted(pick(board, new Set([id])), viewport.current.getBoundingClientRect()));
  };
  const openFind = () => findField.current?.select();
  // Larger frames first, so a frame drawn inside another stays on top of it.
  const frames = board ? [...board.frames].sort((a, b) => b.w * b.h - a.w * a.h) : [];
  // Drawing order: each frame, larger first, then what it holds, so a smaller frame laid over a larger one's items covers
  // them; items in no frame above every frame; frame headers above everything, so a frame's name can always be seen and
  // grabbed.
  const rank = new Map(frames.map((f, i) => [f.id as string, i]));
  const layer = (item: { readonly x: number; readonly y: number; readonly w: number }) => {
    const h = board ? holderOf(board, item) : undefined;
    return h ? 2 * rank.get(h.id)! + 2 : 2 * frames.length + 1;
  };
  const headerLayer = (n: number) => 2 * frames.length + 2 + n;
  const empty = board !== null && board.cards.length === 0 && board.frames.length === 0 && board.images.length === 0;
  const selectedImages = board?.images.filter((i) => selected.has(i.id)) ?? [];
  const flipAll = () => {
    if (board) save(selectedImages.reduce((b, i) => flipImage(b, i.id), board));
    viewport.current?.focus();
  };
  const pickImages = (at?: Point) => {
    pickAt.current = at ?? null;
    picker.current?.click();
  };
  const duplicate = () => {
    if (!board || selected.size === 0) return;
    const items = pick(board, selected);
    // A copied frame laid over its original would take the original's items (a frame holds what lies in it), so frames are
    // copied beside the selection, as Figma does; cards and images a step down and right.
    const box = items.frames.length > 0 ? bounds(items.frames) : null;
    const d = box ? copyItems(board, items, newId, box.w + STEP * 2, 0) : copyItems(board, items, newId, STEP, STEP);
    save(d.board);
    setSelected(d.ids);
  };
  const remove = () => {
    if (!board) return;
    save(removeItems(board, selected));
    setSelected(NONE);
  };
  // The height each card shows: its text decides it, so it is read from the page.
  const heights = () => {
    const out = new Map<string, number>();
    viewport.current?.querySelectorAll<HTMLElement>(".board-card[data-id]").forEach((el) => out.set(el.dataset.id!, el.offsetHeight));
    return out;
  };
  // A selected frame takes what it holds along, so those items are not lined up a second time on their own.
  const tops = () => {
    if (!board) return selected;
    const held = new Set<string>();
    for (const f of board.frames) if (selected.has(f.id)) for (const id of withHeld(board, new Set([f.id]))) if (id !== f.id) held.add(id);
    return new Set([...selected].filter((id) => !held.has(id)));
  };
  const align = (how: Align) => board && save(alignItems(board, tops(), how, heights()));
  const distribute = (axis: "x" | "y") => board && save(distributeItems(board, tops(), axis, heights()));
  const toFront = (front: boolean) => board && save(restack(board, selected, front));
  const paint = (color: Color | null) => board && save(colorItems(board, selected, color));
  // Takes the selection, with what its frames hold, for pasting on this or another board; a cut removes it here.
  const copyItemsOut = (cut: boolean) => {
    if (!board || selected.size === 0) return;
    copied = pick(board, selected);
    copiedText = clipText(copied);
    if (cut) {
      save(removeItems(board, withHeld(board, selected)));
      setSelected(NONE);
    }
  };
  // From the menu there is no clipboard event, so the text goes through the clipboard API.
  const copyFromMenu = (cut: boolean) => {
    copyItemsOut(cut);
    void navigator.clipboard?.writeText(copiedText).catch(() => undefined);
  };
  // Pasted items keep their layout, centred on `at` (the right-click point) or in the window.
  const pasteItems = (items: Board, at?: Point) => {
    const b = live.current.board;
    const all = [...items.cards.map((c) => ({ x: c.x, y: c.y, w: c.w, h: 0 })), ...items.frames, ...items.images];
    if (!b || all.length === 0) return;
    const left = Math.min(...all.map((k) => k.x));
    const top = Math.min(...all.map((k) => k.y));
    const w = Math.max(...all.map((k) => k.x + k.w)) - left;
    const h = Math.max(...all.map((k) => k.y + k.h)) - top;
    const c = at ?? centre();
    const d = copyItems(b, items, newId, Math.round(c.x - w / 2 - left), Math.round(c.y - h / 2 - top));
    save(d.board);
    setSelected(d.ids);
  };
  // Copies or moves the selection, with what its frames hold, onto another board, where it keeps its place.
  const sendTo = async (to: BoardName, label: string, move: boolean) => {
    if (!board || selected.size === 0) return;
    const ids = withHeld(board, selected);
    const items = pick(board, selected);
    await flush();
    const r = await read(to);
    const parsed = r.ok ? (r.value.text === null ? { ok: true as const, value: EMPTY_BOARD } : parseBoard(r.value.text)) : null;
    if (!r.ok || !parsed?.ok) {
      setNote(text.board.sendFailed);
      return;
    }
    const d = copyItems(parsed.value, items, newId, 0, 0);
    const w = await write(to, serializeBoard(d.board), r.value.rev);
    if (!w.ok) {
      setNote(text.board.sendFailed);
      return;
    }
    if (move) {
      const b = live.current.board;
      if (b) save(removeItems(b, ids));
      setSelected(NONE);
    }
    setNote(text.board.sent(d.ids.size, label, move));
  };
  const selectAll = () => board && setSelected(new Set([...board.cards, ...board.frames, ...board.images].map((k) => k.id)));
  const fit = () => board && viewport.current && setView(fitted(board, viewport.current.getBoundingClientRect()));
  const selectedBoard = (): Board | null => (board ? { cards: board.cards.filter((c) => selected.has(c.id)), frames: board.frames.filter((f) => selected.has(f.id)), images: board.images.filter((i) => selected.has(i.id)) } : null);
  // The item a rename or edit applies to: the one selected card or frame.
  const [lone] = selected.size === 1 ? selected : [];
  const loneKind = lone === undefined || !board ? null : board.cards.some((c) => c.id === lone) ? "card" : board.frames.some((f) => f.id === lone) ? "frame" : "image";
  const asked = loneKind === "card" ? board?.cards.find((c) => c.id === lone) : loneKind === "frame" ? board?.frames.find((f) => f.id === lone) : undefined;
  // The request goes to the clipboard first: the item is marked only once there is a request to paste.
  const requestPost = () => {
    if (!asked) return;
    const n = name;
    const card = "text" in asked;
    const named = (card ? asked.text : asked.title).trim().split(/\s+/).join(" ").slice(0, 80) || text.board.framePlaceholder;
    navigator.clipboard.writeText(text.board.requestText(card ? "card" : "frame", named, current.label, n, asked.id)).then(
      () => {
        const b = live.current.board;
        if (b && live.current.name === n && asked.post?.state !== "requested") save(askPost(b, asked.id, { state: "requested" }));
        setNote(text.board.requestCopied);
      },
      () => setNote(text.board.requestFailed),
    );
  };
  // A requested item's tag, or the link to the post an AI app wrote from it while its brand is still in Postbell.
  const postMark = (post: PostRequest | undefined) =>
    post?.state === "requested" ? (
      <span className="board-post">
        <Tag tone="neutral">{text.board.requested}</Tag>
      </span>
    ) : post?.state === "made" && brands.some((b) => b.id === post.brand) ? (
      <span className="board-post">
        <button type="button" className="board-post-link" aria-label={text.board.inApprovalLabel} onPointerDown={(e) => e.stopPropagation()} onClick={() => openPost(post.brand, post.post)}>
          {text.board.inApproval} <span aria-hidden="true">↗</span>
        </button>
      </span>
    ) : null;

  const openMenu = (clientX: number, clientY: number, item: string | null) => {
    if (!board) return;
    if (item && !selected.has(item)) setSelected(new Set([item]));
    setMenu({ x: clientX, y: clientY, at: pointAt(clientX, clientY), item });
  };
  // A press on an item takes the pointer (`begin`), so its double-click lands on the board: the item under it opens here.
  const onDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    const under = document.elementFromPoint(e.clientX, e.clientY);
    if (!under || under.closest("input, textarea")) return;
    const id = under.closest<HTMLElement>(".board-card")?.dataset.id ?? under.closest(".board-frame-title")?.closest<HTMLElement>(".board-frame-top")?.dataset.id;
    if (id) setEditing(id);
  };

  const onContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    // A name or card being typed keeps Windows' own menu: cut, copy, paste.
    if (editing) return;
    e.preventDefault();
    // Inside a frame is board space, as for a left press: its menu adds there. The frame's own menu is on its header.
    openMenu(e.clientX, e.clientY, (e.target as HTMLElement).closest<HTMLElement>("[data-id]:not(section)")?.dataset.id ?? null);
  };

  return (
    <div className="board">
      <div className="board-bar">
        <Menu>
          <MenuTrigger asChild>
            <button type="button" className="button button-tertiary board-pick" aria-label={`${text.board.pick}: ${current.label}`}>
              {current.sticker && <img className="board-pick-sticker" src={current.sticker} alt="" />}
              {current.label}
              <span className="board-caret" aria-hidden="true">
                ▾
              </span>
            </button>
          </MenuTrigger>
          <MenuContent sideOffset={4} alignOffset={0} align="start" grow>
            <MenuRadioGroup value={name}>
              {choices.map((c) => (
                <MenuRadioItem key={c.id} value={c.id} onSelect={() => void open(c.id)}>
                  {c.label}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
        <div className="board-find">
          <input
            ref={findField}
            className="board-find-input"
            type="search"
            value={find}
            placeholder={text.board.findPlaceholder}
            aria-label={text.board.find}
            onChange={(e) => {
              setFind(e.currentTarget.value);
              setFindAt(0);
              findShown.current = false;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                showMatch(findShown.current ? findAt + (e.shiftKey ? -1 : 1) : 0);
                findShown.current = true;
              } else if (e.key === "Escape") {
                e.preventDefault();
                setFind("");
                findShown.current = false;
                viewport.current?.focus();
              }
            }}
          />
          <span className="board-find-count" aria-live="polite">
            {query === "" ? "" : text.board.findCount(matches.length === 0 ? 0 : findAt + 1, matches.length)}
          </span>
        </div>
        <div className="board-tools">
          <Button variant="secondary" disabled={!board} onClick={() => newCard()}>
            {text.board.addCard}
          </Button>
          <Button variant="tertiary" disabled={!board} onClick={() => pickImages()}>
            {text.board.addImage}
          </Button>
          <input
            ref={picker}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.currentTarget.files ?? [])];
              e.currentTarget.value = "";
              void addFiles(files, pickAt.current ?? centre());
              pickAt.current = null;
            }}
          />
          <Button variant="tertiary" disabled={!board} onClick={() => newFrame()}>
            {text.board.addFrame}
          </Button>
          <div className="board-zoom">
            <Button variant="ghost" label={text.board.zoomOut} onClick={() => zoomBy(1 / 1.25)}>
              −
            </Button>
            <span className="board-zoom-value">{Math.round(view.z * 100)}%</span>
            <Button variant="ghost" label={text.board.zoomIn} onClick={() => zoomBy(1.25)}>
              +
            </Button>
            <Button variant="ghost" disabled={!board} onClick={fit}>
              {text.board.fit}
            </Button>
          </div>
        </div>
      </div>
      {note && (
        <Notice tone="neutral" action={{ label: text.board.dismiss, onClick: () => setNote(null) }}>
          {note}
        </Notice>
      )}
      {failed && (
        <Notice tone="danger" action={{ label: text.board.retry, onClick: () => void (failed === "open" ? load(name) : board && save(board)) }}>
          {failed === "open" ? text.board.failed : text.board.saveFailed}
        </Notice>
      )}
      <div
        ref={viewport}
        className="board-viewport"
        tabIndex={0}
        aria-label={current.label}
        data-pan={pan ?? undefined}
        style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${24 * view.z}px ${24 * view.z}px` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => (live.current.pointer = null)}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onContextMenu={onContextMenu}
        onDoubleClick={onDoubleClick}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={onDrop}
      >
        <div className="board-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`, "--board-z": view.z } as CSSProperties}>
          {frames.map((f, n) => (
            <Fragment key={f.id}>
            <section className="board-frame" data-id={f.id} data-color={f.color} data-match={matches.includes(f.id) || undefined} aria-label={f.title || text.board.frameLabel} data-selected={selected.has(f.id) || undefined} style={{ left: f.x, top: f.y, width: f.w, height: f.h, zIndex: 2 * n + 1 }} />
            {/* The header and the resize corner are the frame's top layer, above every item (see `layer`). */}
            <div className="board-frame-top" data-id={f.id} data-color={f.color} data-selected={selected.has(f.id) || undefined} style={{ left: f.x, top: f.y, width: f.w, zIndex: headerLayer(n) }}>
              {editing === f.id ? (
                <input
                  className="board-frame-input"
                  autoFocus
                  defaultValue={f.title}
                  placeholder={text.board.framePlaceholder}
                  aria-label={text.board.frameLabel}
                  onFocus={(e) => e.currentTarget.select()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onBlur={(e) => finishFrame(f.id, e.currentTarget.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
                  }}
                />
              ) : (
                <div
                  className="board-frame-title"
                  data-empty={f.title === "" || undefined}
                  onPointerDown={(e) => grab(e, f.id)}
                  title={text.board.frameHint}
                >
                  <span className="board-frame-name">{f.title || text.board.framePlaceholder}</span>
                  {postMark(f.post)}
                </div>
              )}
            </div>
            <div
              className="board-frame-resize"
              aria-hidden="true"
              style={{ left: f.x + f.w, top: f.y + f.h, zIndex: headerLayer(n) }}
              onPointerDown={(e) => handle(e, { kind: "resize", id: f.id, sx: e.clientX, sy: e.clientY, ox: f.w, oy: f.h, base: board!, moved: false })}
            />
            </Fragment>
          ))}
          {board?.images.map((i) => (
            <div
              key={i.id}
              className="board-image"
              data-id={i.id}
              role="img"
              aria-label={text.board.imageLabel}
              data-by={i.by}
              data-selected={selected.has(i.id) || undefined}
              style={{ left: i.x, top: i.y, width: i.w, height: i.h, zIndex: layer(i) }}
              onPointerDown={(e) => grab(e, i.id)}
            >
              <img
                className="board-image-picture"
                src={imageUrl(i.file)}
                alt=""
                draggable={false}
                data-flip={i.flip || undefined}
                // A file the shell no longer has: the frame stays, empty, so the item can still be moved or removed.
                onError={(e) => (e.currentTarget.dataset.missing = "")}
              />
              {i.by === "ai" && (
                <span className="board-ai" title={text.board.aiLabel}>
                  {text.board.ai}
                </span>
              )}
              <div
                className="board-image-resize"
                aria-hidden="true"
                onPointerDown={(e) => handle(e, { kind: "image-size", id: i.id, sx: e.clientX, sy: e.clientY, ox: i.w, oy: i.h, base: board, moved: false })}
              />
            </div>
          ))}
          {board?.cards.map((c) => (
            <div
              key={c.id}
              className="board-card"
              data-id={c.id}
              data-color={c.color}
              data-match={matches.includes(c.id) || undefined}
              role="button"
              tabIndex={-1}
              aria-label={`${text.board.cardLabel}: ${c.text}`}
              data-by={c.by}
              data-selected={selected.has(c.id) || undefined}
              style={{ left: c.x, top: c.y, width: c.w, zIndex: layer(c) }}
              onPointerDown={(e) => {
                if (editing === c.id) return e.stopPropagation();
                grab(e, c.id);
              }}
            >
              {editing === c.id ? (
                <textarea
                  className="board-card-input"
                  autoFocus
                  defaultValue={c.text}
                  placeholder={text.board.cardPlaceholder}
                  aria-label={text.board.cardLabel}
                  rows={Math.max(3, c.text.split("\n").length)}
                  onFocus={(e) => e.currentTarget.setSelectionRange(c.text.length, c.text.length)}
                  onBlur={(e) => finishCard(c.id, e.currentTarget.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Escape" || (e.key === "Enter" && e.ctrlKey)) e.currentTarget.blur();
                  }}
                />
              ) : (
                <div className="board-card-text">
                  {c.text.split("\n").map((line, n) => {
                    const todo = TODO.exec(line);
                    if (todo) {
                      const done = todo[2] !== " ";
                      return (
                        <p key={n} className="board-todo" data-done={done || undefined}>
                          <input
                            type="checkbox"
                            checked={done}
                            aria-label={line.slice(todo[0].length)}
                            onPointerDown={(e) => e.stopPropagation()}
                            onChange={() => board && save(toggleTodo(board, c.id, n))}
                          />
                          <span>{line.slice(todo[0].length)}</span>
                        </p>
                      );
                    }
                    if (line.startsWith("# ")) return <p key={n} className="board-card-heading">{line.slice(2)}</p>;
                    return <p key={n}>{line === "" ? "\u00a0" : line}</p>;
                  })}
                </div>
              )}
              {postMark(c.post)}
              {c.by === "ai" && (
                <span className="board-ai" title={text.board.aiLabel}>
                  {text.board.ai}
                </span>
              )}
            </div>
          ))}
        </div>
        {marquee && <div className="board-marquee" style={{ left: marquee.x * view.z + view.x, top: marquee.y * view.z + view.y, width: marquee.w * view.z, height: marquee.h * view.z }} />}
        {board === null && !failed && <p className="board-note">{text.board.loading}</p>}
        {empty && (
          <div className="board-empty">
            <p className="board-empty-title">{text.board.emptyTitle}</p>
            <p className="board-empty-body">{text.board.emptyBody}</p>
          </div>
        )}
        <p className="board-hint">{text.board.hint}</p>
      </div>
      {menu && (
        <Menu open onOpenChange={(o) => !o && setMenu(null)}>
          <MenuTrigger asChild>
            <span className="board-menu-anchor" style={{ left: menu.x, top: menu.y }} />
          </MenuTrigger>
          <MenuContent
            side="bottom"
            align="start"
            sideOffset={0}
            alignOffset={0}
            grow
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              const then = afterMenu.current;
              afterMenu.current = null;
              if (then) then();
              else viewport.current?.focus();
            }}
          >
            {menu.item ? (
              <>
                {loneKind === "frame" && (
                  <MenuItem keys="Enter" onSelect={() => (afterMenu.current = () => setEditing(lone!))}>
                    {text.board.rename}
                  </MenuItem>
                )}
                {loneKind === "card" && (
                  <MenuItem keys="Enter" onSelect={() => (afterMenu.current = () => setEditing(lone!))}>
                    {text.board.edit}
                  </MenuItem>
                )}
                {asked && <MenuItem onSelect={requestPost}>{text.board.request}</MenuItem>}
                {asked?.post?.state === "requested" && <MenuItem onSelect={() => board && save(askPost(board, asked.id, null))}>{text.board.unrequest}</MenuItem>}
                {selectedImages.length > 0 && (
                  <MenuItem keys="H" onSelect={flipAll}>
                    {text.board.flip}
                  </MenuItem>
                )}
                {recolorable && (
                  <SubMenu label={text.board.color}>
                    <MenuItem onSelect={() => paint(null)}>
                      <span className="board-swatch" data-color="none" aria-hidden="true" />
                      {text.board.colors.none}
                    </MenuItem>
                    {COLORS.map((k) => (
                      <MenuItem key={k} onSelect={() => paint(k)}>
                        <span className="board-swatch" data-color={k} aria-hidden="true" />
                        {text.board.colors[k]}
                      </MenuItem>
                    ))}
                  </SubMenu>
                )}
                {selected.size > 1 && (
                  <SubMenu label={text.board.align}>
                    <MenuItem onSelect={() => align("left")}>{text.board.alignLeft}</MenuItem>
                    <MenuItem onSelect={() => align("center")}>{text.board.alignCenter}</MenuItem>
                    <MenuItem onSelect={() => align("right")}>{text.board.alignRight}</MenuItem>
                    <MenuSeparator />
                    <MenuItem onSelect={() => align("top")}>{text.board.alignTop}</MenuItem>
                    <MenuItem onSelect={() => align("middle")}>{text.board.alignMiddle}</MenuItem>
                    <MenuItem onSelect={() => align("bottom")}>{text.board.alignBottom}</MenuItem>
                    {selected.size > 2 && (
                      <>
                        <MenuSeparator />
                        <MenuItem onSelect={() => distribute("x")}>{text.board.distributeX}</MenuItem>
                        <MenuItem onSelect={() => distribute("y")}>{text.board.distributeY}</MenuItem>
                      </>
                    )}
                  </SubMenu>
                )}
                {stackable && (
                  <>
                    <MenuItem keys="Ctrl+]" onSelect={() => toFront(true)}>
                      {text.board.front}
                    </MenuItem>
                    <MenuItem keys="Ctrl+[" onSelect={() => toFront(false)}>
                      {text.board.back}
                    </MenuItem>
                  </>
                )}
                <MenuSeparator />
                <MenuItem keys="Ctrl+C" onSelect={() => copyFromMenu(false)}>
                  {text.board.copy}
                </MenuItem>
                <MenuItem keys="Ctrl+X" onSelect={() => copyFromMenu(true)}>
                  {text.board.cut}
                </MenuItem>
                <MenuItem keys="Ctrl+D" onSelect={duplicate}>
                  {text.board.duplicate}
                </MenuItem>
                {others.length > 0 && (
                  <>
                    <SubMenu label={text.board.moveTo}>
                      {others.map((o) => (
                        <MenuItem key={o.id} onSelect={() => void sendTo(o.id, o.label, true)}>
                          {o.label}
                        </MenuItem>
                      ))}
                    </SubMenu>
                    <SubMenu label={text.board.copyTo}>
                      {others.map((o) => (
                        <MenuItem key={o.id} onSelect={() => void sendTo(o.id, o.label, false)}>
                          {o.label}
                        </MenuItem>
                      ))}
                    </SubMenu>
                  </>
                )}
                <MenuItem keys="Shift+2" onSelect={() => { const b = selectedBoard(); if (b) zoomTo(b); }}>
                  {text.board.zoomToSelection}
                </MenuItem>
                <MenuSeparator />
                <MenuItem keys="Delete" danger onSelect={remove}>
                  {text.board.remove}
                </MenuItem>
              </>
            ) : (
              <>
                <MenuItem onSelect={() => (afterMenu.current = () => newCard(menu.at))}>{text.board.addCard}</MenuItem>
                <MenuItem onSelect={() => pickImages(menu.at)}>{text.board.addImage}</MenuItem>
                <MenuItem onSelect={() => newFrame(menu.at)}>{text.board.addFrame}</MenuItem>
                {copied && (
                  <MenuItem keys="Ctrl+V" onSelect={() => copied && pasteItems(copied, menu.at)}>
                    {text.board.paste}
                  </MenuItem>
                )}
                <MenuSeparator />
                <MenuItem keys="Ctrl+F" onSelect={() => (afterMenu.current = openFind)}>
                  {text.board.find}
                </MenuItem>
                <MenuItem keys="Ctrl++" onSelect={() => zoomBy(1.25)}>
                  {text.board.zoomIn}
                </MenuItem>
                <MenuItem keys="Ctrl+−" onSelect={() => zoomBy(1 / 1.25)}>
                  {text.board.zoomOut}
                </MenuItem>
                <MenuItem keys="Shift+1" onSelect={fit}>
                  {text.board.fit}
                </MenuItem>
                {!empty && (
                  <MenuItem keys="Ctrl+A" onSelect={selectAll}>
                    {text.board.selectAll}
                  </MenuItem>
                )}
              </>
            )}
          </MenuContent>
        </Menu>
      )}
    </div>
  );
}

const touches = (a: Box, b: Box) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
const holds = (a: Box, b: Box) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

// The view that shows the whole board, never larger than `most` (100 % unless asked); an empty board sits at the top left.
function fitted(b: Board, r: { readonly width: number; readonly height: number }, most = 1): View {
  const items = [...b.cards.map((c) => ({ x: c.x, y: c.y, w: c.w, h: 120 })), ...b.frames, ...b.images];
  if (items.length === 0) return { x: FIT_MARGIN, y: FIT_MARGIN, z: 1 };
  const left = Math.min(...items.map((i) => i.x));
  const top = Math.min(...items.map((i) => i.y));
  const w = Math.max(...items.map((i) => i.x + i.w)) - left;
  const h = Math.max(...items.map((i) => i.y + i.h)) - top;
  const z = clampZoom(Math.min(most, (r.width - FIT_MARGIN * 2) / w, (r.height - FIT_MARGIN * 2) / h));
  return { x: (r.width - w * z) / 2 - left * z, y: Math.min(FIT_MARGIN, (r.height - h * z) / 2) - top * z, z };
}
