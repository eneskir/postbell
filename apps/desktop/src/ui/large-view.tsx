import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { CardPicture } from "../core/approval-card.ts";
import { targetKey, type Note } from "../core/decision.ts";
import { largeGrid, step, type Grid, type Large } from "../core/large-grid.ts";
import type { ContentFile } from "../core/manifest.ts";
import { Thumb } from "./components.tsx";
import { text } from "./text.ts";

type Props = {
  readonly large: Large;
  readonly pictures: readonly CardPicture[];
  readonly drawn: boolean;
  // Notes waiting for the next decision.
  readonly notes: readonly Note[];
  readonly urlOf: (f: ContentFile) => string | null;
  readonly show: (next: Large) => void;
};

const ratioOf = (f: ContentFile) => f.width / f.height;
const shape = (f: ContentFile) => ({ "--page-ratio": ratioOf(f) }) as CSSProperties;

// A post's images at a size they can be judged at, in place of the approval list: all of them side by side, or one as
// tall as the window lets it be, with the others in a strip.
export function LargeView({ large, pictures, drawn, notes, urlOf, show }: Props) {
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
    (el?.querySelector<HTMLElement>(`[data-file="${CSS.escape(large.at)}"]`) ?? el)?.focus();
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

  // What an image carries, in words, for its button's name and tooltip: its dots say it with colour alone.
  const button = (p: CardPicture, className: string, checks: boolean) => {
    const noted = notes.filter((n) => targetKey(n.target) === targetKey(p.target)).length;
    const words = [...(noted > 0 ? [t.notes(noted)] : []), ...p.checks.map(t.check)];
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
          {noted > 0 && <span className="large-dot" />}
          {p.checks.length > 0 && <span className="large-dot large-dot-check" />}
        </span>
        <Thumb file={p.file} url={urlOf(p.file)} className="large-image" style={shape(p.file)} />
        {checks && <Checks picture={p} />}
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
            <span role="img" aria-label={shown.file.alt ?? text.approval.notes.place(shown.place)}>
              <Thumb file={shown.file} url={urlOf(shown.file)} className="large-image" style={shape(shown.file)} />
            </span>
            <Checks picture={shown} />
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

const Checks = ({ picture }: { picture: CardPicture }) => picture.checks.map((c, i) => <span key={i} className="large-check">{text.approval.large.check(c)}</span>);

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
