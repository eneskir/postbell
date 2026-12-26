// The width of a text at a size, in pixels.
export type Measure = (text: string, size: number) => number;

export type FittedText = {
  readonly size: number;
  readonly lines: readonly string[];
  readonly height: number;
  // False when even the smallest size is too large for the box.
  readonly fits: boolean;
};

const SHORT_WORD = 2;
const TIED_MAX = 15;

// The parts a line may break between. A short word stays with the next one, as a line should not end with it; a row of
// short words is cut in time, so that it still fits on a line. A no-break space is no break here.
function partsOf(text: string): string[] {
  const parts: string[] = [];
  let end = "";
  for (const word of text.split(/[ \t\r\n]+/).filter((w) => w !== "")) {
    const last = parts.at(-1);
    if (last !== undefined && end.length <= SHORT_WORD && !/[.,:]$/.test(end) && last.length + word.length < TIED_MAX) parts[parts.length - 1] = `${last} ${word}`;
    else parts.push(word);
    end = word;
  }
  return parts;
}

type Width = (text: string) => number;

// Each line as full as it goes, so as few lines as possible.
function fullLines(parts: readonly string[], width: number, widthOf: Width): string[] {
  const lines: string[] = [];
  for (const part of parts) {
    const last = lines.at(-1);
    if (last === undefined || widthOf(`${last} ${part}`) > width) lines.push(part);
    else lines[lines.length - 1] = `${last} ${part}`;
  }
  return lines;
}

// The same number of lines, broken where they come out closest in length: the least sum of squared free room.
function evenLines(parts: readonly string[], full: readonly string[], width: number, widthOf: Width): readonly string[] {
  const longest = Math.min(width, Math.max(...full.map(widthOf)));
  // `best[j]`: the first `j` parts on the lines so far, and where the last of these lines starts.
  type Break = { readonly cost: number; readonly from: number; readonly before: Break | null };
  const free = parts.map((_, i) => {
    const room: number[] = [];
    for (let j = i + 1; j <= parts.length; j++) {
      const left = longest - widthOf(parts.slice(i, j).join(" "));
      if (left < -0.5) break;
      room.push(left);
    }
    return room;
  });
  let best: (Break | null)[] = [{ cost: 0, from: 0, before: null }];
  for (let line = 0; line < full.length; line++) {
    const next: (Break | null)[] = Array(parts.length + 1).fill(null);
    for (const [i, before] of best.entries())
      for (const [k, left] of (before ? free[i] ?? [] : []).entries()) {
        const cost = before!.cost + left * left;
        const known = next[i + k + 1];
        if (!known || cost < known.cost) next[i + k + 1] = { cost, from: i, before };
      }
    best = next;
  }
  const lines: string[] = [];
  let end = parts.length;
  for (let b = best[end]; b?.before; end = b.from, b = b.before) lines.unshift(parts.slice(b.from, end).join(" "));
  return lines.length === full.length ? lines : full;
}

// The largest size, in steps of 2 from `max` down to `min`, at which the text fits the box, broken into even lines.
// `lead` is the line height in text sizes.
export function fitText(text: string, box: { readonly width: number; readonly height: number }, sizes: { readonly max: number; readonly min: number; readonly lead: number }, measure: Measure): FittedText {
  const parts = partsOf(text);
  for (let size = sizes.max; ; size -= 2) {
    const widths = new Map<string, number>();
    const widthOf = (s: string) => {
      const known = widths.get(s);
      if (known !== undefined) return known;
      const w = measure(s, size);
      widths.set(s, w);
      return w;
    };
    const full = fullLines(parts, box.width, widthOf);
    const height = full.length * size * sizes.lead;
    const fits = height <= box.height && parts.every((p) => widthOf(p) <= box.width);
    if (fits || size <= sizes.min) return { size, lines: evenLines(parts, full, box.width, widthOf), height: Math.round(height), fits };
  }
}
