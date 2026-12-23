import { fileNameOf } from "../core/draft.ts";
import type { ContentFile } from "../core/manifest.ts";
import { mp4Size, type VideoSize } from "../core/mp4.ts";

// A file added in the form and not in the post's folder yet: `url` shows it until then.
export type AddedFile = { readonly file: File; readonly url: string };
export type Measured = { readonly item: ContentFile; readonly added: AddedFile };

const imageSize = (url: string) =>
  new Promise<{ width: number; height: number } | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    img.onerror = () => resolve(null);
    img.src = url;
  });

// Read by playing it. A recording can state no length until it is sought to its end, so one that never does is given up.
const playedSize = (url: string) =>
  new Promise<VideoSize | null>((resolve) => {
    const v = document.createElement("video");
    const end = (size: VideoSize | null) => {
      clearTimeout(timer);
      v.removeAttribute("src");
      resolve(size);
    };
    const timer = setTimeout(() => end(null), 10_000);
    const known = () => {
      if (v.videoWidth > 0 && Number.isFinite(v.duration)) end({ width: v.videoWidth, height: v.videoHeight, durationSec: v.duration });
    };
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      if (v.videoWidth === 0) return end(null);
      if (Number.isFinite(v.duration)) return known();
      v.ondurationchange = known;
      v.currentTime = Number.MAX_SAFE_INTEGER;
    };
    v.onerror = () => end(null);
    v.src = url;
  });

const bytesOf = (file: File) => async (start: number, end: number) => new Uint8Array(await file.slice(start, end).arrayBuffer());

// Measures the files for the post, in order; `refused` holds the names of those that are no image or video, or cannot be read.
export async function measureFiles(files: readonly File[], taken: ReadonlySet<string>): Promise<{ readonly added: readonly Measured[]; readonly refused: readonly string[] }> {
  const ids = new Set(taken);
  const added: Measured[] = [];
  const refused: string[] = [];
  for (const file of files) {
    const name = fileNameOf(file.name, ids);
    if (!name) {
      refused.push(file.name);
      continue;
    }
    const url = URL.createObjectURL(file);
    const size = name.kind === "image" ? await imageSize(url) : ((await mp4Size(bytesOf(file), file.size).catch(() => null)) ?? (await playedSize(url)));
    if (!size) {
      URL.revokeObjectURL(url);
      refused.push(file.name);
      continue;
    }
    ids.add(name.id);
    const seconds = "durationSec" in size ? { durationSec: Math.round((size as VideoSize).durationSec * 1000) / 1000 } : {};
    added.push({ item: { id: name.id, kind: name.kind, role: "main", path: name.path, width: size.width, height: size.height, ...seconds }, added: { file, url } });
  }
  return { added, refused };
}
