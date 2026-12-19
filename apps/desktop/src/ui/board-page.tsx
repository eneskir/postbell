import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent } from "react";
import {
  addCard,
  addFrame,
  addImage,
  CARD_W,
  editCard,
  EMPTY_BOARD,
  flipImage,
  moveCard,
  moveFrame,
  moveImage,
  parseBoard,
  removeItems,
  renameFrame,
  resizeFrame,
  resizeImage,
  serializeBoard,
  sizeOf,
  type Board,
  type BoardName,
  type BoardText,
  type CardId,
  type FrameId,
  type ImageId,
  type StoredImage,
} from "../core/board.ts";
import type { PortResult } from "../core/port.ts";
import type { Brand } from "../core/store.ts";
import { stickers } from "./assets.gen.ts";
import { Button, Notice } from "./components.tsx";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "./menu.tsx";
import { stickerOf } from "./stickers.ts";
import { text } from "./text.ts";

type Props = {
  readonly brands: readonly Brand[];
  readonly read: (board: BoardName) => Promise<PortResult<BoardText>>;
  readonly write: (board: BoardName, text: string, previous: string | null) => Promise<PortResult<string>>;
  readonly putImage: (bytes: Uint8Array) => Promise<PortResult<StoredImage>>;
  readonly imageUrl: (file: string) => string;
};

type View = { readonly x: number; readonly y: number; readonly z: number };
type Drag =
  | { readonly kind: "pan"; readonly sx: number; readonly sy: number; readonly ox: number; readonly oy: number }
  | { readonly kind: "card" | "frame" | "resize" | "image" | "image-size"; readonly id: string; readonly sx: number; readonly sy: number; readonly ox: number; readonly oy: number; readonly base: Board; moved: boolean };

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

const clampZoom = (z: number) => Math.min(ZOOM.max, Math.max(ZOOM.min, z));
const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

export function BoardPage({ brands, read, write, putImage, imageUrl }: Props) {
  const [name, setName] = useState<BoardName>("general");
  const [board, setBoard] = useState<Board | null>(null);
  const [failed, setFailed] = useState<"open" | "save" | null>(null);
  const [view, setView] = useState<View>({ x: FIT_MARGIN, y: FIT_MARGIN, z: 1 });
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // A short message under the bar: an image that could not be added.
  const [note, setNote] = useState<string | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  // Refs the pointer, wheel and timer callbacks read: they outlive the render that made them.
  const live = useRef({ name, board, view, editing, rev: null as string | null, pending: null as Board | null, saving: false, timer: 0, fit: true });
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
      await load(n);
    } else {
      setFailed("save");
    }
  };

  const save = (next: Board) => {
    setBoard(next);
    live.current.pending = next;
    window.clearTimeout(live.current.timer);
    live.current.timer = window.setTimeout(() => void flush(), SAVE_MS);
  };

  const open = async (n: BoardName) => {
    await flush();
    live.current.name = n;
    live.current.rev = null;
    live.current.fit = true;
    setName(n);
    setBoard(null);
    setSelected(null);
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
      if (files.length === 0 && pasted === "") return;
      e.preventDefault();
      if (files.length > 0) {
        void addFiles(files, centre());
        return;
      }
      // Pasted text becomes a card, as in PureRef's notes.
      const c = centre();
      const id = newId("u") as CardId;
      save(addCard(l.board, { id, x: Math.round(c.x - CARD_W / 2), y: Math.round(c.y), w: CARD_W, text: pasted, by: "user" }));
      setSelected(id);
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  });

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    // Native, not React's passive wheel listener: the page must not scroll while the board zooms or pans.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = live.current.view;
      if (e.ctrlKey) {
        const r = el.getBoundingClientRect();
        const z = clampZoom(v.z * Math.exp(-e.deltaY * 0.0015));
        const cx = e.clientX - r.left;
        const cy = e.clientY - r.top;
        setView({ x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z, z });
      } else {
        setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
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

  const newCard = () => {
    if (!board) return;
    const c = centre();
    let x = Math.round(c.x - CARD_W / 2);
    let y = Math.round(c.y - STEP * 2);
    while (board.cards.some((k) => k.x === x && k.y === y)) {
      x += STEP;
      y += STEP;
    }
    const id = newId("u") as CardId;
    save(addCard(board, { id, x, y, w: CARD_W, text: "", by: "user" }));
    setSelected(id);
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
    let last: ImageId | null = null;
    for (const p of placed) {
      last = newId("i") as ImageId;
      b = addImage(b, { id: last, x: Math.round(p.x), y: Math.round(p.y), ...sizeOf(p.file.width, p.file.height, Math.min(p.file.width, IMAGE_W)), file: p.file.file, flip: false, by: "user" });
    }
    save(b);
    setSelected(last);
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

  const newFrame = () => {
    if (!board) return;
    const c = centre();
    const id = newId("f") as FrameId;
    save(addFrame(board, { id, x: Math.round(c.x - NEW_FRAME.w / 2), y: Math.round(c.y - NEW_FRAME.h / 2), ...NEW_FRAME, title: "" }));
    setSelected(id);
    setEditing(id);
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

  const start = (e: PointerEvent, d: Drag) => {
    if (e.button !== 0 || editing) return;
    e.stopPropagation();
    viewport.current?.setPointerCapture(e.pointerId);
    drag.current = d;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setSelected(null);
    viewport.current?.focus();
    start(e, { kind: "pan", sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y });
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") {
      setView({ ...view, x: d.ox + e.clientX - d.sx, y: d.oy + e.clientY - d.sy });
      return;
    }
    const dx = (e.clientX - d.sx) / view.z;
    const dy = (e.clientY - d.sy) / view.z;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3 / view.z) return;
    d.moved = true;
    if (d.kind === "card") setBoard(moveCard(d.base, d.id as CardId, d.ox + dx, d.oy + dy));
    else if (d.kind === "image") setBoard(moveImage(d.base, d.id as ImageId, d.ox + dx, d.oy + dy));
    else if (d.kind === "image-size") setBoard(resizeImage(d.base, d.id as ImageId, d.ox + dx));
    else if (d.kind === "frame") setBoard(moveFrame(d.base, d.id as FrameId, d.ox + dx, d.oy + dy));
    else setBoard(resizeFrame(d.base, d.id as FrameId, d.ox + dx, d.oy + dy));
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && d.kind !== "pan" && d.moved && live.current.board) save(live.current.board);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing || !board) return;
    if ((e.key === "Delete" || e.key === "Backspace") && selected) {
      e.preventDefault();
      save(removeItems(board, new Set([selected])));
      setSelected(null);
    } else if (e.key === "Enter" && selected && !selectedImage) {
      e.preventDefault();
      setEditing(selected);
    } else if (e.key.toLowerCase() === "h" && selectedImage) {
      e.preventDefault();
      save(flipImage(board, selectedImage.id));
    } else if (e.key === "Escape") {
      setSelected(null);
    }
  };

  const choices: readonly { readonly id: BoardName; readonly label: string; readonly sticker?: string }[] = [
    { id: "general", label: text.board.general },
    ...brands.map((b) => ({ id: b.id, label: b.name, sticker: stickers[stickerOf(b)] })),
  ];
  const current = choices.find((c) => c.id === name) ?? choices[0]!;
  // Larger frames first, so a frame drawn inside another stays on top of it.
  const frames = board ? [...board.frames].sort((a, b) => b.w * b.h - a.w * a.h) : [];
  const empty = board !== null && board.cards.length === 0 && board.frames.length === 0 && board.images.length === 0;
  const selectedImage = board?.images.find((i) => i.id === selected);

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
        <div className="board-tools">
          {selectedImage && (
            <Button variant="ghost" onClick={() => {
                if (board) save(flipImage(board, selectedImage.id));
                viewport.current?.focus();
              }}>
              {text.board.flip}
            </Button>
          )}
          <Button variant="secondary" disabled={!board} onClick={newCard}>
            {text.board.addCard}
          </Button>
          <Button variant="tertiary" disabled={!board} onClick={() => picker.current?.click()}>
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
              void addFiles(files, centre());
            }}
          />
          <Button variant="tertiary" disabled={!board} onClick={newFrame}>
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
            <Button variant="ghost" disabled={!board} onClick={() => board && viewport.current && setView(fitted(board, viewport.current.getBoundingClientRect()))}>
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
        style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${24 * view.z}px ${24 * view.z}px` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={onDrop}
      >
        <div className="board-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
          {frames.map((f) => (
            <section key={f.id} className="board-frame" aria-label={f.title || text.board.frameLabel} data-selected={selected === f.id || undefined} style={{ left: f.x, top: f.y, width: f.w, height: f.h }}>
              {editing === f.id ? (
                <input
                  className="board-frame-input"
                  autoFocus
                  defaultValue={f.title}
                  placeholder={text.board.framePlaceholder}
                  aria-label={text.board.frameLabel}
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
                  onPointerDown={(e) => {
                    setSelected(f.id);
                    viewport.current?.focus();
                    start(e, { kind: "frame", id: f.id, sx: e.clientX, sy: e.clientY, ox: f.x, oy: f.y, base: board!, moved: false });
                  }}
                  onDoubleClick={() => setEditing(f.id)}
                >
                  <span className="board-frame-name">{f.title || text.board.framePlaceholder}</span>
                </div>
              )}
              <div
                className="board-frame-resize"
                aria-hidden="true"
                onPointerDown={(e) => {
                  setSelected(f.id);
                  start(e, { kind: "resize", id: f.id, sx: e.clientX, sy: e.clientY, ox: f.w, oy: f.h, base: board!, moved: false });
                }}
              />
            </section>
          ))}
          {board?.images.map((i) => (
            <div
              key={i.id}
              className="board-image"
              role="img"
              aria-label={text.board.imageLabel}
              data-by={i.by}
              data-selected={selected === i.id || undefined}
              style={{ left: i.x, top: i.y, width: i.w, height: i.h }}
              onPointerDown={(e) => {
                setSelected(i.id);
                viewport.current?.focus();
                start(e, { kind: "image", id: i.id, sx: e.clientX, sy: e.clientY, ox: i.x, oy: i.y, base: board, moved: false });
              }}
            >
              <img className="board-image-picture" src={imageUrl(i.file)} alt="" draggable={false} data-flip={i.flip || undefined} />
              {i.by === "ai" && (
                <span className="board-ai" title={text.board.aiLabel}>
                  {text.board.ai}
                </span>
              )}
              <div
                className="board-image-resize"
                aria-hidden="true"
                onPointerDown={(e) => {
                  setSelected(i.id);
                  start(e, { kind: "image-size", id: i.id, sx: e.clientX, sy: e.clientY, ox: i.w, oy: i.h, base: board, moved: false });
                }}
              />
            </div>
          ))}
          {board?.cards.map((c) => (
            <div
              key={c.id}
              className="board-card"
              role="button"
              tabIndex={-1}
              aria-label={`${text.board.cardLabel}: ${c.text}`}
              data-by={c.by}
              data-selected={selected === c.id || undefined}
              style={{ left: c.x, top: c.y, width: c.w }}
              onPointerDown={(e) => {
                if (editing === c.id) return e.stopPropagation();
                setSelected(c.id);
                viewport.current?.focus();
                start(e, { kind: "card", id: c.id, sx: e.clientX, sy: e.clientY, ox: c.x, oy: c.y, base: board, moved: false });
              }}
              onDoubleClick={() => setEditing(c.id)}
            >
              {editing === c.id ? (
                <textarea
                  className="board-card-input"
                  autoFocus
                  defaultValue={c.text}
                  placeholder={text.board.cardPlaceholder}
                  aria-label={text.board.cardLabel}
                  rows={Math.max(3, c.text.split("\n").length)}
                  onBlur={(e) => finishCard(c.id, e.currentTarget.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Escape" || (e.key === "Enter" && e.ctrlKey)) e.currentTarget.blur();
                  }}
                />
              ) : (
                <p className="board-card-text">{c.text}</p>
              )}
              {c.by === "ai" && (
                <span className="board-ai" title={text.board.aiLabel}>
                  {text.board.ai}
                </span>
              )}
            </div>
          ))}
        </div>
        {board === null && !failed && <p className="board-note">{text.board.loading}</p>}
        {empty && (
          <div className="board-empty">
            <p className="board-empty-title">{text.board.emptyTitle}</p>
            <p className="board-empty-body">{text.board.emptyBody}</p>
          </div>
        )}
        <p className="board-hint">{text.board.hint}</p>
      </div>
    </div>
  );
}

// The view that shows the whole board, never larger than 100 %; an empty board sits at the top left.
function fitted(b: Board, r: { readonly width: number; readonly height: number }): View {
  const items = [...b.cards.map((c) => ({ x: c.x, y: c.y, w: c.w, h: 120 })), ...b.frames, ...b.images];
  if (items.length === 0) return { x: FIT_MARGIN, y: FIT_MARGIN, z: 1 };
  const left = Math.min(...items.map((i) => i.x));
  const top = Math.min(...items.map((i) => i.y));
  const w = Math.max(...items.map((i) => i.x + i.w)) - left;
  const h = Math.max(...items.map((i) => i.y + i.h)) - top;
  const z = clampZoom(Math.min(1, (r.width - FIT_MARGIN * 2) / w, (r.height - FIT_MARGIN * 2) / h));
  return { x: (r.width - w * z) / 2 - left * z, y: Math.min(FIT_MARGIN, (r.height - h * z) / 2) - top * z, z };
}
