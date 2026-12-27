import { test } from "node:test";
import assert from "node:assert/strict";
import { addAccount } from "./accounts.ts";
import { addBrand, brandIdFor, brandProblems, removeBrand, saveLook, updateBrand, withOutsideChanges, type BrandDraft } from "./brands.ts";
import { lookOf } from "./page-look.ts";
import type { AccountId, BrandId, ShareId } from "./shares.ts";
import { ungrouped } from "./sidebar.ts";
import { emptyStore, parseStoreText, serializeStore, type StoreFile } from "./store.ts";

const b = (id: string) => id as BrandId;
const base: StoreFile = {
  ...emptyStore(),
  brands: [
    { id: b("initech"), name: "Initech", sticker: "camera", folder: "D:/content/initech" },
    { id: b("igdir"), name: "Iğdır Haber", sticker: "night", folder: "D:/content/igdir" },
  ],
  groups: [{ id: "musteri-a", name: "Müşteri A", open: true, brands: [b("igdir")] }],
};
const draft = (over: Partial<BrandDraft>): BrandDraft => ({ name: "Street History", sticker: "crown", folder: "D:\\Content\\street-history", ...over });
const codes = (s: StoreFile, d: BrandDraft) => brandProblems(s, d).map((p) => `${p.field}:${p.code}`);

test("problems: empty name and no folder; spaces only count as empty", () => {
  assert.deepEqual(codes(base, draft({ name: "", folder: null })), ["name:empty", "folder:missing"]);
  assert.deepEqual(codes(base, draft({ name: "   ", folder: "  " })), ["name:empty", "folder:missing"]);
  assert.deepEqual(codes(base, draft({})), []);
});

test("problems: same name ignoring case, spaces and dotted or dotless i", () => {
  assert.deepEqual(codes(base, draft({ name: " INITECH " })), ["name:taken"]);
  assert.deepEqual(codes(base, draft({ name: "ığdır  haber" })), ["name:taken"]);
  assert.deepEqual(codes(base, draft({ name: "İğdır Haber" })), ["name:taken"]);
  assert.deepEqual(codes(base, draft({ name: "Iğdır Gazete" })), []);
});

test("problems: a folder read by another brand names it; separators, case and a trailing separator do not matter", () => {
  assert.deepEqual(brandProblems(base, draft({ folder: "d:\\Content\\Initech\\" })), [{ field: "folder", code: "taken", by: "Initech" }]);
  assert.deepEqual(codes(base, draft({ folder: "D:/content/initech-backup" })), []);
});

test("id comes from the folder name (the packages' brand key), else the name; a taken id gets a number", () => {
  assert.equal(brandIdFor(base, "D:\\Content\\street-history", "Street History"), "street-history");
  assert.equal(brandIdFor(base, "D:/İçerik/Gece Dosyası/", "Other Name"), "gece-dosyasi");
  assert.equal(brandIdFor(base, "D:\\___", "Şiir Defteri"), "siir-defteri");
  assert.equal(brandIdFor(base, "E:\\backup\\initech", "Initech Second"), "initech-2");
});

test("add: goes last among ungrouped brands; name cleaned, sticker and folder stored, store stays readable", () => {
  const r = addBrand(base, draft({ name: "  Street   History " }));
  assert.ok(r.ok);
  assert.equal(r.id, "street-history");
  assert.deepEqual(r.store.brands.at(-1), { id: "street-history", name: "Street History", sticker: "crown", folder: "D:\\Content\\street-history" });
  assert.deepEqual(ungrouped(r.store).map((x) => x.id), ["initech", "street-history"]);
  assert.deepEqual(r.store.groups, base.groups);
  const back = parseStoreText(serializeStore(r.store));
  assert.deepEqual(back, { kind: "ready", store: r.store });
});

test("add: from a group's + button goes last in that group; a deleted group falls back to ungrouped", () => {
  const r = addBrand(base, draft({}), "musteri-a");
  assert.ok(r.ok);
  assert.deepEqual(r.store.groups[0]?.brands, ["igdir", "street-history"]);
  assert.deepEqual(ungrouped(r.store).map((x) => x.id), ["initech"]);
  const gone = addBrand(base, draft({}), "deleted-group");
  assert.ok(gone.ok);
  assert.deepEqual(ungrouped(gone.store).map((x) => x.id), ["initech", "street-history"]);
});

test("add: problems leave the store unchanged and are returned", () => {
  const r = addBrand(base, draft({ name: "initech", folder: null }));
  assert.deepEqual(r, { ok: false, problems: [{ field: "name", code: "taken" }, { field: "folder", code: "missing" }] });
});

test("settings: the brand's own name and folder do not clash; another brand's do", () => {
  assert.deepEqual(brandProblems(base, draft({ name: "initech", folder: "D:/content/initech" }), b("initech")), []);
  assert.deepEqual(codes(base, draft({ name: "initech", folder: "D:/content/initech" })), ["name:taken", "folder:taken"]);
  const r = updateBrand(base, b("initech"), { name: "  İğdır  haber " });
  assert.deepEqual(r.ok ? [] : r.problems, [{ field: "name", code: "taken" }]);
});

test("settings: name cleaned, sticker and folder change, id stays; no change returns the same store", () => {
  const r = updateBrand(base, b("initech"), { name: "  Initech   Studio ", sticker: "rocket", folder: " E:/archive/initech " });
  assert.ok(r.ok);
  assert.deepEqual(r.store.brands[0], { id: "initech", name: "Initech Studio", sticker: "rocket", folder: "E:/archive/initech" });
  assert.equal(r.store.brands[1], base.brands[1]);
  const same = updateBrand(base, b("initech"), { name: "Initech", sticker: "camera" });
  assert.ok(same.ok && same.store === base);
  const empty = updateBrand(base, b("initech"), { name: "  " });
  assert.deepEqual(empty.ok ? [] : empty.problems, [{ field: "name", code: "empty" }]);
});

test("settings: only changed fields are checked (an old clash in a hand-edited store does not block a sticker change)", () => {
  const twin: StoreFile = { ...base, brands: [...base.brands, { id: b("twin"), name: "Initech", sticker: "tv", folder: "D:/content/initech" }] };
  const r = updateBrand(twin, b("twin"), { sticker: "fire" });
  assert.ok(r.ok);
  assert.equal(r.store.brands[2]?.sticker, "fire");
});

test("remove: the brand, its group slot, accounts, share records and open state go; the rest stays", () => {
  const s: StoreFile = {
    ...base,
    accounts: [
      { id: "p-x" as AccountId, brand: b("initech"), network: "x", handle: "@initech", language: "en", times: {} },
      { id: "i-x" as AccountId, brand: b("igdir"), network: "x", handle: "@igdir", language: "tr", times: {} },
    ],
    records: [
      { share: "initech/hidden-dog/x" as ShareId, status: "done", at: 0 as never },
      { share: "initech-2/a/x" as ShareId, status: "done", at: 0 as never },
      { share: "igdir/a/x" as ShareId, status: "skipped", at: 0 as never },
    ],
    sidebar: { ...base.sidebar, openBrands: [b("initech"), b("igdir")] },
    lastPage: { kind: "brand", brand: b("initech"), page: "calendar" },
  };
  const before = structuredClone(s);
  const igdirGone = removeBrand(s, b("igdir"));
  assert.deepEqual(igdirGone.groups, [{ id: "musteri-a", name: "Müşteri A", open: true, brands: [] }]);
  assert.deepEqual(igdirGone.lastPage, s.lastPage, "another brand's page stays the last page");
  const r = removeBrand(s, b("initech"));
  assert.deepEqual(r.brands.map((x) => x.id), ["igdir"]);
  assert.deepEqual(r.accounts.map((x) => x.id), ["i-x"]);
  assert.deepEqual(r.records.map((x) => x.share), ["initech-2/a/x", "igdir/a/x"]);
  assert.deepEqual(r.sidebar.openBrands, ["igdir"]);
  assert.deepEqual(r.lastPage, { kind: "home" }, "the removed brand's page is no longer the last page");
  assert.equal(removeBrand(s, b("missing")), s);
  assert.deepEqual(s, before);
  assert.equal(parseStoreText(serializeStore(r)).kind, "ready");
});

test("an AI app's added brands and accounts join the window's store; the window's own changes and removals stay", () => {
  const added = (s: StoreFile, name: string, folder: string) => {
    const r = addBrand(s, { name, sticker: "camera", folder });
    assert.ok(r.ok);
    return r.store;
  };
  const account = (s: StoreFile, brand: string, handle: string, language: "en" | "tr" = "en") => {
    const r = addAccount(s, brand as BrandId, { network: "x", handle, language });
    assert.ok(r.ok, JSON.stringify(r));
    return r.store;
  };
  const base = account(added(added(emptyStore(), "Initech", "C:/Brands/initech"), "Old", "C:/Brands/old"), "initech", "@initech");
  // The window removed Old and added Hooli; meanwhile the AI app added Globex with an account, and one to Initech.
  const local = added(removeBrand(base, "old" as BrandId), "Hooli", "C:/Brands/hooli");
  const disk = account(account(account(added(base, "Globex", "C:/Brands/globex"), "globex", "@globex"), "initech", "@initech_tr", "tr"), "old", "@old");
  const merged = withOutsideChanges(base, local, disk);
  assert.deepEqual(merged.brands.map((b) => b.id), ["initech", "hooli", "globex"]);
  assert.deepEqual(merged.accounts.map((a) => a.id), ["initech-x", "globex-x", "initech-x-2"], "an account of the removed brand stays out");
  assert.ok(parseStoreText(serializeStore(merged)).kind === "ready");
  assert.equal(withOutsideChanges(base, local, base), local, "nothing new: the same store");

  // Both sides added the same folder or name, or an account in the same language: the window's stays.
  const mine = account(added(base, "Globex", "C:/Brands/globex-mine"), "initech", "@initech_en2", "tr");
  const clash = withOutsideChanges(base, mine, disk);
  assert.deepEqual(clash.brands.map((b) => b.name), ["Initech", "Old", "Globex"]);
  assert.equal(clash.brands.find((b) => b.name === "Globex")?.folder, "C:/Brands/globex-mine");
  assert.deepEqual(clash.accounts.map((a) => a.handle), ["@initech", "@initech_en2", "@old"]);

  // Both sides made a brand with the same id: the AI app's account never joins the window's brand.
  const sameId = added(base, "Globex", "C:/Brands/globex");
  const kept = withOutsideChanges(base, { ...sameId, brands: sameId.brands.map((b) => (b.id === "globex" ? { ...b, name: "Globex Two" } : b)) }, disk);
  assert.equal(kept.brands.find((b) => b.id === "globex")?.name, "Globex Two");
  assert.ok(!kept.accounts.some((a) => a.brand === "globex"), "the AI app's account stays out of the window's brand");
});

test("an AI app's mark on a brand stays through the window's changes until the designer sets its folder", () => {
  const ai: StoreFile = { ...base, brands: [{ ...base.brands[0]!, madeBy: "ai" }, base.brands[1]!] };
  const renamed = updateBrand(ai, b("initech"), { name: "Initech Studio", sticker: "rocket" });
  assert.ok(renamed.ok);
  assert.equal(renamed.store.brands[0]?.madeBy, "ai");
  const same = updateBrand(ai, b("initech"), { folder: "D:/content/initech" });
  assert.ok(same.ok);
  assert.deepEqual(same.store.brands[0], base.brands[0], "the same folder chosen again is the designer's from then on");
  const again = updateBrand(base, b("initech"), { folder: "D:/content/initech" });
  assert.ok(again.ok && again.store === base);
  const moved = updateBrand(renamed.store, b("initech"), { folder: "E:/archive/initech" });
  assert.ok(moved.ok);
  assert.deepEqual(moved.store.brands[0], { id: "initech", name: "Initech Studio", sticker: "rocket", folder: "E:/archive/initech" });
  // A folder the window would spell differently (JavaScript's trim takes U+FEFF, Rust's does not) keeps the mark too.
  const odd: StoreFile = { ...base, brands: [{ ...base.brands[0]!, folder: "D:/content/initech\uFEFF", madeBy: "ai" }, base.brands[1]!] };
  const restyled = updateBrand(odd, b("initech"), { sticker: "rocket" });
  assert.ok(restyled.ok);
  assert.equal(restyled.store.brands[0]?.folder, "D:/content/initech\uFEFF");
  assert.equal(restyled.store.brands[0]?.madeBy, "ai");
  // Taken in from the file as the AI app wrote it.
  const disk: StoreFile = { ...base, brands: [...base.brands, { id: b("globex"), name: "Globex", sticker: "tv", folder: "D:/content/globex", madeBy: "ai" }] };
  assert.equal(withOutsideChanges(base, base, disk).brands.at(-1)?.madeBy, "ai");
});

test("a brand's snippets and page look stay through a name, sticker or folder change", () => {
  const snippets = [{ id: "tags", name: "Tags", text: "#paper", always: false }];
  const pageLook = { start: "book", font: "Georgia" } as const;
  const s: StoreFile = { ...base, brands: [{ ...base.brands[0]!, snippets, pageLook }, base.brands[1]!] };
  const changed = updateBrand(s, base.brands[0]!.id, { name: "Hooli", sticker: "tv", folder: "D:/content/hooli" });
  assert.ok(changed.ok);
  assert.deepEqual(changed.store.brands[0]?.snippets, snippets);
  assert.deepEqual(changed.store.brands[0]?.pageLook, pageLook);
});

test("a brand keeps only what differs from its starting look, and nothing for the default one", () => {
  const id = base.brands[0]!.id;
  const own = (s: StoreFile) => s.brands[0]!;
  const book = lookOf({ start: "book" });
  const changed = saveLook(base, id, { start: "book", size: "1080x1440", photo: book.photo, font: book.font.name, colors: { ...book.colors, ink: "#101010" }, logo: "postbell-logo.png" });
  assert.deepEqual(own(changed).pageLook, { start: "book", size: "1080x1440", colors: { ink: "#101010" }, logo: "postbell-logo.png" });
  assert.deepEqual(changed.brands[1], base.brands[1]);
  assert.equal("pageLook" in own(saveLook(changed, id, { start: "photo", colors: {} })), false);
});
