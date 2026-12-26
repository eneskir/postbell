import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePortError } from "./port.ts";

test("a shell error is typed at the boundary; an unknown code becomes shell-unavailable", () => {
  // Matches the Rust test `port_error_serializes_to_contract`.
  assert.deepEqual(parsePortError({ code: "STORE_NEWER_VERSION", detail: "store on disk is version 2" }), { code: "store-newer-version", detail: "store on disk is version 2" });
  assert.deepEqual(parsePortError({ code: "FOLDER_NOT_REGISTERED", detail: "C:/x" }), { code: "folder-not-registered", detail: "C:/x" });
  assert.deepEqual(parsePortError({ code: "FOLDER_MISSING", detail: "folder missing: D:/x" }), { code: "folder-missing", detail: "folder missing: D:/x" });
  // `src-tauri/src/decision.rs`.
  for (const [shell, code] of [
    ["DECISION_READ_ONLY", "decision-read-only"],
    ["DECISION_DISK_FULL", "decision-disk-full"],
    ["DECISION_CHANGED", "decision-changed"],
    ["DECISION_WRITE", "decision-write"],
    // `src-tauri/src/backup.rs`.
    ["BACKUP_PARTIAL", "backup-partial"],
    // `src-tauri/src/posts.rs`.
    ["POST_EXISTS", "post-exists"],
    ["POST_CHANGED", "post-changed"],
    ["POST_READ_ONLY", "post-read-only"],
    ["POST_DISK_FULL", "post-disk-full"],
    ["POST_INVALID", "post-invalid"],
    ["POST_WRITE", "post-write"],
    // `src-tauri/src/logo.rs`.
    ["LOGO_INVALID", "logo-invalid"],
  ]) {
    assert.deepEqual(parsePortError({ code: shell, detail: "d" }), { code, detail: "d" });
  }
  assert.deepEqual(parsePortError({ code: "UNKNOWN_CODE", detail: "d" }), { code: "shell-unavailable", detail: "d" });
  assert.deepEqual(parsePortError("command store_load not found"), { code: "shell-unavailable", detail: "command store_load not found" });
});
