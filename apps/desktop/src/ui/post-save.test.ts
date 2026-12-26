import { test } from "node:test";
import assert from "node:assert/strict";
import type { Port } from "../core/port.ts";
import { writePost } from "./post-save.ts";

test("a written post answers with the manifest and the stamps its files got", async () => {
  const calls: string[] = [];
  const port: Port["posts"] = {
    begin: async (_folder, _brand, id) => (calls.push(`begin ${id}`), { ok: true, value: undefined }),
    put: async ({ name, last }) => (calls.push(`put ${name}`), { ok: true, value: last ? { size: 3, modifiedMs: 7 } : null }),
    save: async (_folder, _dir, manifest) => (calls.push(`save ${manifest}`), { ok: true, value: undefined }),
    discard: async () => ({ ok: true, value: undefined }),
    remove: async () => ({ ok: true, value: undefined }),
  };
  const files = [{ path: "a.png", file: new Blob(["abc"]) }];
  const made = await writePost(port, { folder: "D:/brand", files, to: { brand: "initech", ids: () => "first" }, manifest: (id) => `of ${id}` }, () => undefined);
  assert.deepEqual(made, { ok: true, value: { dir: "posts/first", manifest: "of first", files: [{ path: "a.png", size: 3, modifiedMs: 7 }] } });
  assert.deepEqual(calls, ["begin first", "put a.png", "save of first"]);
});
