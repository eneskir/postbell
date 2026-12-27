import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptProposal, alters, declineProposal, mergeRules, rulesOf, setRules, stepBack, undoRules, type BrandRules } from "./brand-rules.ts";
import type { BrandId } from "./shares.ts";
import { emptyStore, type Brand, type StoreFile } from "./store.ts";

const id = "initech" as BrandId;
const brand: Brand = { id, name: "Initech", sticker: "camera", folder: "D:/content/initech" };
const base: StoreFile = { ...emptyStore(), brands: [brand] };
const rules = (s: StoreFile) => s.brands[0]?.rules;
const ruled = (r: BrandRules): StoreFile => ({ ...base, brands: [{ ...brand, rules: r }] });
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
  const accepted = acceptProposal(s, id, rules(s)!.proposed!);
  assert.deepEqual(rules(accepted), { set: { pictures: "Close-ups of hands", sources: ["own", "web"], writing: "Short" }, changed: { pictures: "Real photos", writing: "", avoid: "Stock photos" } });
  assert.deepEqual(rules(undoRules(accepted, id)), { set: { ...photos, avoid: "Stock photos" } });
  assert.deepEqual(alters({ avoid: "x" }, { avoid: "x", about: "", writing: "y" }), ["writing"], "a field that says the same is no change");
});

test("Undo leaves alone what the designer wrote after the AI app's change", () => {
  const proposed = { change: { pictures: "Drawings", writing: "Short" } };
  const accepted = acceptProposal(ruled({ set: photos, proposed }), id, proposed);
  const edited = setRules(accepted, id, { pictures: "Drawings by hand" });
  assert.deepEqual(rules(undoRules(edited, id)), { set: { pictures: "Drawings by hand", sources: ["own", "web"] } });
  const both = setRules(edited, id, { writing: "Short and warm" });
  assert.equal(rules(both)?.changed, undefined, "nothing of the change is left to undo");
});

test("a refused proposal changes no rule and is remembered", () => {
  const proposed = { change: { pictures: "Drawings" }, why: "Why not" };
  const s = declineProposal(ruled({ set: photos, proposed }), id, proposed);
  assert.deepEqual(rules(s), { set: photos, declined: { pictures: "Drawings" } });
  assert.equal(acceptProposal(s, id, proposed), s, "there is nothing left to accept");
});

test("an answer counts only for the proposal that was on screen", () => {
  const seen = { change: { pictures: "Drawings" }, why: "One" };
  const s = ruled({ set: photos, proposed: { change: { pictures: "Anything from the web" }, why: "One" } });
  assert.equal(acceptProposal(s, id, seen), s);
  assert.equal(declineProposal(s, id, seen), s);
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
  assert.deepEqual(mergeRules(was, mine, agreed).rules, { set: { about: "A bakery", pictures: "Drawings" }, changed: photos }, "each side's rule stays");
  const same: Brand = { ...was, rules: { set: { ...photos, pictures: "Photos by hand" } } };
  assert.deepEqual(mergeRules(was, same, agreed).rules, { set: { pictures: "Photos by hand" }, changed: { sources: photos.sources } }, "both changed one rule: the designer's stays, and Undo cannot take it away");
  assert.deepEqual(mergeRules(brand, brand, disk).rules, disk.rules, "a brand's first rules");
  assert.deepEqual(rulesOf(mergeRules(disk, disk, was)), { set: photos }, "a proposal taken back goes");
});

test("a proposal that comes while the designer answers the one before is not lost, and the answered one does not come back", () => {
  const first = ruled({ set: photos, proposed: { change: { pictures: "Drawings" }, why: "One" } });
  const second: Brand = { ...brand, rules: { set: photos, proposed: { change: { pictures: "Drawings", writing: "Short" }, why: "Two" } } };
  const waits = { change: { writing: "Short" }, why: "Two" };
  assert.deepEqual(mergeRules(first.brands[0], declineProposal(first, id, rules(first)!.proposed!).brands[0]!, second).rules, { set: photos, proposed: waits, declined: { pictures: "Drawings" } });
  assert.deepEqual(mergeRules(first.brands[0], acceptProposal(first, id, rules(first)!.proposed!).brands[0]!, second).rules?.proposed, waits);
});

test("a step back leaves what came after it", () => {
  const before = ruled({ set: photos, proposed: { change: { pictures: "Drawings", avoid: "Photos" }, why: "Asked for it" } });
  const accepted = acceptProposal(before, id, rules(before)!.proposed!);
  const back = (now: StoreFile) => rules(stepBack(now, id, rules(before)!, rules(accepted)!));
  assert.deepEqual(back(accepted), rules(before), "with nothing in between, all is as it was");
  const later = setRules(setRules(accepted, id, { writing: "Short" }), id, { pictures: "Drawings by hand" });
  assert.deepEqual(back(later)?.set, { ...photos, pictures: "Drawings by hand", writing: "Short" });
  const next = { change: { about: "A bakery" }, why: "New" };
  const came: StoreFile = { ...accepted, brands: [{ ...accepted.brands[0]!, rules: { ...rules(accepted)!, proposed: next } }] };
  assert.equal(back(came)?.proposed?.change.about, "A bakery", "a proposal that came meanwhile stays");
});
