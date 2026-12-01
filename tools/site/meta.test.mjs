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
    assert.deepEqual([["", meta(html, "og:url")]], links(html, "canonical").map(([, href]) => ["", href]));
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
}
