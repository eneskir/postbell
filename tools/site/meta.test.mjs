import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const SITE = new URL("../../apps/site/", import.meta.url);
const ORIGIN = "https://postbell.app";
const HOMES = { en: "index.html", tr: "tr/index.html" };
const NOT_FOUND = { en: { file: "404.html", home: "/" }, tr: { file: "tr/404.html", home: "/tr/" } };
const LOCALES = { en: "en_US", tr: "tr_TR" };

const read = (path) => readFileSync(new URL(path, SITE), "utf8");
const metas = (html, key) => [...html.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)">/g)].filter((m) => m[1] === key).map((m) => m[2]);
const meta = (html, key) => {
  const values = metas(html, key);
  assert.equal(values.length, 1, `${key} appears once`);
  return values[0];
};
const links = (html, rel) => [...html.matchAll(/<link rel="([^"]+)"(?: hreflang="([^"]+)")? href="([^"]+)">/g)].filter((m) => m[1] === rel).map((m) => [m[2], m[3]]);
const sorted = (pairs) => pairs.map((p) => p.join(" ")).sort();
const pngSize = (path) => {
  const bytes = readFileSync(new URL(path, SITE));
  assert.equal(bytes.toString("latin1", 1, 4), "PNG", `${path} is a PNG`);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

for (const [lang, file] of Object.entries(HOMES)) {
  const html = read(file);

  test(`${lang} home: the share card is a 1200×630 image in its language`, () => {
    const image = meta(html, "og:image");
    assert.equal(image, `${ORIGIN}/card-${lang}.png`);
    const path = image.slice(ORIGIN.length + 1);
    assert.ok(existsSync(new URL(path, SITE)), `${path} exists`);
    assert.deepEqual(pngSize(path), [1200, 630]);
    assert.deepEqual([meta(html, "og:image:width"), meta(html, "og:image:height")], ["1200", "630"]);
    assert.ok(meta(html, "og:image:alt").includes(meta(html, "description")), "the card's alt text carries the page description");
    assert.equal(meta(html, "twitter:card"), "summary_large_image");
  });

  test(`${lang} home: the shared title, text, address and language match the page`, () => {
    assert.equal(meta(html, "og:title"), "Postbell");
    assert.equal(meta(html, "og:description"), meta(html, "description"));
    assert.deepEqual(links(html, "canonical").map(([, href]) => href), [meta(html, "og:url")]);
    assert.match(html, new RegExp(`<html lang="${lang}">`));
    assert.equal(meta(html, "og:locale"), LOCALES[lang]);
    assert.deepEqual(metas(html, "og:locale:alternate"), Object.entries(LOCALES).filter(([l]) => l !== lang).map(([, v]) => v));
  });
}

test("the sitemap lists each home page with the same language links as its head", () => {
  const blocks = [...read("sitemap.xml").matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => m[1]);
  const pages = Object.values(HOMES).map(read);
  assert.deepEqual(blocks.map((b) => b.match(/<loc>([^<]+)<\/loc>/)[1]).sort(), pages.map((h) => links(h, "canonical")[0][1]).sort());
  for (const block of blocks) {
    const loc = block.match(/<loc>([^<]+)<\/loc>/)[1];
    const page = pages.find((h) => links(h, "canonical")[0][1] === loc);
    const inSitemap = [...block.matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)"\/>/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(sorted(inSitemap), sorted(links(page, "alternate")), loc);
  }
});

test("robots.txt points to the sitemap", () => {
  assert.match(read("robots.txt"), new RegExp(`^Sitemap: ${ORIGIN}/sitemap\\.xml$`, "m"));
});

for (const [lang, { file, home }] of Object.entries(NOT_FOUND)) {
  test(`${lang} 404 page is in its language and leads to its language's home`, () => {
    const html = read(file);
    assert.match(html, new RegExp(`<html lang="${lang}">`));
    assert.match(html.match(/<main>([\s\S]*?)<\/main>/)[1], new RegExp(`<a [^>]*href="${home}"`));
  });

  test(`${lang} 404 page has the same header and footer as its home page`, () => {
    const parts = (html) => ["header", "footer"].map((tag) => html.match(new RegExp(`<${tag}[\\s\\S]*?</${tag}>`))[0]);
    assert.deepEqual(parts(read(file)), parts(read(HOMES[lang])));
  });
}

// Cloudflare Pages applies _headers rules in file order: a header set twice is joined with a comma, "! Name" removes what
// earlier rules set (developers.cloudflare.com/pages/configuration/headers).
const pagesHeaders = (path) => {
  const headers = new Map();
  let applies = false;
  for (const line of read("_headers").split("\n")) {
    if (/^\s*(#|$)/.test(line)) continue;
    if (/^\S/.test(line)) applies = new RegExp(`^${line.trim().split("*").map((s) => s.replace(/[.?+^$()|[\]\\{}]/g, "\\$&")).join(".*")}$`).test(path);
    else if (applies && /^\s+! /.test(line)) headers.delete(line.trim().slice(2).toLowerCase());
    else if (applies && /^\s+[^:]+:/.test(line)) {
      const [name, value] = [line.slice(0, line.indexOf(":")).trim().toLowerCase(), line.slice(line.indexOf(":") + 1).trim()];
      headers.set(name, headers.has(name) ? `${headers.get(name)}, ${value}` : value);
    }
  }
  return headers;
};

test("other sites may show the share cards, but nothing else", () => {
  for (const file of Object.values(HOMES)) {
    const card = meta(read(file), "og:image").slice(ORIGIN.length);
    assert.equal(pagesHeaders(card).get("cross-origin-resource-policy"), "cross-origin", card);
  }
  for (const path of ["/", "/tr/", "/logo.svg", "/apple-touch-icon.png", "/fonts/inter-latin-wght-normal.woff2"]) {
    assert.equal(pagesHeaders(path).get("cross-origin-resource-policy"), "same-origin", path);
  }
});
