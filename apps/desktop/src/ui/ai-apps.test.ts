import assert from "node:assert/strict";
import { test } from "node:test";
import { aiApps } from "./ai-apps.ts";

test("every AI app gets the alias by its full, quoted path", () => {
  const path = "C:\\Users\\Firstname Lastname\\AppData\\Local\\Microsoft\\WindowsApps\\postbell.exe";
  const [code, codex, desktop] = aiApps(path);
  assert.equal(code?.value, `claude mcp add postbell -- "${path}" --mcp`);
  assert.equal(codex?.value, `codex mcp add postbell -- "${path}" --mcp`);
  assert.deepEqual(JSON.parse(`{${desktop?.value ?? ""}}`), { postbell: { command: path, args: ["--mcp"] } });
});
