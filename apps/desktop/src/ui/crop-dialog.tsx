import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { dragWidth, largestRect, moveRect, resizeRect, sameShape, type Corner, type Crop, type Rect } from "../core/crop.ts";
import type { PortErrorCode, PortResult } from "../core/port.ts";
import { Button } from "./components.tsx";
import { text } from "./text.ts";

type Props = {
  // The page's number in the post.
  readonly n: number;
  // The page file; null when it cannot be shown.
  readonly url: string | null;
  // A PNG page is kept as PNG, any other as JPEG.
  readonly png: boolean;
  // The first page's width / height, which the frame keeps.
  readonly ratio: number;
  // The page's saved crop, where the frame starts; with one, `remove` forgets it from «Kırpmayı kaldır».
  readonly crop: Crop | null;
  readonly save: (rect: Rect, bytes: Uint8Array) => Promise<PortResult<unknown>>;
  readonly remove: (() => Promise<PortResult<void>>) | null;
  readonly onClose: () => void;
};

const CORNERS: readonly Corner[] = ["nw", "ne", "sw", "se"];
const JPEG_QUALITY = 0.95;

// The page with a frame of the first page's shape over it: dragged, resized from a corner, or moved with the arrow keys
// and resized with + and −. «Kaydet» crops the page on a canvas and hands the bytes to the shell.
export function CropDialog({ n, url, png, ratio, crop, save, remove, onClose }: Props) {
  const t = text.approval.card.crop;
  const ref = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();
  // The page, loaded for the canvas: the shell answers the app's own origin with CORS, so its pixels can be read.
  const [image, setImage] = useState<HTMLImageElement | "loading" | "failed">("loading");
  const [rect, setRect] = useState<Rect | null>(null);
  const [width, setWidth] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<PortErrorCode | null>(null);
  const drag = useRef<{ readonly kind: "move" | Corner; readonly sx: number; readonly sy: number; readonly start: Rect } | null>(null);

  // The page's room is measured once the dialog shows: a closed one has no width.
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    setWidth(box.current?.clientWidth ?? 0);
    return () => d?.close();
  }, []);

  // Taken once: reading the content again gives the same crop as a new object, and the frame keeps its place.
  const [start] = useState(crop);
  useEffect(() => {
    if (url === null) return setImage("failed");
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => {
      const [sw, sh] = [i.naturalWidth, i.naturalHeight];
      // A saved crop that still fits the page and the first page's shape; else the largest frame.
      const fits = (c: Crop) => c.x + c.w <= sw && c.y + c.h <= sh && sameShape({ width: c.w, height: c.h }, { width: ratio, height: 1 });
      setRect(start && fits(start) ? { x: start.x, y: start.y, w: start.w, h: start.h } : largestRect(sw, sh, ratio));
      setImage(i);
    };
    i.onerror = () => setImage("failed");
    i.src = url;
    return () => {
      i.onload = null;
      i.onerror = null;
    };
  }, [url, ratio, start]);

  const loaded = typeof image === "object" && rect !== null ? image : null;
  useEffect(() => {
    if (loaded) frame.current?.focus();
  }, [loaded]);

  // A modal dialog blocks focus to the rest of the page, so close it before reporting.
  const close = () => {
    ref.current?.close();
    onClose();
  };
  const run = async (action: () => Promise<PortResult<unknown>>) => {
    setBusy(true);
    setFailed(null);
    const r = await action();
    setBusy(false);
    if (r.ok) close();
    else setFailed(r.error.code);
  };
  const saveCrop = () =>
    void run(async () => {
      if (!loaded || !rect) return { ok: false, error: { code: "crop-image", detail: "no image" } };
      const canvas = document.createElement("canvas");
      canvas.width = rect.w;
      canvas.height = rect.h;
      try {
        canvas.getContext("2d")?.drawImage(loaded, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, png ? "image/png" : "image/jpeg", JPEG_QUALITY));
        if (!blob) return { ok: false, error: { code: "crop-image", detail: "the canvas gave no image" } };
        return await save(rect, new Uint8Array(await blob.arrayBuffer()));
      } catch (e) {
        // A canvas the page cannot read throws here.
        return { ok: false, error: { code: "crop-image", detail: String(e) } };
      }
    });

  const sw = loaded?.naturalWidth ?? 1;
  const sh = loaded?.naturalHeight ?? 1;
  // The page fits a square as wide as the dialog's content.
  const scale = width > 0 ? Math.min(width / sw, width / sh) : 0;
  const begin = (e: PointerEvent, kind: "move" | Corner) => {
    if (e.button !== 0 || !rect) return;
    e.stopPropagation();
    e.preventDefault();
    stage.current?.setPointerCapture(e.pointerId);
    drag.current = { kind, sx: e.clientX, sy: e.clientY, start: rect };
    frame.current?.focus();
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || scale === 0) return;
    if (d.kind === "move") return setRect(moveRect(d.start, (e.clientX - d.sx) / scale, (e.clientY - d.sy) / scale, sw, sh));
    const at = e.currentTarget.getBoundingClientRect();
    const w = dragWidth(d.start, d.kind, (e.clientX - at.left) / scale, (e.clientY - at.top) / scale, ratio);
    setRect(resizeRect(d.start, w, ratio, sw, sh, d.kind));
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  // Arrow keys move by a hundredth of the page's longer side, ten with Shift; + and − resize by a tenth around the centre.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!rect || e.ctrlKey || e.altKey || e.metaKey) return;
    const step = Math.max(1, Math.round(Math.max(sw, sh) / 100)) * (e.shiftKey ? 10 : 1);
    const largest = largestRect(sw, sh, ratio).w;
    const moves: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[e.key];
    if (move) setRect(moveRect(rect, move[0], move[1], sw, sh));
    else if (e.key === "+" || e.key === "=") setRect(resizeRect(rect, rect.w + largest / 10, ratio, sw, sh));
    else if (e.key === "-" || e.key === "_") setRect(resizeRect(rect, rect.w - largest / 10, ratio, sw, sh));
    else return;
    e.preventDefault();
  };
  const at = (r: Rect) => ({ left: r.x * scale, top: r.y * scale, width: r.w * scale, height: r.h * scale });

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      // Prevent Esc so the window-level handler does not also close the panel.
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        close();
      }}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="dialog-text">
        <h2 className="dialog-title" id={titleId}>
          {t.title(n)}
        </h2>
        <p className="dialog-body" id={bodyId}>
          {t.body}
        </p>
      </div>
      <div className="crop-box" ref={box}>
        {image === "failed" && <p className="decision-error">{t.unreadable}</p>}
        {loaded && rect && scale > 0 && (
          <div className="crop-stage" ref={stage} style={{ width: sw * scale, height: sh * scale }} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
            <img className="crop-image" src={loaded.src} crossOrigin="anonymous" alt="" draggable={false} />
            <span className="crop-scrim" />
            <div className="crop-frame" ref={frame} style={at(rect)} tabIndex={0} role="group" aria-label={t.area} aria-describedby={bodyId} onKeyDown={onKeyDown} onPointerDown={(e) => begin(e, "move")}>
              <img className="crop-image" src={loaded.src} crossOrigin="anonymous" alt="" draggable={false} style={{ left: -rect.x * scale, top: -rect.y * scale, width: sw * scale, height: sh * scale }} />
              {CORNERS.map((c) => (
                <span key={c} className="crop-handle" data-corner={c} onPointerDown={(e) => begin(e, c)} />
              ))}
            </div>
          </div>
        )}
      </div>
      {failed && (
        <div className="decision-message" role="alert">
          <p className="decision-error">{t.failed}</p>
          <p className="decision-info">{text.codeLine(failed)}</p>
        </div>
      )}
      <div className="dialog-actions">
        <Button variant="primary" busy={busy} disabled={!loaded} onClick={saveCrop}>
          {t.save}
        </Button>
        {remove && (
          <Button variant="ghost-action" busy={busy} onClick={() => void run(remove)}>
            {t.remove}
          </Button>
        )}
        <Button variant="ghost" onClick={close}>
          {t.cancel}
        </Button>
      </div>
    </dialog>
  );
}
