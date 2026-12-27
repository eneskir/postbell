import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptProposal, alters, declineProposal, mergeRules, rulesOf, saveRules, setRules, undoRules, type BrandRules } from "./brand-rules.ts";
import type { BrandId } from "./shares.ts";
import { emptyStore, type Brand, type StoreFile } from "./store.ts";

const id = "initech" as BrandId;
const brand: Brand = { id, name: "Initech", sticker: "camera", folder: "D:/content/initech" };
const base: StoreFile = { ...emptyStore(), brands: [brand] };
const rules = (s: StoreFile) => s.brands[0]?.rules;
const ruled = (r: BrandRules) => saveRules(base, id, r);
const photos = { pictures: "Real photos", sources: ["own", "web"] } as const;

test("the designer sets and clears rules one field at a time, and a brand without any holds nothing", () => {
  const one = setRules(base, id, { pictures: "Real photos" });
  const two = setRules(one, id, { sources: ["own", "web"] });
  assert.deepEqual(rules(two), { set: photos });
  const cleared = setRules(setRules(two, id, { pictures: "" }), id, { sources: [] });
  assert.equal("rules" in cleared.brands[0]!, false);
});

test("an accepted proposal changes only its fields, and Undo brings back exactly what it replaced", () => {
  const s = ruled({ set: { ...photos, avoid: "Stock photos" }, proposed: { change: { pictures: "Close-ups of hands", writing: "Short", avoid: "" }, why: "Three notes asked for it" } });
  const accepted = acceptProposal(s, id);
  assert.deepEqual(rules(accepted), { set: { pictures: "Close-ups of hands", sources: ["own", "web"], writing: "Short" }, changed: { pictures: "Real photos", writing: "", avoid: "Stock photos" } });
  assert.deepEqual(rules(undoRules(accepted, id)), { set: { ...photos, avoid: "Stock photos" } });
  assert.deepEqual(alters({ avoid: "x" }, { avoid: "x", about: "", writing: "y" }), ["writing"], "a field that says the same is no change");
});

test("Undo leaves alone what the designer wrote after the AI app's change", () => {
  const accepted = acceptProposal(ruled({ set: photos, proposed: { change: { pictures: "Drawings", writing: "Short" } } }), id);
  const edited = setRules(accepted, id, { pictures: "Drawings by hand" });
  assert.deepEqual(rules(undoRules(edited, id)), { set: { pictures: "Drawings by hand", sources: ["own", "web"] } });
  const both = setRules(edited, id, { writing: "Short and warm" });
  assert.equal(rules(both)?.changed, undefined, "nothing of the change is left to undo");
});

test("a refused proposal changes no rule and is remembered", () => {
  const s = declineProposal(ruled({ set: photos, proposed: { change: { pictures: "Drawings" }, why: "Why not" } }), id);
  assert.deepEqual(rules(s), { set: photos, declined: { pictures: "Drawings" } });
  assert.equal(acceptProposal(s, id).brands[0]?.rules?.set.pictures, "Real photos", "there is nothing left to accept");
});

test("what an AI app wrote joins the window's own change; where both changed the same part, the window's stays", () => {
  const was = ruled({ set: photos }).brands[0]!;
  const proposed = { change: { writing: "Short" } };
  const disk: Brand = { ...was, rules: { set: photos, proposed } };
  assert.equal(mergeRules(was, was, was), was);
  assert.deepEqual(mergeRules(was, was, disk).rules, disk.rules);
  const mine: Brand = { ...was, name: "Initech Studio", rules: { set: { ...photos, about: "A bakery" } } };
  assert.deepEqual(mergeRules(was, mine, disk), { ...mine, rules: { set: { ...photos, about: "A bakery" }, proposed } });
  const agreed: Brand = { ...was, rules: { set: { pictures: "Drawings" }, changed: photos } };
  assert.deepEqual(mergeRules(was, mine, agreed).rules, mine.rules, "the pair of rules and Undo is not mixed");
  assert.deepEqual(mergeRules(brand, brand, disk).rules, disk.rules, "a brand's first rules");
  assert.deepEqual(rulesOf(mergeRules(disk, disk, was)), { set: photos }, "a proposal taken back goes");
});
