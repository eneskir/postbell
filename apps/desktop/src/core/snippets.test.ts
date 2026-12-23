import assert from "node:assert/strict";
import { test } from "node:test";
import type { BrandId } from "./shares.ts";
import { removeSnippet, restoreSnippet, saveSnippet, snippetProblems } from "./snippets.ts";
import { emptyStore, SNIPPETS_MAX, type StoreFile } from "./store.ts";

const id = "initech" as BrandId;
const base: StoreFile = { ...emptyStore(), brands: [{ id, name: "Initech", sticker: "camera", folder: "D:/content/initech" }] };
const own = (s: StoreFile) => s.brands[0]?.snippets;
const draft = (name: string, text = "#paper", always = false) => ({ name, text, always });

test("snippets are added, edited in place, removed and put back", () => {
  const two = saveSnippet(saveSnippet(base, id, draft(" Signature ", " Made by hand ", true)), id, draft("Tags"));
  assert.deepEqual(own(two), [
    { id: "signature", name: "Signature", text: "Made by hand", always: true },
    { id: "tags", name: "Tags", text: "#paper", always: false },
  ]);
  const edited = saveSnippet(two, id, draft("Sign-off", "Bye"), "signature");
  assert.deepEqual(own(edited)?.[0], { id: "signature", name: "Sign-off", text: "Bye", always: false });
  const removed = removeSnippet(two, id, "signature");
  assert.deepEqual(own(removed)?.map((x) => x.id), ["tags"]);
  assert.deepEqual(restoreSnippet(removed, id, own(two)![0]!, 0), two);
  assert.equal("snippets" in removeSnippet(removed, id, "tags").brands[0]!, false, "the last one leaves no empty list");
});

test("a removed snippet comes back beside a new one that took its name", () => {
  const s = saveSnippet(base, id, draft("Tags", "#old"));
  const taken = saveSnippet(removeSnippet(s, id, "tags"), id, draft("Tags", "#new"));
  assert.deepEqual(own(restoreSnippet(taken, id, own(s)![0]!, 0))?.map((x) => [x.id, x.name, x.text]), [["tags-2", "Tags 2", "#old"], ["tags", "Tags", "#new"]]);
});

test("an empty or repeated name and an empty text are refused", () => {
  const s = saveSnippet(base, id, draft("Tags"));
  const b = s.brands[0]!;
  assert.deepEqual(snippetProblems(b, draft(" ", " ")), ["name-empty", "text-empty"]);
  assert.deepEqual(snippetProblems(b, draft("TAGS")), ["name-taken"]);
  assert.deepEqual(snippetProblems(b, draft("Tags"), "tags"), []);
  assert.equal(saveSnippet(s, id, draft("tags")), s);
});

test("a brand holds no more than the limit", () => {
  let s = base;
  for (let i = 0; i < SNIPPETS_MAX; i++) s = saveSnippet(s, id, draft(`Tags ${i}`));
  assert.equal(own(s)?.length, SNIPPETS_MAX);
  assert.equal(saveSnippet(s, id, draft("One more")), s);
});
