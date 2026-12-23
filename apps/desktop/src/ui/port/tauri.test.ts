import { test } from "node:test";
import assert from "node:assert/strict";

// The address is made by Tauri's `convertFileSrc`, which asks the shell's page object.
(globalThis as { window?: unknown }).window = {
  __TAURI_INTERNALS__: { convertFileSrc: (path: string, scheme: string) => `http://${scheme}.localhost/${encodeURIComponent(path)}`, metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } } },
};
const { tauriPort } = await import("./tauri.ts");

test("a picture replaced under the same name has another address, so an open card loads it again", () => {
  const url = (size: number, modifiedMs: number) => tauriPort.files.url("D:\\brand\\", "ai/post/a.png", { size, modifiedMs });
  assert.equal(url(10, 1000), "http://postbell-file.localhost/D%3A%5Cbrand%2Fai%2Fpost%2Fa.png?v=10-1000");
  assert.equal(url(10, 1000), url(10, 1000), "an unchanged file is not loaded again");
  assert.notEqual(url(10, 1001), url(10, 1000), "same size, written again");
  assert.notEqual(url(11, 1000), url(10, 1000));
});
