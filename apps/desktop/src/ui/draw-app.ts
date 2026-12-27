import { isExamplesJob, readDrawJob, withDrawn, type DrawAnswer, type DrawError } from "../core/draw-job.ts";
import { showsPhoto } from "../core/page-layout.ts";
import { serializePages } from "../core/pages.ts";
import { drawPage, drawSheet, FontMissing, JPEG_QUALITY, jpegOf, loadFonts, loadImage, type LoadedPhoto } from "./page-draw.ts";

// What the window of `postbell --draw` may ask of the shell (`draw.rs`), and nothing else.
export type DrawPort = {
  job(): Promise<unknown>;
  url(folder: string, name: string): string;
  // Keeps page `n` as a file and gives the file's name, which comes from its content.
  page(n: number, bytes: Uint8Array): Promise<string>;
  // Hands over the answer; the program then ends.
  done(answer: DrawAnswer): Promise<void>;
};

class Refused extends Error {
  readonly error: DrawError;
  constructor(error: DrawError) {
    super(error.code);
    this.error = error;
  }
}

const inBase64 = (sheet: HTMLCanvasElement): string => {
  const url = sheet.toDataURL("image/jpeg", JPEG_QUALITY);
  return url.slice(url.indexOf(",") + 1);
};

// No example is drawn larger than this, so that photos of many megapixels do not all stay in memory.
const EXAMPLE_SIDE = 1080;

async function drawExample(url: string): Promise<HTMLCanvasElement> {
  const image = await loadImage(url);
  const scale = Math.min(1, EXAMPLE_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function draw(port: DrawPort): Promise<DrawAnswer> {
  const raw = await port.job();
  if (isExamplesJob(raw)) {
    const drawn: HTMLCanvasElement[] = [];
    for (const name of raw.examples) drawn.push(await drawExample(port.url(raw.folder, name)));
    return { sheet: inBase64(drawSheet(drawn)) };
  }
  const read = readDrawJob(raw);
  if (!read.ok) throw new Refused(read.error);
  const { folder, set } = read.job;
  await loadFonts(set.look).catch((e: unknown) => {
    throw e instanceof FontMissing ? new Refused({ code: "font-missing", font: e.font }) : e;
  });
  const load = (name: string, error: DrawError) =>
    loadImage(port.url(folder, name)).catch(() => {
      throw new Refused(error);
    });
  const logo = set.look.logo === undefined ? null : await load(set.look.logo, { code: "logo-unreadable" });
  const photos = new Map<string, LoadedPhoto>();
  for (const { id, path, ...about } of set.pictures) {
    const image = await load(path, { code: "picture-unreadable", picture: id });
    photos.set(id, { ...about, image, width: image.naturalWidth, height: image.naturalHeight });
  }
  const drawn = set.pages.map((p) => drawPage(set.look, p, showsPhoto(p) ? photos.get(p.picture)! : null, logo));
  const files = await Promise.all(drawn.map(async ({ canvas, checks }, i) => ({ file: await port.page(i + 1, new Uint8Array(await (await jpegOf(canvas)).arrayBuffer())), checks })));
  return { pages: serializePages(withDrawn(set, files)), sheet: inBase64(drawSheet(drawn.map((d) => d.canvas))) };
}

export async function runDraw(port: DrawPort): Promise<void> {
  const answer = await draw(port).catch((e: unknown): DrawAnswer => ({ error: e instanceof Refused ? e.error : { code: "draw-failed", detail: String(e) } }));
  await port.done(answer);
}
