import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import type { CardPicture } from "../core/approval-card.ts";
import type { CardChanges } from "../core/card-changes.ts";
import { targetKey, type Note } from "../core/decision.ts";
import { largeGrid, step, type Grid, type Large } from "../core/large-grid.ts";
import type { ContentFile } from "../core/manifest.ts";
import type { Spot } from "../core/page-place.ts";
import { Thumb } from "./components.tsx";
import { PagePicture } from "./page-picture.tsx";
import { text } from "./text.ts";

// The photo of the page shown alone, for the designer to move and enlarge.
export type PhotoHold = {
  readonly spot: Spot;
  readonly page: { readonly width: number; readonly height: number };
  // Takes hold of the photo where it is; the answer pulls it from there by pixels of the page.
  readonly take: () => (dx: number, dy: number) => void;
  // Enlarges it by a factor.
  readonly zoom: (by: number) => void;
};

type Props = {
  readonly large: Large;
  readonly pictures: readonly CardPicture[];
  readonly drawn: boolean;
  // Notes waiting for the next decision.
  readonly notes: readonly Note[];
  // The pictures that changed elsewhere, and since when; null when none did.
  readonly changes: Pick<CardChanges, "since" | "pictures"> | null;
  // The pages the designer corrected, by file; null until one is drawn.
  readonly corrected: ReadonlyMap<string, HTMLCanvasElement | null>;
  readonly hold: PhotoHold | null;
  // The page shown alone waits for its text, whose field takes the focus.
  readonly waits: boolean;
  readonly urlOf: (f: ContentFile) => string | null;
  readonly show: (next: Large) => void;
};

const ratioOf = (f: ContentFile) => f.width / f.height;
const shape = (f: ContentFile) => ({ "--page-ratio": ratioOf(f) }) as CSSProperties;

// A post's images at a size they can be judged at, in place of the approval list: all of them side by side, or one as
// tall as the window lets it be, with the others in a strip.
export function LargeView({ large, pictures, drawn, notes, changes, corrected, hold, waits, urlOf, show }: Props) {
  const root = useRef<HTMLElement>(null);
  const grid = useGrid(root, pictures);
  const t = text.approval.large;
  const at = pictures.findIndex((p) => p.file.id === large.at);
  const shown = pictures[at];

  // An arrow key in the strip shows the next image, and the pressed image goes from the grid to the strip. Only once
  // the grid has its size: focus also scrolls to the image.
  const sized = grid.width > 0;
  useEffect(() => {
    if (!sized) return;
    const el = root.current;
    const at = el?.querySelector<HTMLElement>(`[data-file="${CSS.escape(large.at)}"]`) ?? el;
    if (waits) at?.scrollIntoView({ block: "nearest" });
    else at?.focus();
  }, [sized, large.at, large.alone]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const buttons = [...(root.current?.querySelectorAll<HTMLElement>("[data-file]") ?? [])];
    const from = buttons.findIndex((b) => b === document.activeElement);
    const to = from < 0 ? null : step(from, e.key, buttons.length, large.alone ? 1 : grid.columns);
    if (to === null) return;
    e.preventDefault();
    if (large.alone) show({ at: pictures[to]!.file.id, alone: true });
    else buttons[to]?.focus();
  };

  const image = (f: ContentFile) => {
    const page = corrected.get(f.path);
    return page ? <PagePicture page={page} className="large-image" style={shape(f)} /> : <Thumb file={f} url={urlOf(f)} className="large-image" style={shape(f)} />;
  };

  // What the designer should look at on an image: a change made elsewhere, and what is wrong with a page.
  const marksOf = (p: CardPicture) => [...(changes?.pictures.has(p.file.id) ? [text.approval.changed.title(changes.since)] : []), ...p.checks.map(t.check)];

  // What an image carries, in words, for its button's name and tooltip: its dots say it with colour alone.
  const button = (p: CardPicture, className: string, checks: boolean) => {
    const noted = notes.filter((n) => targetKey(n.target) === targetKey(p.target)).length;
    const mine = corrected.has(p.file.path);
    const marks = marksOf(p);
    const words = [...(mine ? [text.approval.page.corrected] : []), ...(noted > 0 ? [t.notes(noted)] : []), ...marks];
    return (
      <button
        type="button"
        className={className}
        data-file={p.file.id}
        aria-current={large.alone && p === shown ? "true" : undefined}
        aria-label={[text.approval.notes.place(p.place), ...words.map((w) => w.replace(/\.$/, ""))].join(". ")}
        title={words.join("\n") || undefined}
        onClick={() => show({ at: p.file.id, alone: true })}
      >
        <span className="large-number">
          {p.n}
          {(noted > 0 || mine) && <span className="large-dot" />}
          {marks.length > 0 && <span className="large-dot large-dot-check" />}
        </span>
        {image(p.file)}
        {checks && <Marks marks={marks} />}
      </button>
    );
  };

  if (large.alone && shown)
    return (
      <section ref={root} className="large-one" tabIndex={-1} aria-label={drawn ? t.pages : text.approval.card.works} onKeyDown={onKeyDown}>
        {pictures.length > 1 && (
          <ul className="large-strip">
            {pictures.map((p) => (
              <li key={p.file.id}>{button(p, "large-small", false)}</li>
            ))}
          </ul>
        )}
        <div className="large-stage">
          <figure className="large-figure" style={shape(shown.file)}>
            <div className="large-paper">
              <span role="img" aria-label={shown.file.alt ?? text.approval.notes.place(shown.place)}>
                {image(shown.file)}
              </span>
              {hold && <PhotoArea hold={hold} />}
            </div>
            <Marks marks={marksOf(shown)} />
          </figure>
        </div>
      </section>
    );
  return (
    <section ref={root} tabIndex={-1} className="large-all" aria-label={drawn ? t.pages : text.approval.card.works} onKeyDown={onKeyDown}>
      <ul className="large-grid" style={{ "--large-columns": grid.columns, "--large-width": `${grid.width}px` } as CSSProperties}>
        {pictures.map((p) => (
          <li key={p.file.id}>{button(p, "large-page", true)}</li>
        ))}
      </ul>
    </section>
  );
}

const share = (part: number, whole: number) => `${(part / whole) * 100}%`;

// The photo's area on the page: dragged, moved with the arrow keys, enlarged with + and − or Ctrl and the wheel.
function PhotoArea({ hold }: { hold: PhotoHold }) {
  const ref = useRef<HTMLDivElement>(null);
  const pull = useRef<{ readonly x: number; readonly y: number; readonly to: (dx: number, dy: number) => void } | null>(null);
  const now = useRef(hold);
  useEffect(() => {
    now.current = hold;
  });
  // React listens to the wheel without a way to stop the window from enlarging itself.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      now.current.zoom(Math.exp(-e.deltaY / 500));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  const { spot, page } = hold;
  const { area } = spot;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const by = (area.width / 100) * (e.shiftKey ? 10 : 1);
    const pulls: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] };
    const to = pulls[e.key];
    if (to) hold.take()(...to);
    else if (e.key === "+" || e.key === "=") hold.zoom(1.1);
    else if (e.key === "-" || e.key === "_") hold.zoom(1 / 1.1);
    else return;
    e.preventDefault();
    // The strip's arrow keys lead to another page.
    e.stopPropagation();
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // The focus stays in the strip, where the arrow keys turn the pages.
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pull.current = { x: e.clientX, y: e.clientY, to: hold.take() };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const from = pull.current;
    if (!from) return;
    const scale = area.width / e.currentTarget.getBoundingClientRect().width;
    from.to((e.clientX - from.x) * scale, (e.clientY - from.y) * scale);
  };
  const end = () => {
    pull.current = null;
  };
  return (
    <div
      ref={ref}
      className="large-photo"
      style={{ left: share(area.x, page.width), top: share(area.y, page.height), width: share(area.width, page.width), height: share(area.height, page.height) }}
      tabIndex={0}
      // A group would leave the arrow keys to the screen reader.
      role="application"
      aria-label={text.approval.page.photoArea}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
    />
  );
}

const Marks = ({ marks }: { marks: readonly string[] }) => marks.map((m) => <span key={m} className="large-check">{m}</span>);

// The grid for the room the main column has, measured before the first paint and after every change of it.
function useGrid(root: { readonly current: HTMLElement | null }, pictures: readonly CardPicture[]): Grid {
  const [grid, setGrid] = useState<Grid>({ columns: 1, width: 0 });
  const count = pictures.length;
  const ratio = Math.min(...pictures.map((p) => ratioOf(p.file)));
  useLayoutEffect(() => {
    const main = root.current?.parentElement;
    if (!main) return;
    const measure = () => {
      const s = getComputedStyle(main);
      const next = largeGrid(count, ratio, {
        width: main.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight),
        height: main.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom),
      });
      setGrid((g) => (g.columns === next.columns && g.width === next.width ? g : next));
    };
    measure();
    const sized = new ResizeObserver(measure);
    sized.observe(main);
    return () => sized.disconnect();
  }, [root, count, ratio]);
  return grid;
}
