import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STORE_VERSION } from "../src/core/store.ts";

// The shell refuses to write any other version, so a store version change needs both constants.
test("the shell writes the store version the interface writes", () => {
  const rust = readFileSync(new URL("../src-tauri/src/store.rs", import.meta.url), "utf8");
  const found = /^pub const SUPPORTED_VERSION: u64 = (\d+);$/m.exec(rust);
  assert.ok(found, "SUPPORTED_VERSION in src-tauri/src/store.rs");
  assert.equal(Number(found[1]), STORE_VERSION);
});
