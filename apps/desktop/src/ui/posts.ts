import { useEffect, useRef, useState } from "react";
import { dayOf } from "../core/approval.ts";
import { asWritten, decidable, standingDecision, undecided, writeDay, writeDecision, type DecidablePackage, type WriteFailure, type WriteOutcome, type Written } from "../core/decision-write.ts";
import { blank, draftOf, draftProblems, editedManifest, editedTitle, manifestOf, newDraft, onNewFiles, POST_FILES_MAX, postIdOf, takenIds, titleOf, writtenHere, type PostDraft } from "../core/draft.ts";
import type { ReviewedPackage } from "../core/packages.ts";
import type { PageDrafts } from "../core/page-edit.ts";
import { DEFAULT_LOOK, lookOf } from "../core/page-look.ts";
import { startingDrafts } from "../core/page-make.ts";
import { serializePages } from "../core/pages.ts";
import type { Port } from "../core/port.ts";
import type { BrandId } from "../core/shares.ts";
import type { StoreFile } from "../core/store.ts";
import type { LocalDate } from "../core/time.ts";
import { localNow, momentNow } from "./clock.ts";
import type { Action } from "./components.tsx";
import { makePages } from "./page-make.ts";
import { measureFiles } from "./post-files.ts";
import { postForms, type PostEdit, type PostForm, type SaveStep } from "./post-forms.ts";
import { writePost } from "./post-save.ts";
import type { PanelState } from "./route.ts";
import { text, type Message } from "./text.ts";

type Deps = {
  readonly port: Port;
  // The store and the packages as last read, for work that goes on after a render.
  readonly storeNow: () => StoreFile | null;
  readonly packagesNow: () => readonly ReviewedPackage[];
  // Resolves once no decision is being written and the packages are read after it.
  readonly settled: () => Promise<void>;
  readonly reload: () => Promise<void>;
  readonly writeFile: (pkg: DecidablePackage, write: (folder: string) => Promise<WriteOutcome>) => Promise<WriteOutcome>;
  // The post with what is corrected on its pages written into it.
  readonly withCorrections: (pkg: DecidablePackage, folder: string) => Promise<DecidablePackage | Extract<WriteOutcome, { ok: false }>>;
  // What is not saved yet on a post's pages, and setting it for a post written or removed here.
  readonly draftsOf: (brand: BrandId, dir: string) => PageDrafts;
  readonly setDrafts: (brand: BrandId, dir: string, drafts: PageDrafts) => void;
  // For a post that is gone: a new one can take its folder.
  readonly forget: (brand: BrandId, dir: string) => void;
  readonly showPages: (p: ReviewedPackage) => void;
  readonly say: (message: Message, action?: Action) => void;
  readonly panel: PanelState;
  readonly showPanel: (p: PanelState) => void;
  readonly closePanel: () => void;
  readonly goApproval: (brand: BrandId) => void;
};

export const postKey = (brand: BrandId, dir: string | null) => `${brand}/${dir ?? ""}`;
const keyOfPanel = (p: PanelState) => (p.kind === "post" ? postKey(p.brand, p.dir) : null);
const IDLE: SaveStep = { kind: "idle" };

export type PostDesk = ReturnType<typeof usePosts>;

// Writing, editing and removing the designer's own posts: the forms and what their buttons do.
export function usePosts(d: Deps) {
  const [forms] = useState(postForms);
  const deps = useRef(d);
  useEffect(() => {
    deps.current = d;
  });
  // Files are measured one batch after another, so two batches never take the same name.
  const measuring = useRef<Promise<void>>(Promise.resolve());

  const fresh = (draft: PostDraft, edit: PostEdit | null, taken: Iterable<string>): PostForm => ({ draft, edit, added: new Map(), taken: new Set(taken), reading: 0, refused: [], full: false, unmade: null, words: new Map(), tried: 0, step: IDLE });
  const find = (brand: BrandId, dir: string) => deps.current.packagesNow().find((p) => p.brand === brand && p.dir === dir);

  // Opens the brand's new post, as it was left when it was closed unfinished; `day` moves it there.
  const openNew = (brand: BrandId, day: LocalDate | null, files: readonly File[] = []) => {
    const key = postKey(brand, null);
    const open = forms.get(key);
    if (!open) forms.set(key, fresh(newDraft(deps.current.storeNow()?.accounts ?? [], brand, day, localNow()), null, []));
    else if (day !== null && open.step.kind !== "saving") forms.change(key, (f) => ({ ...f, draft: { ...f.draft, date: day } }));
    if (files.length > 0) addFiles(key, files);
    if (keyOfPanel(deps.current.panel) !== key) deps.current.showPanel({ kind: "post", brand, dir: null });
  };

  const stampOf = (p: ReviewedPackage) => p.files.find((f) => f.path === "manifest.json");
  const load = (p: ReviewedPackage) => {
    const manifest = stampOf(p);
    if (!manifest) return;
    const day = dayOf(p);
    const before = draftOf(p.content, day);
    const pkg = decidable(p);
    const edit: PostEdit = { dir: p.dir, content: p.content, day, before, manifest: p.manifest, files: p.files, stamp: { size: manifest.size, modifiedMs: manifest.modifiedMs }, approved: pkg !== null && standingDecision(pkg)?.state === "approved", drawn: p.pages !== null };
    // Every name in the folder is taken, a file the manifest does not list included.
    forms.set(postKey(p.brand, p.dir), fresh(before.draft, edit, [...p.content.files.map((f) => f.id), ...p.files.map((f) => f.path.replace(/\.[^.]*$/, ""))]));
  };
  const openEdit = (brand: BrandId, dir: string) => {
    const key = postKey(brand, dir);
    const p = find(brand, dir);
    const left = forms.get(key);
    if (!left) {
      if (!p) return;
      load(p);
    } else if (p && left.edit && left.step.kind !== "saving" && stampOf(p)?.modifiedMs !== left.edit.stamp.modifiedMs) {
      // The post's pages may have been corrected since the form was left: what was written in it is kept.
      const { draft, edit } = left;
      const kept = draft === edit.before.draft ? null : onNewFiles(draft, edit.manifest, p.manifest, p.content.files);
      if (kept) {
        load(p);
        forms.change(key, (f) => ({ ...f, draft: { ...kept, date: draft.date === edit.day ? f.draft.date : draft.date } }));
      } else if (draft === edit.before.draft) load(p);
    }
    deps.current.showPanel({ kind: "post", brand, dir });
  };
  // The post as it is on disk now, after another program changed it under the form.
  const reopen = async (brand: BrandId, dir: string) => {
    await deps.current.reload();
    const p = find(brand, dir);
    if (p) return load(p);
    forms.drop(postKey(brand, dir));
    deps.current.closePanel();
  };

  const change = (key: string, to: (draft: PostDraft) => PostDraft) => forms.change(key, (f) => ({ ...f, draft: to(f.draft), unmade: null, step: IDLE }));

  const addFiles = (key: string, files: readonly File[]) => {
    const f = forms.get(key);
    if (!f || f.step.kind === "saving" || (f.edit && (!f.edit.before.filesShared || f.edit.drawn))) return;
    forms.change(key, (x) => ({ ...x, reading: x.reading + files.length, refused: [], full: false, unmade: null, step: IDLE }));
    measuring.current = measuring.current.then(async () => {
      const at = forms.get(key);
      if (!at) return;
      const room = POST_FILES_MAX - at.draft.files.length;
      const { added, refused } = await measureFiles(files.slice(0, room), at.taken);
      forms.change(key, (x) => ({
        ...x,
        draft: { ...x.draft, files: [...x.draft.files, ...added.map((a) => a.item)] },
        added: new Map([...x.added, ...added.map((a) => [a.item.id, a.added] as const)]),
        taken: new Set([...x.taken, ...added.map((a) => a.item.id)]),
        reading: x.reading - files.length,
        refused,
        full: files.length > room,
      }));
    });
  };

  // Another new post was started while Undo was on offer: it would be lost.
  const startedAnew = (key: string) => {
    const now = forms.get(key);
    return now !== null && now.edit === null && !blank(now.draft);
  };

  const cancel = (key: string) => {
    const f = forms.get(key);
    const { say, closePanel, showPanel, panel } = deps.current;
    const changed = f !== null && (f.edit ? f.draft !== f.edit.before.draft : !blank(f.draft));
    forms.drop(key);
    closePanel();
    if (changed)
      say(text.post.dropped, {
        label: text.toast.undo,
        onClick: () => {
          if (startedAnew(key)) return deps.current.say(text.post.notUndone("started"));
          forms.set(key, f);
          showPanel(panel);
        },
      });
  };

  // The day and the approval go into the decision file. A day covers no content; an approval only the post read back as it
  // was written and shown. A failure leaves the post on Approval, waiting.
  const settle = async (brand: BrandId, dir: string, written: Written, day: LocalDate | null, approve: boolean): Promise<WriteFailure | null> => {
    const { port, writeFile, settled } = deps.current;
    const write = async (read: (now: ReviewedPackage | undefined) => DecidablePackage | null, run: (folder: string, pkg: DecidablePackage) => Promise<WriteOutcome>) => {
      await settled();
      const pkg = read(find(brand, dir));
      if (!pkg) return "package-changed";
      const r = await writeFile(pkg, (folder) => run(folder, pkg));
      return r.ok ? null : r.code;
    };
    const moved = day === null ? null : await write((now) => (now ? decidable(now) : null), (folder, pkg) => writeDay({ write: port.decisions.write }, folder, pkg, day));
    if (moved !== null || !approve) return moved;
    return write((now) => asWritten(now, written), async (folder, pkg) => {
      const saved = await deps.current.withCorrections(pkg, folder);
      if ("ok" in saved) return saved;
      return writeDecision({ hash: port.packages.hash, write: port.decisions.write }, folder, saved, { kind: "decide", state: "approved", notes: [] }, momentNow(), () => undefined);
    });
  };

  // The ids a new post may take, best first.
  const idsFor = (brand: BrandId, draft: PostDraft, title: string) => {
    const ids = takenIds(brand, deps.current.packagesNow().filter((p) => p.brand === brand).map((p) => p.content.id), deps.current.storeNow()?.records ?? []);
    return () => {
      const id = postIdOf(draft, title, ids);
      ids.add(id);
      return id;
    };
  };

  // `approve`: the post goes on the calendar; otherwise it waits on Approval.
  const save = async (brand: BrandId, dir: string | null, approve: boolean) => {
    const key = postKey(brand, dir);
    const form = forms.get(key);
    const { port, storeNow, reload } = deps.current;
    const folder = storeNow()?.brands.find((b) => b.id === brand)?.folder;
    if (!form || form.step.kind === "saving" || form.reading > 0 || folder === undefined) return;
    const { draft, edit } = form;
    if (draftProblems(draft).length > 0) return forms.change(key, (f) => ({ ...f, tried: f.tried + 1 }));
    const step = (s: SaveStep) => forms.change(key, (f) => ({ ...f, step: s }));
    const shown = () => keyOfPanel(deps.current.panel) === key;
    step({ kind: "saving", part: 0 });
    // The form shows a file saved anew in another program as it is now.
    const seen = edit ? (find(brand, edit.dir)?.files ?? edit.files) : [];
    const files = draft.files.flatMap((f) => {
      const a = form.added.get(f.id);
      return a ? [{ path: f.path, file: a.file }] : [];
    });
    const title = edit ? editedTitle(edit.content, edit.before, draft, text.post.untitled) : titleOf(draft, files[0]?.file.name ?? null, text.post.untitled);
    const manifest = (id: string) => JSON.stringify(edit ? editedManifest(JSON.parse(edit.manifest), edit.before, draft, title) : manifestOf(draft, { id, brand, title }), null, 2);
    const written = await writePost(port.posts, { folder, files, to: edit ? { dir: edit.dir, previous: edit.stamp } : { brand, ids: idsFor(brand, draft, title) }, manifest }, (part) => step({ kind: "saving", part }));
    if (!written.ok) {
      step({ kind: "failed", code: written.error.code });
      if (!shown()) deps.current.say(text.post.failed(written.error.code));
      return;
    }
    // What was written on a page this edit took out goes with it.
    if (edit?.drawn) {
      const { draftsOf, setDrafts } = deps.current;
      setDrafts(brand, edit.dir, new Map([...draftsOf(brand, edit.dir)].filter(([path]) => draft.files.some((f) => f.path === path))));
    }
    await reload();
    const { dir: at, manifest: sent, files: wrote } = written.value;
    const failure = await settle(brand, at, { manifest: sent, files: [...seen, ...wrote] }, edit && draft.date !== edit.day ? draft.date : null, approve);
    form.added.forEach((a) => URL.revokeObjectURL(a.url));
    if (shown()) deps.current.closePanel();
    forms.drop(key);
    const { say, goApproval } = deps.current;
    const toApproval = { label: text.page.goApproval(), onClick: () => goApproval(brand) };
    if (failure !== null) say(text.post.notApproved(failure), toApproval);
    else if (approve) say(edit?.approved ? text.post.saved : text.post.added(draft.date));
    else say(text.post.waiting, toApproval);
  };

  // The new post with a page in the brand's look for each of its photos. It waits on Approval and opens there, for the
  // pages' texts.
  const toPages = async (brand: BrandId) => {
    const key = postKey(brand, null);
    const form = forms.get(key);
    const { port, storeNow, reload } = deps.current;
    const of = storeNow()?.brands.find((b) => b.id === brand);
    if (!form || form.step.kind === "saving" || form.reading > 0 || !of) return;
    const { folder } = of;
    if (draftProblems(form.draft).length > 0) return forms.change(key, (f) => ({ ...f, tried: f.tried + 1 }));
    const step = (s: SaveStep) => forms.change(key, (f) => ({ ...f, step: s }));
    const shown = () => keyOfPanel(deps.current.panel) === key;
    forms.change(key, (f) => ({ ...f, unmade: null, step: { kind: "saving", part: 0 } }));
    const look = lookOf(of.pageLook ?? DEFAULT_LOOK);
    const ids = form.draft.files.map((f) => f.id);
    const photos = ids.flatMap((id) => form.added.get(id)?.file ?? []);
    // The time keeps a logo saved anew under the same name from showing its earlier picture.
    const made = await makePages(look, look.logo === undefined ? null : port.files.url(folder, look.logo, { size: 0, modifiedMs: Date.now() }), photos);
    if (!made.ok) {
      forms.change(key, (f) => ({ ...f, unmade: made.why, step: IDLE }));
      if (!shown()) deps.current.say(text.post.unmade(made.why));
      return;
    }
    const draft = { ...form.draft, files: made.images };
    const title = titleOf(draft, photos[0]?.name ?? null, text.post.untitled);
    const manifest = (id: string) => JSON.stringify(manifestOf(draft, { id, brand, title }), null, 2);
    const written = await writePost(port.posts, { folder, files: made.files, to: { brand, ids: idsFor(brand, draft, title) }, manifest, pages: serializePages(made.set) }, (part) => step({ kind: "saving", part }));
    if (!written.ok) {
      step({ kind: "failed", code: written.error.code });
      if (!shown()) deps.current.say(text.post.failed(written.error.code));
      return;
    }
    const { dir } = written.value;
    deps.current.setDrafts(brand, dir, startingDrafts(made.set, ids.map((id) => form.words.get(id))));
    await reload();
    const post = find(brand, dir);
    const open = shown();
    forms.drop(key);
    const { say, showPages, closePanel, goApproval } = deps.current;
    if (!open || !post) {
      if (open) closePanel();
      return say(text.post.waiting, { label: text.page.goApproval(), onClick: () => goApproval(brand) });
    }
    showPages(post);
    say(text.post.pagesMade(made.images.length), { label: text.toast.undo, onClick: () => void backToForm(brand, dir, key, form, made.set.pages.map((p) => p.file)) });
  };
  // Takes the pages back: the photos are in the form again with the words of their pages, and the post is gone. A post
  // decided meanwhile stays. `pages`: its files, in the order of the form's photos.
  const backToForm = async (brand: BrandId, dir: string, key: string, form: PostForm, pages: readonly string[]) => {
    await deps.current.settled();
    const { port, storeNow, say, reload, showPanel, draftsOf, forget } = deps.current;
    const folder = storeNow()?.brands.find((b) => b.id === brand)?.folder;
    const post = find(brand, dir);
    if (folder === undefined || !post) return;
    if (!undecided(post)) return say(text.post.notUndone("decided"));
    if (startedAnew(key)) return say(text.post.notUndone("started"));
    const r = await port.posts.remove(folder, dir);
    if (!r.ok) return say(text.post.removeFailed(r.error.code));
    const drafts = draftsOf(brand, dir);
    const words = new Map(form.words);
    form.draft.files.forEach((f, i) => {
      const d = drafts.get(pages[i] ?? "");
      if (d) words.set(f.id, { text: d.text, credit: d.credit });
    });
    forget(brand, dir);
    forms.set(key, { ...form, words, unmade: null, step: IDLE });
    showPanel({ kind: "post", brand, dir: null });
    await reload();
  };

  const [removing, setRemoving] = useState<{ readonly brand: BrandId; readonly dir: string; readonly title: string } | null>(null);
  const askRemove = (p: ReviewedPackage) => setRemoving({ brand: p.brand, dir: p.dir, title: p.content.title });
  const confirmRemove = async () => {
    if (!removing) return;
    setRemoving(null);
    const { port, storeNow, say, closePanel, reload, forget } = deps.current;
    const folder = storeNow()?.brands.find((b) => b.id === removing.brand)?.folder;
    if (folder === undefined) return;
    const r = await port.posts.remove(folder, removing.dir);
    if (!r.ok) return say(text.post.removeFailed(r.error.code));
    forms.drop(postKey(removing.brand, removing.dir));
    forget(removing.brand, removing.dir);
    closePanel();
    say(text.post.removed);
    await reload();
  };

  // What a card or a panel offers for a post Postbell wrote.
  const toolsFor = (p: ReviewedPackage | undefined | null) => (p && writtenHere(p.dir, p.files) ? { edit: () => openEdit(p.brand, p.dir), remove: () => askRemove(p) } : null);

  return { forms, openNew, reopen, change, addFiles, cancel, save, toPages, toolsFor, removing, confirmRemove, cancelRemove: () => setRemoving(null) };
}
