import type { ContentFile } from "../core/manifest.ts";
import { withoutCredit, type DrawnFile } from "../core/page-edit.ts";
import type { PageLook } from "../core/page-look.ts";
import { madePages, pagesOfPhotos } from "../core/page-make.ts";
import type { PageSet } from "../core/pages.ts";
import { drawPage, FontMissing, jpegOf, loadFonts, loadImage } from "./page-draw.ts";
import { markOf, openPhoto } from "./page-photo.ts";
import type { PostFile } from "./post-save.ts";

// Why no pages were made: `photo` names the file no page can show.
export type Unmade = { readonly code: "font" | "logo" | "failed" } | { readonly code: "photo"; readonly name: string };
export type Made = { readonly ok: true; readonly set: PageSet; readonly images: readonly ContentFile[]; readonly files: readonly PostFile[] } | { readonly ok: false; readonly why: Unmade };

const no = (why: Unmade): Made => ({ ok: false, why });

// Draws a page for each of the designer's photos. `files` are what the post's folder gets: the photos, then the pages.
export async function makePages(look: PageLook, logoUrl: string | null, photos: readonly File[]): Promise<Made> {
  try {
    await loadFonts(look);
    const logo = logoUrl === null ? null : await loadImage(logoUrl).catch(() => "gone" as const);
    if (logo === "gone") return no({ code: "logo" });
    const kept = new Map<string, File>();
    const paths: string[] = [];
    const drawn: DrawnFile[] = [];
    const pages: PostFile[] = [];
    // One after another: twenty large photos at once would not fit in memory.
    for (const [i, file] of photos.entries()) {
      const photo = await openPhoto(file);
      if (!photo) return no({ code: "photo", name: file.name });
      const { image, path, url } = photo;
      const page = pagesOfPhotos(look, [path]).pages[0]!;
      const { canvas, checks } = drawPage(look, page, { image, width: image.naturalWidth, height: image.naturalHeight }, logo);
      URL.revokeObjectURL(url);
      const jpeg = await jpegOf(canvas);
      const name = `page-${i + 1}-${await markOf(jpeg)}.jpg`;
      kept.set(path, file);
      paths.push(path);
      drawn.push({ path: name, width: canvas.width, height: canvas.height, checks: withoutCredit(checks) });
      pages.push({ path: name, file: jpeg });
    }
    const { set, files } = madePages(pagesOfPhotos(look, paths), drawn);
    return { ok: true, set, images: files, files: [...[...kept].map(([path, file]) => ({ path, file })), ...pages] };
  } catch (e) {
    return no({ code: e instanceof FontMissing ? "font" : "failed" });
  }
}
