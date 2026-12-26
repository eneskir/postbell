// How a post's images stand side by side in the large view: as many columns as leave an image `MIN_WIDTH`, then images as
// large as two whole rows, or the only one, allow. Sizes in CSS pixels.
export const MIN_WIDTH = 320;
// Between two images; also the width of an image's number and its gap (`large.css`).
const GAP = 24;
// Room under a row, so that its last line of pixels is not on the window's edge.
const EDGE = 2;

export type Grid = { readonly columns: number; readonly width: number };

// `ratio`: the narrowest image's width divided by its height.
export function largeGrid(count: number, ratio: number, room: { readonly width: number; readonly height: number }): Grid {
  const columns = Math.max(1, Math.min(count, Math.floor((room.width + GAP) / (MIN_WIDTH + 2 * GAP))));
  const rows = Math.min(2, Math.ceil(count / columns));
  const byWidth = (room.width - (columns - 1) * GAP) / columns - GAP;
  const byHeight = ((room.height - (rows - 1) * GAP) / rows - GAP - EDGE) * ratio;
  return { columns, width: Math.floor(Math.max(Math.min(MIN_WIDTH, byWidth), Math.min(byWidth, byHeight))) };
}

// The image an arrow key leads to from `at`; null where there is none.
export function step(at: number, key: string, count: number, columns: number): number | null {
  const by = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns } as Readonly<Record<string, number>>)[key];
  if (by === undefined) return key === "Home" ? 0 : key === "End" ? count - 1 : null;
  const to = at + by;
  return to >= 0 && to < count ? to : null;
}

// The image looked at, by its file's id: shown alone, or among all of them, where it takes the focus.
export type Large = { readonly at: string; readonly alone: boolean };

// The first press shows all images; an only image is shown alone at once.
export const openLarge = (at: string, count: number): Large => ({ at, alone: count === 1 });

// One step back; null leads to the approval list.
export const backLarge = (large: Large, count: number): Large | null => (large.alone && count > 1 ? { ...large, alone: false } : null);
