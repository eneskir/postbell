import type { Content } from "../core/manifest.ts";
import type { EditedDraft, PostDraft } from "../core/draft.ts";
import type { WriteFailure } from "../core/decision-write.ts";
import type { FileStamp, PackageFile } from "../core/packages.ts";
import type { LocalDate } from "../core/time.ts";
import type { Words } from "../core/page-make.ts";
import type { Unmade } from "./page-make.ts";
import type { AddedFile } from "./post-files.ts";

// The post under edit as it was when the form opened: `files` are its folder's, `stamp` its manifest's, `day` the day it
// stood on, and `approved` whether the designer had approved it.
export type PostEdit = {
  readonly dir: string;
  readonly content: Content;
  readonly day: LocalDate;
  readonly before: EditedDraft;
  readonly manifest: string;
  readonly files: readonly PackageFile[];
  readonly stamp: FileStamp;
  readonly approved: boolean;
  // Its images are pages Postbell drew: they can be left out and moved, not added.
  readonly drawn: boolean;
};

export type SaveStep = { readonly kind: "idle" } | { readonly kind: "saving"; readonly part: number } | { readonly kind: "failed"; readonly code: WriteFailure };

export type PostForm = {
  readonly draft: PostDraft;
  readonly edit: PostEdit | null;
  // The files not in the post's folder yet, by id, and every id the post has used.
  readonly added: ReadonlyMap<string, AddedFile>;
  readonly taken: ReadonlySet<string>;
  // Files being measured.
  readonly reading: number;
  // The names of the files that could not be added, and whether some were over the limit.
  readonly refused: readonly string[];
  readonly full: boolean;
  // Why its photos could not become pages.
  readonly unmade: Unmade | null;
  // What was written on its photos' pages before Undo brought them back here, by photo.
  readonly words: ReadonlyMap<string, Words>;
  // How many times save was pressed with something missing: from the first on, the fields say what.
  readonly tried: number;
  readonly step: SaveStep;
};

// The open and the unfinished forms, by brand and post. They live outside the panel, so a form closed halfway opens again
// as it was, and a save goes on after the panel closes. Nothing of them is kept once Postbell quits.
export type PostForms = {
  readonly get: (key: string) => PostForm | null;
  readonly set: (key: string, form: PostForm) => void;
  readonly change: (key: string, change: (f: PostForm) => PostForm) => void;
  readonly drop: (key: string) => void;
  readonly subscribe: (changed: () => void) => () => void;
};

export function postForms(): PostForms {
  const forms = new Map<string, PostForm>();
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((l) => l());
  const set = (key: string, form: PostForm) => {
    forms.set(key, form);
    tell();
  };
  return {
    get: (key) => forms.get(key) ?? null,
    set,
    change: (key, change) => {
      const f = forms.get(key);
      if (f) set(key, change(f));
    },
    drop: (key) => {
      if (forms.delete(key)) tell();
    },
    subscribe: (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
  };
}
