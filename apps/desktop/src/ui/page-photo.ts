import { loadImage } from "./page-draw.ts";

const PHOTO_TYPES: Readonly<Record<string, string>> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export const PHOTO_ACCEPT = Object.keys(PHOTO_TYPES).join(",");
// What the shell serves again (`src-tauri/src/board.rs`).
const PHOTO_BYTES = 40 * 1024 * 1024;
const PHOTO_PIXELS = 150_000_000;

export const canBePhoto = (file: Blob): boolean => file.type in PHOTO_TYPES && file.size <= PHOTO_BYTES;

// The name of a file in a post comes from its content.
export async function markOf(blob: Blob): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(hash).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// `path`: its name in the post's folder. `url` is the caller's to revoke.
export type Photo = { readonly path: string; readonly url: string; readonly image: HTMLImageElement };

// A photo of the designer's, ready to draw; null for a file no page can show.
export async function openPhoto(file: Blob): Promise<Photo | null> {
  if (!canBePhoto(file)) return null;
  const url = URL.createObjectURL(file);
  const image = await loadImage(url).catch(() => null);
  const mark = image && image.naturalWidth * image.naturalHeight <= PHOTO_PIXELS ? await markOf(file).catch(() => null) : null;
  if (image && mark) return { path: `postbell-picture-${mark}.${PHOTO_TYPES[file.type]}`, url, image };
  URL.revokeObjectURL(url);
  return null;
}
