import type { ContentFile, EntryPlatform, PlatformEntry } from "./manifest.ts";

// An approximate picture of how a network lays out a post's files. No official page describes these layouts; they were
// observed on each network's own pages, so the card calls them approximate and says the crop may differ.

// A file in a grid of `columns` equal columns and rows of `rows` relative heights, spanning `cols` × `rows` of them.
export type GridCell = {
  readonly file: ContentFile;
  readonly n: number;
  readonly col: number;
  readonly cols: number;
  readonly row: number;
  readonly rowSpan: number;
  // Facebook covers its fifth cell with the number of the files from the fifth on.
  readonly more: number | null;
};
export type GridNetwork = "x" | "bluesky" | "facebook";
export type Preview =
  | {
      readonly kind: "grid";
      readonly network: GridNetwork;
      readonly count: number;
      readonly ratio: number;
      readonly columns: number;
      readonly rows: readonly number[];
      readonly cells: readonly GridCell[];
      // The count on Facebook's fifth cell, null when every file shows.
      readonly more: number | null;
    }
  // Threads: the pages in a row at their own shape, scrolled sideways.
  | { readonly kind: "row"; readonly files: readonly ContentFile[] }
  // Instagram: the first page as a 3:4 cell of the profile grid, before the posts already there.
  | { readonly kind: "profile"; readonly first: ContentFile };

// A single picture keeps about its own shape, within the tallest and the widest a feed shows.
const own = (f: ContentFile) => Math.min(Math.max(f.width / f.height, 3 / 4), 16 / 9);

type Spot = readonly [col: number, cols: number, row: number, rowSpan: number];
type Shape = { readonly ratio: number; readonly columns: number; readonly rows: readonly number[]; readonly spots: readonly Spot[] };

// X and Bluesky: side by side, the first beside the other two, two by two; X's cells are wider. Above four there is no
// preview: Bluesky takes no more, and how X lays them out was not observed.
function feedShape(network: "x" | "bluesky", files: readonly ContentFile[]): Shape | null {
  const wide = network === "x" ? 16 / 9 : 3 / 2;
  const [first] = files;
  switch (files.length) {
    case 1:
      return first ? { ratio: own(first), columns: 1, rows: [1], spots: [[1, 1, 1, 1]] } : null;
    case 2:
      return { ratio: network === "x" ? 16 / 9 : 2, columns: 2, rows: [1], spots: [[1, 1, 1, 1], [2, 1, 1, 1]] };
    case 3:
      return { ratio: wide, columns: 2, rows: [1, 1], spots: [[1, 1, 1, 2], [2, 1, 1, 1], [2, 1, 2, 1]] };
    case 4:
      return { ratio: wide, columns: 2, rows: [1, 1], spots: [[1, 1, 1, 1], [2, 1, 1, 1], [1, 1, 2, 1], [2, 1, 2, 1]] };
    default:
      return null;
  }
}

// Facebook: side by side, the first above the others, then two above three with the rest counted on the fifth.
function facebookShape(files: readonly ContentFile[]): Shape | null {
  const [first] = files;
  const below = (from: number): Spot[] => [0, 1, 2].map((i): Spot => [1 + i * 2, 2, 2, 1]).slice(0, Math.min(3, files.length - from));
  if (files.length === 1) return first ? { ratio: own(first), columns: 1, rows: [1], spots: [[1, 1, 1, 1]] } : null;
  if (files.length === 2) return { ratio: 2, columns: 2, rows: [1], spots: [[1, 1, 1, 1], [2, 1, 1, 1]] };
  if (files.length === 3) return { ratio: 1, columns: 2, rows: [1, 1], spots: [[1, 2, 1, 1], [1, 1, 2, 1], [2, 1, 2, 1]] };
  if (files.length === 4) return { ratio: 6 / 5, columns: 6, rows: [3, 2], spots: [[1, 6, 1, 1], ...below(1)] };
  return { ratio: 6 / 5, columns: 6, rows: [3, 2], spots: [[1, 3, 1, 1], [4, 3, 1, 1], ...below(2)] };
}

function grid(network: GridNetwork, files: readonly ContentFile[]): Preview | null {
  const shape = network === "facebook" ? facebookShape(files) : feedShape(network, files);
  if (!shape) return null;
  const last = shape.spots.length;
  const more = files.length > last ? files.length - last + 1 : null;
  const cells = shape.spots.flatMap(([col, cols, row, rowSpan], i): GridCell[] => {
    const file = files[i];
    return file ? [{ file, n: i + 1, col, cols, row, rowSpan, more: i + 1 === last ? more : null }] : [];
  });
  return { kind: "grid", network, count: files.length, ratio: shape.ratio, columns: shape.columns, rows: shape.rows, cells, more };
}

const GRIDS: Partial<Record<EntryPlatform, GridNetwork>> = { x: "x", bluesky: "bluesky", facebook: "facebook" };

// The post's own files only: a reply's files are not laid out with it. A post with a video is not previewed, since
// how a network shows videos and their covers in these layouts was not observed.
export function previewOf(e: PlatformEntry): Preview | null {
  const files = e.files;
  const [first] = files;
  if (!first || files.some((f) => f.kind === "video")) return null;
  if (e.platform === "instagram-post") return { kind: "profile", first };
  if (e.platform === "threads") return files.length > 1 ? { kind: "row", files } : null;
  const network = GRIDS[e.platform];
  return network ? grid(network, files) : null;
}
