import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAppInfo } from "./app-info.ts";

// Matches the Rust test `app_info_serializes_to_contract`.
const contract = { name: "Postbell", version: "0.1.0", packaged: false };

test("the shell's value parses as AppInfo", () => {
  assert.deepEqual(parseAppInfo(contract), { ok: true, value: contract });
});

test("a prerelease suffix is accepted", () => {
  assert.equal(parseAppInfo({ name: "Postbell", version: "0.2.0-beta.1", packaged: true }).ok, true);
});

test("a missing or wrong field returns the error code", () => {
  for (const raw of [null, "Postbell 0.1.0", {}, { name: "Postbell" }, { name: "", version: "0.1.0" }, { name: "Postbell", version: "1" }, { name: "Postbell", version: 1 }, { name: "Postbell", version: "0.1.0" }, { name: "Postbell", version: "0.1.0", packaged: "no" }]) {
    assert.deepEqual(parseAppInfo(raw), { ok: false, code: "APP_INFO_INVALID" }, JSON.stringify(raw));
  }
});

test("the alias path is a drive path to postbell.exe that cannot break the command built from it", () => {
  const alias = "C:\\Users\\Firstname Lastname\\AppData\\Local\\Microsoft\\WindowsApps\\postbell.exe";
  const r = parseAppInfo({ name: "Postbell", version: "0.3.0", packaged: true, mcpPath: alias });
  assert.equal(r.ok && r.value.mcpPath, alias);
  for (const bad of [1, "", "postbell.exe", "\\\\host\\share\\postbell.exe", "C:\\x\\other.exe", "C:\\x\"\\postbell.exe", "C:\\x\n\\postbell.exe"]) {
    assert.equal(parseAppInfo({ name: "Postbell", version: "0.3.0", packaged: true, mcpPath: bad }).ok, false, String(bad));
  }
});
