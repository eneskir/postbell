import { readDrawJob, withDrawn, type DrawAnswer, type DrawError } from "../core/draw-job.ts";
import { showsPhoto } from "../core/page-layout.ts";
import { serializePages } from "../core/pages.ts";
import { drawPage, drawSheet, FontMissing, loadFonts, loadImage, type LoadedPhoto } from "./page-draw.ts";

// What the window of `postbell --draw` may ask of the shell (`draw.rs`), and nothing else.
export type DrawPort = {
  job(): Promise<unknown>;
  url(folder: string, name: string): string;
  // Keeps page `n` as a file and gives the file's name, which comes from its content.
  page(n: number, bytes: Uint8Array): Promise<string>;
  // Hands over the answer; the program then ends.
  done(answer: DrawAnswer): Promise<void>;
};

const QUALITY = 0.95;

async function jpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", QUALITY));
  if (!blob) throw new Error("CANVAS_BLOB");
  return new Uint8Array(await blob.arrayBuffer());
}

class Refused extends Error {
  readonly error: DrawError;
  constructor(error: DrawError) {
    super(error.code);
    this.error = error;
  }
}

async function draw(port: DrawPort): Promise<DrawAnswer> {
  const read = readDrawJob(await port.job());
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
  const files = await Promise.all(drawn.map(async ({ canvas, checks }, i) => ({ file: await port.page(i + 1, await jpeg(canvas)), checks })));
  const sheet = drawSheet(drawn.map((d) => d.canvas)).toDataURL("image/jpeg", QUALITY);
  return { pages: serializePages(withDrawn(set, files)), sheet: sheet.slice(sheet.indexOf(",") + 1) };
}

export async function runDraw(port: DrawPort): Promise<void> {
  const answer = await draw(port).catch((e: unknown): DrawAnswer => ({ error: e instanceof Refused ? e.error : { code: "draw-failed", detail: String(e) } }));
  await port.done(answer);
}
