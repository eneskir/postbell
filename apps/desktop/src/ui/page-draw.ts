import { luminance, ratioOf, READABLE, rgbOf } from "../core/contrast.ts";
import { layoutPage, type PagePhoto, type PlacedText, type TextFont } from "../core/page-layout.ts";
import { SHEET_COLORS, type PageLook } from "../core/page-look.ts";
import type { Box, Spot } from "../core/page-place.ts";
import type { Page, PageCheck } from "../core/pages.ts";

export type LoadedPhoto = PagePhoto & { readonly image: HTMLImageElement };
// `spot`: where the page's photo can be moved and enlarged.
export type DrawnPage = { readonly canvas: HTMLCanvasElement; readonly checks: readonly PageCheck[]; readonly spot: Spot | null };

type Context = CanvasRenderingContext2D;

// Where a line's letters stand in its line height, in text sizes from the top.
const BASELINE = 0.82;
// What draws the text when its font is missing; no look names these two on its own.
const FALLBACKS = ["monospace", "serif"];
const PROBE_TEXT = "Handgloves 0123 ığş";

function setFont(ctx: Context, size: number, font: TextFont) {
  ctx.font = `${font.weight} ${size}px "${font.name}"`;
  ctx.fontKerning = "normal";
  ctx.wordSpacing = font.tight ? `${-0.09 * size}px` : "0px";
}

const newContext = (): Context => document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
let shared: Context | undefined;
const scratch = (): Context => (shared ??= newContext());

const measure = (text: string, size: number, font: TextFont): number => {
  const ctx = scratch();
  setFont(ctx, size, font);
  return ctx.measureText(text).width;
};

export class FontMissing extends Error {
  readonly font: string;
  constructor(font: string) {
    super(`FONT_MISSING: ${font}`);
    this.font = font;
  }
}

// A canvas draws a font this computer does not have in another one and says nothing. Then its text is as wide as that
// other font's, whichever that is.
export function hasFont(name: string): boolean {
  const ctx = scratch();
  ctx.wordSpacing = "0px";
  const width = (family: string) => {
    ctx.font = `40px ${family}`;
    return ctx.measureText(PROBE_TEXT).width;
  };
  return FALLBACKS.some((f) => width(`"${name}", ${f}`) !== width(f));
}

// The look's fonts, ready to draw with. Rejects with `FontMissing`.
export async function loadFonts(look: PageLook): Promise<void> {
  for (const { name, weight } of [look.font, look.small]) {
    // Only a font the app brings with it loads here; for one of the computer's this gives an empty list.
    await document.fonts.load(`${weight} 40px "${name}"`, PROBE_TEXT);
    if (!hasFont(name)) throw new FontMissing(name);
  }
}

// How far right of its starting point a line's first letter begins to show. Read from the drawn letter, as the font's
// own numbers are some pixels off for a variable font such as Bahnschrift.
const starts = new Map<string, number>();
function inkStart(line: string, size: number, font: TextFont): number {
  const letter = [...line][0] ?? "";
  const key = `${font.weight} ${size} ${font.name} ${letter}`;
  const known = starts.get(key);
  if (known !== undefined) return known;
  const ctx = scratch();
  const from = Math.ceil(size * 0.3);
  const side = Math.ceil(size * 1.6);
  ctx.canvas.width = side;
  ctx.canvas.height = side;
  setFont(ctx, size, font);
  ctx.fillText(letter, from, size * 1.1);
  const { data } = ctx.getImageData(0, 0, side, side);
  let left = from;
  scan: for (let x = 0; x < side; x++)
    for (let y = 0; y < side; y++)
      if ((data[(y * side + x) * 4 + 3] ?? 0) > 127) {
        left = x;
        break scan;
      }
  starts.set(key, left - from);
  return left - from;
}

const lineBoxes = ({ text, box, lead, font }: PlacedText): Box[] =>
  text.lines.map((line, i) => ({ x: box.x, y: box.y + i * text.size * lead, width: measure(line, text.size, font), height: text.size * lead }));

// The weakest contrast right behind the words, without the empty room beside short lines. A few stray pixels do not count.
function contrastBehind(ctx: Context, boxes: readonly Box[], color: string): number {
  const own = luminance(...rgbOf(color));
  const ratios: number[] = [];
  for (const b of boxes) {
    const x = Math.max(0, Math.floor(b.x));
    const y = Math.max(0, Math.floor(b.y));
    const width = Math.min(ctx.canvas.width, Math.ceil(b.x + b.width)) - x;
    const height = Math.min(ctx.canvas.height, Math.ceil(b.y + b.height)) - y;
    if (width < 1 || height < 1) continue;
    const { data } = ctx.getImageData(x, y, width, height);
    for (let i = 0; i + 2 < data.length; i += 4 * 37) ratios.push(ratioOf(own, luminance(data[i]!, data[i + 1]!, data[i + 2]!)));
  }
  ratios.sort((a, b) => a - b);
  return ratios[Math.floor(ratios.length / 50)] ?? 21;
}

// Eased, so that no edge shows where the shade begins.
function drawShade(ctx: Context, from: number, to: number, color: string) {
  const g = ctx.createLinearGradient(0, from, 0, to);
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const alpha = Math.round(0.94 * t * t * (3 - 2 * t) * 255);
    g.addColorStop(t, `${color}${alpha.toString(16).padStart(2, "0")}`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, from, ctx.canvas.width, ctx.canvas.height - from);
}

// Draws a page at its full size. The look's fonts must be loaded (`loadFonts`); `photo` is needed on a page that shows one.
export function drawPage(look: PageLook, page: Page, photo: LoadedPhoto | null, logo: HTMLImageElement | null): DrawnPage {
  const layout = layoutPage(look, page, photo, logo && { width: logo.naturalWidth, height: logo.naturalHeight }, measure);
  const ctx = newContext();
  const canvas = ctx.canvas;
  canvas.width = layout.page.width;
  canvas.height = layout.page.height;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = look.colors[layout.ground];
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (layout.photo && photo) {
    const { area, placed } = layout.photo;
    ctx.save();
    // A photo shown whole is not clipped: the clip would soften its edge a second time.
    if (placed.width > area.width || placed.height > area.height) {
      ctx.beginPath();
      ctx.rect(area.x, area.y, area.width, area.height);
      ctx.clip();
    }
    ctx.drawImage(photo.image, placed.x, placed.y, placed.width, placed.height);
    ctx.restore();
  }
  if (layout.shade) drawShade(ctx, layout.shade.from, layout.shade.to, look.colors[layout.ground]);
  if (layout.logo && logo) ctx.drawImage(logo, layout.logo.x, layout.logo.y, layout.logo.width, layout.logo.height);

  const checks = [...layout.checks];
  for (const t of layout.texts) {
    const ratio = contrastBehind(ctx, lineBoxes(t), look.colors[t.color]);
    if (ratio < READABLE) checks.push({ code: "contrast", part: t.part, value: Math.round(ratio * 10) / 10 });
  }
  for (const { text, box, lead, font, color } of layout.texts)
    for (const [i, line] of text.lines.entries()) {
      // Every line stands on the margin with its ink, not with the empty room its font leaves beside it.
      const start = inkStart(line, text.size, font);
      setFont(ctx, text.size, font);
      ctx.fillStyle = look.colors[color];
      ctx.fillText(line, box.x - start, box.y + i * text.size * lead + text.size * BASELINE);
    }
  return { canvas, checks, spot: layout.photo?.spot ?? null };
}

export const JPEG_QUALITY = 0.95;

// The page as the file that is posted.
export async function jpegOf(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", JPEG_QUALITY));
  if (!blob) throw new Error("CANVAS_BLOB");
  return blob;
}

const SHEET_SIDE = 1560;
const SHEET_GAP = 24;
const SHEET_NUMBER = 44;

// All pages in rows on one picture with their numbers, small enough for an AI app to see whole.
export function drawSheet(pages: readonly HTMLCanvasElement[]): HTMLCanvasElement {
  const columns = pages.length <= 4 ? pages.length : Math.max(3, Math.min(5, Math.ceil(pages.length / 2)));
  const rows = Math.ceil(pages.length / columns);
  const shape = Math.max(...pages.map((p) => p.height / p.width));
  const cell = Math.floor(Math.min((SHEET_SIDE - SHEET_GAP) / columns - SHEET_GAP, ((SHEET_SIDE - SHEET_GAP) / rows - SHEET_GAP - SHEET_NUMBER) / shape));
  const line = Math.round(cell * shape) + SHEET_NUMBER + SHEET_GAP;
  const ctx = newContext();
  ctx.canvas.width = columns * (cell + SHEET_GAP) + SHEET_GAP;
  ctx.canvas.height = rows * line + SHEET_GAP;
  ctx.fillStyle = SHEET_COLORS.ground;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = SHEET_COLORS.number;
  ctx.font = "700 32px Inter, sans-serif";
  for (const [i, page] of pages.entries()) {
    const x = SHEET_GAP + (i % columns) * (cell + SHEET_GAP);
    const y = SHEET_GAP + Math.floor(i / columns) * line;
    ctx.fillText(String(i + 1), x, y + 32);
    ctx.drawImage(page, x, y + SHEET_NUMBER, cell, Math.round((cell * page.height) / page.width));
  }
  return ctx.canvas;
}

export async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  // The shell answers the app's own origin with CORS, so the canvas the picture is drawn on can be read.
  image.crossOrigin = "anonymous";
  image.src = url;
  await image.decode();
  return image;
}
