import { test } from "node:test";
import assert from "node:assert/strict";
import { addAccount } from "../core/accounts.ts";
import { addBrand } from "../core/brands.ts";
import type { Port } from "../core/port.ts";
import type { BrandId } from "../core/shares.ts";
import { emptyStore, parseStoreText, serializeStore, STORE_VERSION, type StoreFile } from "../core/store.ts";
import { storeSync, unsavedOnDisk } from "./store-sync.ts";

// The file as the shell keeps it: a save naming an older text is refused, as `store::save` does. `text` null: no file.
function file(start: StoreFile | null, first: string | null = start && serializeStore(start)) {
  let text = first;
  let rev = 1;
  const saves: StoreFile[] = [];
  let loads = 0;
  const revOf = () => (text === null ? null : String(rev));
  const port: Pick<Port["store"], "load" | "save" | "stamp"> = {
    load: async () => (loads++, { ok: true, value: { path: "store.json", text, rev: revOf() } }),
    stamp: async () => ({ ok: true, value: revOf() }),
    save: async (s, previous) => {
      if (previous !== revOf()) return { ok: false, error: { code: "store-changed", detail: "" } };
      saves.push(s);
      text = serializeStore(s);
      return { ok: true, value: String(++rev) };
    },
  };
  // An AI app's write through `postbell --mcp`, or any other text.
  const outside = (change: (s: StoreFile) => StoreFile) => {
    const s = parseStoreText(text);
    assert.ok(s.kind === "ready");
    text = serializeStore(change(s.store));
    rev++;
  };
  const replace = (t: string) => {
    text = t;
    rev++;
  };
  const read = () => {
    const s = parseStoreText(text);
    assert.ok(s.kind === "ready");
    return s.store;
  };
  return { port, outside, replace, read, saves, loads: () => loads, text: () => text, rev: revOf };
}

const brand = (s: StoreFile, name: string) => {
  const r = addBrand(s, { name, sticker: "camera", folder: `C:/Brands/${name.toLowerCase()}` });
  assert.ok(r.ok);
  return r.store;
};

function window(start: StoreFile, f: ReturnType<typeof file>) {
  let local: StoreFile | null = start;
  const shown: StoreFile[] = [];
  const sync = storeSync(f.port, { text: f.text(), rev: f.rev(), store: start }, () => local, (s) => (shown.push(s), (local = s)));
  return { sync, shown, get: () => local as StoreFile, change: (c: (s: StoreFile) => StoreFile) => (local = c(local as StoreFile)) };
}

test("a save over an AI app's new brand keeps both, and the window shows the AI app's", async () => {
  const start = brand(emptyStore(), "Initech");
  const f = file(start);
  const w = window(start, f);
  f.outside((s) => {
    const r = addAccount(brand(s, "Globex"), "globex" as BrandId, { network: "x", handle: "@globex", language: "en" });
    assert.ok(r.ok);
    return r.store;
  });
  w.change((s) => ({ ...s, sidebar: { ...s.sidebar, collapsed: true } }));
  const r = await w.sync.save();
  assert.ok(r?.ok);
  assert.deepEqual(f.read().brands.map((b) => b.id), ["initech", "globex"]);
  assert.deepEqual(f.read().accounts.map((a) => a.id), ["globex-x"]);
  assert.equal(f.read().sidebar.collapsed, true, "the window's own change is saved too");
  assert.deepEqual(w.get().brands.map((b) => b.id), ["initech", "globex"]);
  assert.equal(w.shown.length, 1);
});

test("a check takes in an AI app's brand with no save; nothing new reads and writes nothing", async () => {
  const start = brand(emptyStore(), "Initech");
  const f = file(start);
  const w = window(start, f);
  assert.equal(await w.sync.check(), null);
  assert.equal(await w.sync.check(), null);
  assert.equal(f.loads(), 1, "an unchanged stamp reads nothing");
  assert.equal(w.shown.length, 0);
  f.outside((s) => brand(s, "Globex"));
  assert.equal(await w.sync.check(), null);
  assert.deepEqual(w.get().brands.map((b) => b.id), ["initech", "globex"]);
  assert.equal(f.saves.length, 0, "the file already holds it");
  assert.equal(await w.sync.save(), null, "nothing of the window's own to save");
  // The window's next change saves at the file's new text, with no refusal.
  w.change((s) => brand(s, "Hooli"));
  assert.ok((await w.sync.save())?.ok);
  assert.deepEqual(f.read().brands.map((b) => b.id), ["initech", "globex", "hooli"]);
});

test("saves run one at a time, so the second names the text the first wrote", async () => {
  const start = emptyStore();
  const f = file(start);
  const w = window(start, f);
  w.change((s) => brand(s, "Initech"));
  const first = w.sync.save();
  w.change((s) => brand(s, "Globex"));
  const second = w.sync.save();
  assert.ok((await first)?.ok);
  assert.equal(await second, null, "the first save already wrote the latest store");
  assert.deepEqual(f.read().brands.map((b) => b.id), ["initech", "globex"]);
});

test("a first launch or an older file is saved at once, so an AI app finds a store to add to", async () => {
  const f = file(null);
  const w = window(emptyStore(), f);
  assert.ok(unsavedOnDisk(null));
  assert.ok((await w.sync.save())?.ok);
  assert.equal(f.saves.length, 1);
  const old = JSON.stringify({ ...JSON.parse(serializeStore(emptyStore())), version: STORE_VERSION - 1 });
  assert.ok(unsavedOnDisk(old));
  assert.ok(!unsavedOnDisk(serializeStore(emptyStore())));
  assert.ok(!unsavedOnDisk("{broken"));
  const g = file(emptyStore(), old);
  const v = window(emptyStore(), g);
  assert.ok((await v.sync.save())?.ok, "the store brought up to date is written over the older file");
  assert.equal(JSON.parse(g.text() ?? "").version, STORE_VERSION);
});

test("a file a newer Postbell wrote meanwhile gives its own error, and a check returns the save it brought on", async () => {
  const start = brand(emptyStore(), "Initech");
  const f = file(start);
  const w = window(start, f);
  f.replace(JSON.stringify({ version: STORE_VERSION + 1 }));
  w.change((s) => brand(s, "Globex"));
  assert.deepEqual(await w.sync.save(), { ok: false, error: { code: "store-newer-version", detail: `store on disk is version ${STORE_VERSION + 1}` } });

  const g = file(start);
  const v = window(start, g);
  v.change((s) => brand(s, "Hooli"));
  g.outside((s) => brand(s, "Globex"));
  const r = await v.sync.check();
  assert.ok(r?.ok, "the window's own change is saved with the AI app's brand");
  assert.deepEqual(g.read().brands.map((b) => b.id), ["initech", "hooli", "globex"]);
});
