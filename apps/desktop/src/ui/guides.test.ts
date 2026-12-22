import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GUIDE_IDS } from "../core/guides.ts";

test("Help shows the guides an AI app can read, in the same order", () => {
  const rust = readFileSync(new URL("../../src-tauri/src/guides.rs", import.meta.url), "utf8");
  assert.deepEqual([...rust.matchAll(/^ +id: "([^"]+)",$/gm)].map((m) => m[1]), [...GUIDE_IDS]);
});
