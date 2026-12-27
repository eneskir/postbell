import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { undecided, type WriteFailure, type Written } from "../core/decision-write.ts";
import { byDesigner, writtenHere } from "../core/draft.ts";
import { corrected, draftOfPage, isCorrected, missingIn, withNewFiles, withoutCredit, writtenOn, type DrawnFile, type PageDraft, type Missing, type PageDrafts, type Trouble } from "../core/page-edit.ts";
import { showsPhoto } from "../core/page-layout.ts";
import type { ReviewedPackage } from "../core/packages.ts";
import { serializePages, type PageSet, type PostPage } from "../core/pages.ts";
import type { Port } from "../core/port.ts";
import { drawPage, FontMissing, jpegOf, loadFonts, loadImage, type DrawnPage } from "./page-draw.ts";
import { canBePhoto, markOf, openPhoto } from "./page-photo.ts";
import { writePost, type PostFile } from "./post-save.ts";

// A page of the post on the card, with what is corrected on it. `page` is null until it is drawn, and stays as it was
// while it has no photo to show.
export type OpenPage = {
  readonly n: number;
  readonly file: string;
  readonly draft: PageDraft;
  readonly corrected: boolean;
  // The designer put the page back as it was, and can still take that back.
  readonly undone: boolean;
  readonly missing: Missing | null;
  readonly page: DrawnPage | null;
  readonly trouble: Trouble | null;
};

// `draft`: what was drawn.
type View = { readonly draft: string; readonly page: DrawnPage | null; readonly trouble: Trouble | null; readonly jpeg: { readonly blob: Blob; readonly url: string } | null };
type Views = ReadonlyMap<string, View>;

// A photo of the designer's: not in the post's folder until the correction is saved.
type Picked = { readonly blob: Blob; readonly url: string };
// A page becomes a file once the designer stops typing or dragging.
const REST_MS = 200;
const NO_VIEWS: Views = new Map();
const NO_DRAFTS: PageDrafts = new Map();

const breathe = () => new Promise((r) => setTimeout(r));

// A post whose pages can be corrected here: written by Postbell, made of pages, still waiting for a decision.
type Post = { readonly key: string; readonly pkg: ReviewedPackage; readonly folder: string; readonly set: PageSet };
const postOf = (pkg: ReviewedPackage | null, folder: string | null): Post | null =>
  pkg?.pages && folder !== null && undecided(pkg) && writtenHere(pkg.dir, pkg.files) ? { key: `${pkg.brand}/${pkg.dir}`, pkg, folder, set: pkg.pages } : null;
// A drawing belongs to one reading of the post, its look and its logo's file included: a post made anew from the same
// photos can have the same files.
const readingOf = ({ key, pkg, set }: Post) => JSON.stringify([key, pkg.manifest, set.look, pkg.files.find((f) => f.path === set.look.logo) ?? null]);

function pagesOf({ set }: Post, drafts: PageDrafts, views: Views, undone: PageDrafts = NO_DRAFTS): readonly OpenPage[] {
  return set.pages.map((p, i) => {
    const draft = drafts.get(p.file) ?? draftOfPage(set, p);
    const view = views.get(p.file);
    return { n: i + 1, file: p.file, draft, corrected: isCorrected(set, p, draft), undone: undone.has(p.file), missing: missingIn(draft), page: view?.page ?? null, trouble: view?.trouble ?? null };
  });
}

type Deps = {
  readonly port: Port;
  // The post on the card, and its brand's folder.
  readonly pkg: ReviewedPackage | null;
  readonly folder: string | null;
  // The file of the page shown alone.
  readonly shown: string | null;
  // Pages, by their number, whose corrections could not be kept, because the post was changed elsewhere.
  readonly onLost: (pages: readonly number[]) => void;
};

// The number a page was drawn with, in its file's name.
const numberOf = (file: string) => Number(/^page-([0-9]+)[-.]/.exec(file)?.[1] ?? 1);

// What the designer had written on page `n` when it was changed elsewhere.
export type LostWords = { readonly n: number; readonly words: readonly string[] };
const NO_LOST: readonly LostWords[] = [];

export type Saved = ({ readonly ok: true } & Written) | { readonly ok: false; readonly code: WriteFailure };

// The designer's corrections of the pages of the post on the card. Like notes, they are kept while Postbell runs and
// written with the next decision.
export function usePageCorrections({ port, pkg, folder, shown, onLost }: Deps) {
  const [all, setAll] = useState<ReadonlyMap<string, PageDrafts>>(new Map());
  // What was corrected on a page before it was put back as it was, until it is corrected anew.
  const [allUndone, setAllUndone] = useState<ReadonlyMap<string, PageDrafts>>(new Map());
  const [drawn, setDrawn] = useState<{ readonly of: string; readonly views: Views }>({ of: "", views: NO_VIEWS });
  const picked = useRef(new Map<string, Picked>());
  const jpegs = useRef(new Set<string>());
  // The posts a chosen photo is being read for, one entry for each photo.
  const [picking, setPicking] = useState<readonly string[]>([]);
  const loaded = useRef({ of: "", images: new Map<string, Promise<HTMLImageElement>>() });

  const post = useMemo(() => postOf(pkg, folder), [pkg, folder]);
  const of = post ? readingOf(post) : "";
  const drafts = (post && all.get(post.key)) || NO_DRAFTS;
  const undone = (post && allUndone.get(post.key)) || NO_DRAFTS;
  const views = drawn.of === of ? drawn.views : NO_VIEWS;

  const setUndone = (file: string, draft: PageDraft | null) =>
    post && setAllUndone((m) => {
      const pages = new Map(m.get(post.key));
      if (draft) pages.set(file, draft);
      else pages.delete(file);
      return new Map(m).set(post.key, pages);
    });
  const change = (file: string, to: Partial<PageDraft>) => {
    const page = post?.set.pages.find((p) => p.file === file);
    if (!post || !page) return;
    setAll((m) => {
      const pages = new Map(m.get(post.key));
      const before = draftOfPage(post.set, page);
      const draft = { ...(pages.get(file) ?? before), ...to };
      if (JSON.stringify(draft) === JSON.stringify(before)) pages.delete(file);
      else pages.set(file, draft);
      return new Map(m).set(post.key, pages);
    });
    if (undone.has(file)) setUndone(file, null);
  };
  // Puts the page back as it was, and the second time as it was corrected.
  const undo = (file: string) => {
    const before = undone.get(file);
    if (before) return change(file, before);
    const draft = drafts.get(file);
    if (!post || !draft) return;
    setAll((m) => new Map(m).set(post.key, new Map([...drafts].filter(([f]) => f !== file))));
    setUndone(file, draft);
  };

  const draftsOf = (brand: string, dir: string): PageDrafts => all.get(`${brand}/${dir}`) ?? NO_DRAFTS;
  // For a post written or removed here: from now on its pages have these drafts and no others. At once, as the same save can
  // go on to approve the post.
  const setDrafts = (brand: string, dir: string, drafts: PageDrafts) => {
    const key = `${brand}/${dir}`;
    flushSync(() => {
      setAll((m) => new Map(m).set(key, drafts));
      setAllUndone((m) => new Map([...m].filter(([k]) => k !== key)));
    });
  };

  const lost = useRef(onLost);
  useEffect(() => {
    lost.current = onLost;
  });
  // A page an AI app has drawn anew has another file: what was corrected on the earlier one is about a page that is gone.
  // The words stay on screen until the post is decided, for the designer to use again.
  const [allLost, setAllLost] = useState<ReadonlyMap<string, readonly LostWords[]>>(new Map());
  const read = useRef(new Map<string, PageSet>());
  const numberIn = (set: PageSet | undefined, file: string) => (set?.pages.findIndex((p) => p.file === file) ?? -1) + 1 || numberOf(file);
  // Takes the corrections of these files out of the post and answers with their pages' numbers.
  const lose = (key: string, gone: PageDrafts): readonly number[] => {
    const before = read.current.get(key);
    const pages = [...gone].map(([file, draft]) => ({ n: numberIn(before, file), words: writtenOn(before, file, draft) })).sort((a, b) => a.n - b.n);
    const written = pages.filter((p) => p.words.length > 0);
    setAll((m) => new Map(m).set(key, new Map([...(m.get(key) ?? NO_DRAFTS)].filter(([file]) => !gone.has(file)))));
    if (written.length > 0) setAllLost((m) => new Map(m).set(key, [...(m.get(key) ?? NO_LOST), ...written]));
    return pages.map((p) => p.n);
  };
  useEffect(() => {
    if (!post) return;
    const gone = new Map([...drafts].filter(([file]) => !post.set.pages.some((p) => p.file === file)));
    if (gone.size > 0) lost.current(lose(post.key, gone));
    read.current.set(post.key, post.set);
  }, [post, drafts]);
  const forget = (brand: string, dir: string) => {
    const key = `${brand}/${dir}`;
    setDrafts(brand, dir, NO_DRAFTS);
    setAllLost((m) => new Map([...m].filter(([k]) => k !== key)));
    read.current.delete(key);
  };
  const decided = pkg && !undecided(pkg) ? `${pkg.brand}/${pkg.dir}` : null;
  if (decided !== null && allLost.has(decided)) setAllLost((m) => new Map([...m].filter(([key]) => key !== decided)));

  // Files no page shows any more are let go: a photo can be 40 MB.
  useEffect(() => {
    const used = new Set([...all.values(), ...allUndone.values()].flatMap((pages) => [...pages.values()].map((d) => d.photo?.path)));
    for (const [path, { url }] of picked.current)
      if (!used.has(path)) {
        URL.revokeObjectURL(url);
        picked.current.delete(path);
      }
  }, [all, allUndone]);
  useEffect(() => {
    const used = new Set([...drawn.views.values()].map((v) => v.jpeg?.url));
    for (const url of jpegs.current)
      if (!used.has(url)) {
        URL.revokeObjectURL(url);
        jpegs.current.delete(url);
      }
  }, [drawn]);

  const imageOf = ({ key, pkg, folder }: Post, path: string): Promise<HTMLImageElement> => {
    if (loaded.current.of !== key) loaded.current = { of: key, images: new Map() };
    const { images } = loaded.current;
    const stamp = pkg.files.find((f) => f.path === path);
    const kept = JSON.stringify([path, stamp?.size, stamp?.modifiedMs]);
    const known = images.get(kept);
    if (known) return known;
    const url = picked.current.get(path)?.url ?? (stamp ? port.files.url(folder, `${pkg.dir}/${path}`, stamp) : null);
    const image = url === null ? Promise.reject<HTMLImageElement>(new Error("PICTURE_GONE")) : loadImage(url);
    images.set(kept, image);
    // One that failed is tried again with the next drawing.
    image.catch(() => images.delete(kept));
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
    const drawn = drawPage(one.look, page, photo, logo);
    return as(byDesigner(post.pkg.dir) ? { ...drawn, checks: withoutCredit(drawn.checks) } : drawn, null);
  };

  const pages = post ? pagesOf(post, drafts, views, undone) : [];
  const changed = pages.filter((p) => p.corrected);

  // What the post's pages show now, and what is wrong with them: a correction may bring a check or take one away.
  const set = useMemo(() => {
    if (!post) return pkg?.pages ?? null;
    const open = pagesOf(post, drafts, views).filter((p) => p.corrected && p.missing !== "photo");
    if (open.length === 0) return post.set;
    const next = corrected(post.set, new Map(open.map((p) => [p.file, p.draft])));
    return { ...next, pages: next.pages.map((p) => ({ ...p, checks: open.find((o) => o.file === p.file)?.page?.checks ?? p.checks })) };
  }, [pkg, post, drafts, views]);

  // The page shown alone is drawn as well: its photo can be taken hold of before anything is corrected.
  const wanted = pages
    .filter((p) => (p.corrected || p.file === shown) && p.missing !== "photo" && views.get(p.file)?.draft !== JSON.stringify(p.draft))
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
        jpegs.current.add(jpeg.url);
        setDrawn((d) => (d.of === of && d.views.get(file) === view ? { of, views: new Map(d.views).set(file, { ...view, jpeg }) } : d));
      }
    }, REST_MS);
    return () => clearTimeout(timer);
  }, [of, views, bare.join("/")]);

  // Answers whether the file can be used.
  const pick = async (file: string, chosen: File): Promise<boolean> => {
    if (!post) return false;
    setPicking((keys) => [...keys, post.key]);
    try {
      return await take(file, chosen);
    } finally {
      setPicking((keys) => keys.filter((_, i) => i !== keys.indexOf(post.key)));
    }
  };
  const take = async (file: string, chosen: File): Promise<boolean> => {
    if (!canBePhoto(chosen)) return false;
    // A copy: the file may be moved or changed before the correction is saved.
    const blob = await chosen.arrayBuffer().then(
      (bytes) => new Blob([bytes], { type: chosen.type }),
      () => null,
    );
    const photo = blob && (await openPhoto(blob));
    if (!photo) return false;
    const { path, url } = photo;
    // The page was drawn anew while the photo was read.
    const now = post && read.current.get(post.key);
    if (now && !now.pages.some((p) => p.file === file)) {
      if (!picked.current.has(path)) URL.revokeObjectURL(url);
      lost.current([numberIn(post.set, file)]);
      return true;
    }
    if (picked.current.has(path)) URL.revokeObjectURL(url);
    else picked.current.set(path, { blob, url });
    // Another photo has its own subject and its own maker.
    change(file, { photo: { path, keep: null }, credit: "", move: null });
    return true;
  };

  // Writes what is corrected in a post, and of its files only what that changes. Answers with the manifest the post has then.
  const save = async (pkg: ReviewedPackage, folder: string): Promise<Saved> => {
    const key = `${pkg.brand}/${pkg.dir}`;
    const post = postOf(pkg, folder);
    // The post has no pages any more: the designer looks at it again first, with the words written on them beside it.
    const left = all.get(key);
    if (pkg.pages === null && left?.size) {
      lose(key, left);
      return { ok: false, code: "package-changed" };
    }
    if (picking.includes(key)) return { ok: false, code: "page-unfinished" };
    const known = post && drawn.of === readingOf(post) ? drawn.views : NO_VIEWS;
    const changed = post ? pagesOf(post, all.get(post.key) ?? NO_DRAFTS, known).filter((p) => p.corrected) : [];
    if (!post || changed.length === 0) return { ok: true, manifest: pkg.manifest, files: pkg.files };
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
      const path = `page-${numberOf(file)}-${await markOf(blob)}.jpg`;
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
    const saved = new Map(changed.map((p) => [p.file, JSON.stringify(p.draft)]));
    setAll((m) => new Map(m).set(key, new Map([...(m.get(key) ?? NO_DRAFTS)].filter(([file, d]) => saved.get(file) !== JSON.stringify(d)))));
    return { ok: true, manifest: r.value.manifest, files: [...pkg.files, ...r.value.files] };
  };

  return {
    // None for a post that has no pages to correct here.
    pages,
    changed,
    lost: (pkg && allLost.get(`${pkg.brand}/${pkg.dir}`)) ?? NO_LOST,
    // A photo chosen for this post is still being read.
    picking: post !== null && picking.includes(post.key),
    set,
    // A corrected page as a file to show in place of the post's.
    url: (file: string): string | null => (changed.some((p) => p.file === file) ? (views.get(file)?.jpeg?.url ?? null) : null),
    draftsOf,
    setDrafts,
    forget,
    change,
    undo,
    pick,
    save,
  };
}
