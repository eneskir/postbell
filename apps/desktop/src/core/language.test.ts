import { test } from "node:test";
import assert from "node:assert/strict";
import { LANGUAGE_SETTINGS, resolveLanguage } from "./language.ts";

test("Windows' first language picks the interface language", () => {
  assert.equal(resolveLanguage("system", ["tr", "en", "en-GB", "en-US"]), "tr");
  assert.equal(resolveLanguage("system", ["TR-tr"]), "tr");
  assert.equal(resolveLanguage("system", ["en-GB", "tr"]), "en-GB");
  assert.equal(resolveLanguage("system", ["en-gb"]), "en-GB");
  assert.equal(resolveLanguage("system", ["en-US"]), "en-US");
  assert.equal(resolveLanguage("system", ["en"]), "en-US");
  assert.equal(resolveLanguage("system", ["de-DE", "tr"]), "de");
  assert.equal(resolveLanguage("system", ["es-MX"]), "es");
  assert.equal(resolveLanguage("system", ["fr-CA"]), "fr");
  assert.equal(resolveLanguage("system", ["pt-PT"]), "pt-BR");
  assert.equal(resolveLanguage("system", ["it-IT", "de"]), "en-US");
  assert.equal(resolveLanguage("system", []), "en-US");
});

test("a chosen language holds whatever Windows says", () => {
  for (const windows of [["tr"], ["en-GB"], ["de-DE"], []]) {
    assert.equal(resolveLanguage("tr", windows), "tr");
    assert.equal(resolveLanguage("en-GB", windows), "en-GB");
    assert.equal(resolveLanguage("en-US", windows), "en-US");
  }
  assert.deepEqual(LANGUAGE_SETTINGS, ["system", "en-US", "en-GB", "tr", "de", "es", "fr", "pt-BR"]);
});
