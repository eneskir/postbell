import { useEffect, useMemo, useRef, useState } from "react";
import { undecided, type WriteFailure } from "../core/decision-write.ts";
import { writtenHere } from "../core/draft.ts";
import { corrected, draftOfPage, isCorrected, missingIn, withNewFiles, type DrawnFile, type PageDraft, type Missing, type PageDrafts, type Trouble } from "../core/page-edit.ts";
import { showsPhoto } from "../core/page-layout.ts";
import type { ReviewedPackage } from "../core/packages.ts";
import { serializePages, type PageSet, type PostPage } from "../core/pages.ts";
import type { Port } from "../core/port.ts";
import { drawPage, FontMissing, jpegOf, loadFonts, loadImage, type DrawnPage } from "./page-draw.ts";
import { writePost, type PostFile } from "./post-save.ts";

// A page of the post on the card, with what is corrected on it. `page` is null until it is drawn, and stays as it was
// while a field it needs is empty.
export type OpenPage = {
  readonly n: number;
  readonly file: string;
  readonly draft: PageDraft;
  readonly corrected: boolean;
  readonly missing: Missing | null;
  readonly page: DrawnPage | null;
  readonly trouble: Trouble | null;
};

// `draft`: what was drawn.
type View = { readonly draft: string; readonly page: DrawnPage | null; readonly trouble: Trouble | null; readonly jpeg: { readonly blob: Blob; readonly url: string } | null };
type Views = ReadonlyMap<string, View>;

// A photo of the designer's: not in the post's folder until the correction is saved.
type Picked = { readonly blob: Blob; readonly url: string };
const PHOTO_TYPES: Readonly<Record<string, string>> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export const PHOTO_ACCEPT = Object.keys(PHOTO_TYPES).join(",");
// What the shell serves again (`src-tauri/src/board.rs`).
const PHOTO_BYTES = 40 * 1024 * 1024;
const PHOTO_PIXELS = 150_000_000;
// A page becomes a file once the designer stops typing or dragging.
const REST_MS = 200;
const NO_VIEWS: Views = new Map();
const NO_DRAFTS: PageDrafts = new Map();

const breathe = () => new Promise((r) => setTimeout(r));

async function markOf(blob: Blob): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(hash).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// A post whose pages can be corrected here: written by Postbell, made of pages, still waiting for a decision.
type Post = { readonly key: string; readonly pkg: ReviewedPackage; readonly folder: string; readonly set: PageSet };
const postOf = (pkg: ReviewedPackage | null, folder: string | null): Post | null =>
  pkg?.pages && folder !== null && undecided(pkg) && writtenHere(pkg.dir, pkg.files) ? { key: `${pkg.brand}/${pkg.dir}`, pkg, folder, set: pkg.pages } : null;
// A drawing belongs to one reading of the post.
const readingOf = (post: Post) => `${post.key} ${post.pkg.manifest}`;

function pagesOf({ set }: Post, drafts: PageDrafts, views: Views): readonly OpenPage[] {
  return set.pages.map((p, i) => {
    const draft = drafts.get(p.file) ?? draftOfPage(set, p);
    const view = views.get(p.file);
    return { n: i + 1, file: p.file, draft, corrected: isCorrected(set, p, draft), missing: missingIn(draft), page: view?.page ?? null, trouble: view?.trouble ?? null };
  });
}

type Deps = {
  readonly port: Port;
  // The post on the card, and its brand's folder.
  readonly pkg: ReviewedPackage | null;
  readonly folder: string | null;
  // The file of the page shown alone.
  readonly shown: string | null;
  // Corrections of pages that left the post, because it was changed elsewhere.
  readonly onLost: (pages: number) => void;
};

export type Saved = { readonly ok: true; readonly manifest: string } | { readonly ok: false; readonly code: WriteFailure };

// The designer's corrections of the pages of the post on the card. Like notes, they are kept while Postbell runs and
// written with the next decision.
export function usePageCorrections({ port, pkg, folder, shown, onLost }: Deps) {
  const [all, setAll] = useState<ReadonlyMap<string, PageDrafts>>(new Map());
  const [drawn, setDrawn] = useState<{ readonly of: string; readonly views: Views }>({ of: "", views: NO_VIEWS });
  const picked = useRef(new Map<string, Picked>());
  const loaded = useRef({ of: "", images: new Map<string, Promise<HTMLImageElement>>() });

  const post = useMemo(() => postOf(pkg, folder), [pkg, folder]);
  const of = post ? readingOf(post) : "";
  const drafts = (post && all.get(post.key)) || NO_DRAFTS;
  const views = drawn.of === of ? drawn.views : NO_VIEWS;

  // `null` puts the page back as it was.
  const change = (file: string, to: Partial<PageDraft> | null) => {
    const page = post?.set.pages.find((p) => p.file === file);
    if (!post || !page) return;
    setAll((m) => {
      const pages = new Map(m.get(post.key));
      if (to) pages.set(file, { ...(pages.get(file) ?? draftOfPage(post.set, page)), ...to });
      else pages.delete(file);
      return new Map(m).set(post.key, pages);
    });
  };

  const lost = useRef(onLost);
  useEffect(() => {
    lost.current = onLost;
  });
  // A page an AI app has drawn anew has another file: what was corrected on the earlier one is about a page that is gone.
  useEffect(() => {
    if (!post) return;
    const kept = [...drafts].filter(([file]) => post.set.pages.some((p) => p.file === file));
    if (kept.length === drafts.size) return;
    setAll((m) => new Map(m).set(post.key, new Map(kept)));
    lost.current(drafts.size - kept.length);
  }, [post, drafts]);

  const imageOf = ({ key, pkg, folder }: Post, path: string): Promise<HTMLImageElement> => {
    if (loaded.current.of !== key) loaded.current = { of: key, images: new Map() };
    const { images } = loaded.current;
    const known = images.get(path);
    if (known) return known;
    const stamp = pkg.files.find((f) => f.path === path);
    const url = picked.current.get(path)?.url ?? (stamp ? port.files.url(folder, `${pkg.dir}/${path}`, stamp) : null);
    const image = url === null ? Promise.reject<HTMLImageElement>(new Error("PICTURE_GONE")) : loadImage(url);
    images.set(path, image);
    // One that failed is tried again with the next drawing.
    image.catch(() => images.delete(path));
    return image;
  };

  const draw = async (post: Post, file: string, draft: PageDraft): Promise<View> => {
    const one = corrected(post.set, new Map([[file, draft]]));
    const page = one.pages.find((p) => p.file === file)!;
    const as = (page: DrawnPage | null, trouble: Trouble | null): View => ({ draft: JSON.stringify(draft), page, trouble, jpeg: null });
    try {
      await loadFonts(one.look);
    } catch (e) {
      if (e instanceof FontMissing) return as(null, "font");
      throw e;
    }
    const orNone = (path: string | undefined) => (path === undefined ? null : imageOf(post, path).catch(() => "gone" as const));
    const logo = await orNone(one.look.logo);
    if (logo === "gone") return as(null, "logo");
    const picture = showsPhoto(page) ? one.pictures.find((p) => p.id === page.picture) : undefined;
    const image = await orNone(picture?.path);
    if (image === "gone") return as(null, "photo");
    const photo = picture && image ? { ...picture, image, width: image.naturalWidth, height: image.naturalHeight } : null;
    return as(drawPage(one.look, page, photo, logo), null);
  };

  const pages = post ? pagesOf(post, drafts, views) : [];
  const changed = pages.filter((p) => p.corrected);

  // What the post's pages show now, and what is wrong with them: a correction may bring a check or take one away.
  const set = useMemo(() => {
    if (!post) return pkg?.pages ?? null;
    const done = new Map(pagesOf(post, drafts, views).flatMap((p) => (p.corrected && !p.missing ? [[p.file, p] as const] : [])));
    if (done.size === 0) return post.set;
    const next = corrected(post.set, new Map([...done].map(([file, p]) => [file, p.draft])));
    return { ...next, pages: next.pages.map((p) => ({ ...p, checks: done.get(p.file)?.page?.checks ?? p.checks })) };
  }, [pkg, post, drafts, views]);

  // The page shown alone is drawn as well: its photo can be taken hold of before anything is corrected.
  const wanted = pages
    .filter((p) => (p.corrected || p.file === shown) && !p.missing && views.get(p.file)?.draft !== JSON.stringify(p.draft))
    .sort((a, b) => Number(b.file === shown) - Number(a.file === shown));
  const work = JSON.stringify([of, wanted.map((p) => [p.file, p.draft])]);
  useEffect(() => {
    if (!post || wanted.length === 0) return;
    let gone = false;
    void (async () => {
      for (const { file, draft } of wanted) {
        // The window stays quick while the designer types.
        await breathe();
        if (gone) return;
        const view = await draw(post, file, draft);
        if (gone) return;
        setDrawn((d) => ({ of, views: new Map(d.of === of ? d.views : NO_VIEWS).set(file, view) }));
      }
    })();
    return () => {
      gone = true;
    };
  }, [work]);

  // The corrected pages as files, for the card's pictures.
  const bare = changed.filter((p) => p.page && !views.get(p.file)?.jpeg).map((p) => p.file);
  useEffect(() => {
    if (bare.length === 0) return;
    const timer = setTimeout(async () => {
      for (const file of bare) {
        const view = views.get(file);
        if (!view?.page) continue;
        const blob = await jpegOf(view.page.canvas);
        const jpeg = { blob, url: URL.createObjectURL(blob) };
        setDrawn((d) => (d.of === of && d.views.get(file) === view ? { of, views: new Map(d.views).set(file, { ...view, jpeg }) } : d));
      }
    }, REST_MS);
    return () => clearTimeout(timer);
  }, [of, views, bare.join("/")]);

  // Answers whether the file can be used.
  const pick = async (file: string, chosen: File): Promise<boolean> => {
    const type = PHOTO_TYPES[chosen.type];
    if (!type || chosen.size > PHOTO_BYTES) return false;
    // A copy: the file may be moved or changed before the correction is saved.
    const blob = await chosen.arrayBuffer().then(
      (bytes) => new Blob([bytes], { type: chosen.type }),
      () => null,
    );
    if (!blob) return false;
    const url = URL.createObjectURL(blob);
    const photo = await loadImage(url).catch(() => null);
    if (!photo || photo.naturalWidth * photo.naturalHeight > PHOTO_PIXELS) {
      URL.revokeObjectURL(url);
      return false;
    }
    const path = `postbell-picture-${await markOf(blob)}.${type}`;
    if (picked.current.has(path)) URL.revokeObjectURL(url);
    else picked.current.set(path, { blob, url });
    // Another photo has its own subject and its own maker.
    change(file, { photo: { path, keep: null }, credit: "", move: null });
    return true;
  };

  // Writes what is corrected in a post, and of its files only what that changes. Answers with the manifest the post has then.
  const save = async (pkg: ReviewedPackage, folder: string): Promise<Saved> => {
    const post = postOf(pkg, folder);
    const known = post && drawn.of === readingOf(post) ? drawn.views : NO_VIEWS;
    const changed = post ? pagesOf(post, all.get(post.key) ?? NO_DRAFTS, known).filter((p) => p.corrected) : [];
    if (!post || changed.length === 0) return { ok: true, manifest: pkg.manifest };
    if (changed.some((p) => p.missing)) return { ok: false, code: "page-unfinished" };
    const { set } = post;
    const manifest = pkg.files.find((f) => f.path === "manifest.json");
    if (!manifest) return { ok: false, code: "package-changed" };
    const made = new Map<string, DrawnFile>();
    const files: PostFile[] = [];
    for (const { n, file, draft } of changed) {
      const last = known.get(file);
      const view = last?.draft === JSON.stringify(draft) ? last : await draw(post, file, draft);
      if (!view.page) return { ok: false, code: "page-unfinished" };
      const blob = view.jpeg?.blob ?? (await jpegOf(view.page.canvas));
      const { canvas, checks } = view.page;
      // The number stays the one of the earlier file, which no other page of the post has.
      const path = `page-${/^page-([0-9]+)[-.]/.exec(file)?.[1] ?? n}-${await markOf(blob)}.jpg`;
      made.set(file, { path, width: canvas.width, height: canvas.height, checks });
      if (path !== file) files.push({ path, file: blob });
    }
    const next = corrected(set, new Map(changed.map((p) => [p.file, p.draft])));
    for (const path of new Set(next.pictures.map((p) => p.path))) {
      const photo = picked.current.get(path);
      if (photo) files.unshift({ path, file: photo.blob });
    }
    const written = withNewFiles(next, pkg.manifest, made);
    const to = { dir: pkg.dir, previous: { size: manifest.size, modifiedMs: manifest.modifiedMs } };
    const r = await writePost(port.posts, { folder, files, to, manifest: () => written.manifest, pages: serializePages(written.set) }, () => undefined);
    if (!r.ok) return { ok: false, code: r.error.code === "post-changed" ? "package-changed" : r.error.code };
    setAll((m) => new Map([...m].filter(([k]) => k !== post.key)));
    return { ok: true, manifest: written.manifest };
  };

  return {
    // None for a post that has no pages to correct here.
    pages,
    changed,
    set,
    // A corrected page as a file to show in place of the post's.
    url: (file: string): string | null => (changed.some((p) => p.file === file) ? (views.get(file)?.jpeg?.url ?? null) : null),
    change,
    pick,
    save,
  };
}
