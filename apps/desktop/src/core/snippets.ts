import { cleanName, NAME_MAX, sameName, slug, uniqueId } from "./names.ts";
import type { BrandId } from "./shares.ts";
import { SNIPPETS_MAX, type Brand, type Snippet, type StoreFile } from "./store.ts";

export type SnippetDraft = { readonly name: string; readonly text: string; readonly always: boolean };
export type SnippetProblem = "name-empty" | "name-taken" | "text-empty";

export const canAddSnippet = (b: Brand): boolean => (b.snippets?.length ?? 0) < SNIPPETS_MAX;

// `self`: the snippet being edited, which may keep its own name.
export function snippetProblems(b: Brand, d: SnippetDraft, self?: string): readonly SnippetProblem[] {
  const name = cleanName(d.name);
  return [
    ...(name === null ? (["name-empty"] as const) : b.snippets?.some((x) => x.id !== self && sameName(x.name, name)) ? (["name-taken"] as const) : []),
    ...(d.text.trim() === "" ? (["text-empty"] as const) : []),
  ];
}

const withSnippets = (s: StoreFile, brand: BrandId, change: (b: Brand) => readonly Snippet[]): StoreFile => ({
  ...s,
  brands: s.brands.map((b) => {
    if (b.id !== brand) return b;
    const { snippets: _, ...rest } = b;
    const next = change(b);
    return next.length ? { ...rest, snippets: next } : rest;
  }),
});

// Adds a snippet, or changes `self` in place. The store stays as it is when the draft has a problem or the brand is full.
export function saveSnippet(s: StoreFile, brand: BrandId, d: SnippetDraft, self?: string): StoreFile {
  const b = s.brands.find((x) => x.id === brand);
  const name = cleanName(d.name);
  if (!b || name === null || snippetProblems(b, d, self).length) return s;
  const all = b.snippets ?? [];
  const fields = { name, text: d.text.trim(), always: d.always };
  if (self !== undefined) return withSnippets(s, brand, () => all.map((x) => (x.id === self ? { id: x.id, ...fields } : x)));
  if (!canAddSnippet(b)) return s;
  const id = uniqueId(slug(name, "snippet"), new Set(all.map((x) => x.id)));
  return withSnippets(s, brand, () => [...all, { id, ...fields }]);
}

export const removeSnippet = (s: StoreFile, brand: BrandId, id: string): StoreFile => withSnippets(s, brand, (b) => (b.snippets ?? []).filter((x) => x.id !== id));

// Puts a removed snippet back where it was, for Undo; when a new one took its name meanwhile, under the name's next number.
export const restoreSnippet = (s: StoreFile, brand: BrandId, snippet: Snippet, at: number): StoreFile =>
  withSnippets(s, brand, (b) => {
    const all = b.snippets ?? [];
    if (!canAddSnippet(b)) return all;
    const id = uniqueId(snippet.id, new Set(all.map((x) => x.id)));
    let name = snippet.name;
    for (let n = 2; all.some((x) => sameName(x.name, name)); n++) name = `${[...snippet.name].slice(0, NAME_MAX - 3).join("")} ${n}`;
    return [...all.slice(0, at), { ...snippet, id, name }, ...all.slice(at)];
  });
