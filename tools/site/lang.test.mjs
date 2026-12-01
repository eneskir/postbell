import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../../apps/site/lang.js", import.meta.url), "utf8");

// Loads lang.js the way a page does, with the given address, browser languages and saved choice.
function open(path, languages, { saved = null, storageBlocked = false } = {}) {
  const store = new Map(saved === null ? [] : [["lang", saved]]);
  const guard = () => {
    if (storageBlocked) throw new Error("storage blocked");
  };
  let sentTo = null;
  let onClick = () => {};
  runInNewContext(source, {
    location: { pathname: path, replace: (to) => (sentTo = to) },
    navigator: { languages, language: languages[0] },
    localStorage: {
      getItem: (key) => (guard(), store.get(key) ?? null),
      setItem: (key, value) => (guard(), store.set(key, value)),
    },
    document: { addEventListener: (type, listener) => type === "click" && (onClick = listener) },
  });
  const click = (hreflang) => onClick({ target: { closest: (selector) => (selector === "a[hreflang]" && hreflang ? { hreflang } : null) } });
  return { sentTo, click, saved: () => store.get("lang") ?? null };
}

test("a Turkish browser opening / goes to /tr/", () => {
  assert.equal(open("/", ["tr-TR", "tr"]).sentTo, "/tr/");
  assert.equal(open("/", ["TR"]).sentTo, "/tr/");
});

test("an English browser stays on /", () => {
  assert.equal(open("/", ["en-US", "en"]).sentTo, null);
});

test("only the first browser language counts", () => {
  assert.equal(open("/", ["en-US", "tr"]).sentTo, null);
});

test("a saved choice wins over the browser language", () => {
  assert.equal(open("/", ["en-US"], { saved: "tr" }).sentTo, "/tr/");
  assert.equal(open("/", ["tr-TR"], { saved: "en" }).sentTo, null);
});

test("/tr/ opened directly stays Turkish in any browser", () => {
  assert.equal(open("/tr/", ["en-US"]).sentTo, null);
  assert.equal(open("/tr/", ["en-US"], { saved: "en" }).sentTo, null);
});

test("/tr/ never sends a Turkish browser on again", () => {
  assert.equal(open("/tr/", ["tr-TR"]).sentTo, null);
  assert.equal(open("/tr/", ["en-US"], { saved: "tr" }).sentTo, null);
});

test("clicking a language link saves its language, other clicks save nothing", () => {
  const page = open("/", ["en-US"]);
  page.click(null);
  assert.equal(page.saved(), null);
  page.click("tr");
  assert.equal(page.saved(), "tr");
});

test("blocked storage falls back to the browser language and clicks still work", () => {
  const page = open("/", ["tr-TR"], { storageBlocked: true });
  assert.equal(page.sentTo, "/tr/");
  assert.doesNotThrow(() => page.click("en"));
});
