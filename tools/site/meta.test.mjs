import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { sep } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = new URL("../../apps/site/", import.meta.url);
const ORIGIN = "https://postbell.app";
const HOMES = { en: "index.html", tr: "tr/index.html" };
const PRIVACY = { en: "privacy.html", tr: "tr/gizlilik.html" };
const NOT_FOUND = { en: { file: "404.html", home: "/" }, tr: { file: "tr/404.html", home: "/tr/" } };
const LOCALES = { en: "en_US", tr: "tr_TR" };
const FILES = readdirSync(fileURLToPath(SITE), { recursive: true })
  .filter((file) => file.endsWith(".html"))
  .map((file) => file.split(sep).join("/"))
  .sort();
// Every page but the 404s is indexed. Pages serves a.html at /a and a folder's index.html at the folder.
const INDEXED = FILES.filter((file) => !/(^|\/)404\.html$/.test(file));
const served = (file) => "/" + file.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "");

const read = (path) => readFileSync(new URL(path, SITE), "utf8");
const langOf = (html) => html.match(/<html lang="([^"]+)">/)[1];
const langLink = (html) => html.match(/<a class="lang" href="([^"]+)" hreflang="([^"]+)"/).slice(1);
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

test("the sitemap lists every indexed page at its own address, with the same language links as its head", () => {
  const blocks = [...read("sitemap.xml").matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => m[1]);
  const loc = (block) => block.match(/<loc>([^<]+)<\/loc>/)[1];
  assert.deepEqual(blocks.map(loc).sort(), INDEXED.map((file) => ORIGIN + served(file)).sort());
  for (const file of INDEXED) {
    const html = read(file);
    assert.deepEqual(links(html, "canonical").map(([, href]) => href), [ORIGIN + served(file)], file);
    const block = blocks.find((b) => loc(b) === ORIGIN + served(file));
    const inSitemap = [...block.matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)"\/>/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(sorted(inSitemap), sorted(links(html, "alternate")), file);
  }
});

test("each page's language links lead to pages in those languages that list the same links", () => {
  for (const file of INDEXED) {
    const alternates = links(read(file), "alternate");
    assert.deepEqual(alternates.map(([hreflang]) => hreflang).sort(), ["en", "tr", "x-default"], file);
    for (const [hreflang, href] of alternates) {
      const target = INDEXED.find((f) => ORIGIN + served(f) === href);
      assert.ok(target, `${file}: ${href} is a page`);
      if (hreflang !== "x-default") assert.equal(langOf(read(target)), hreflang, href);
      assert.deepEqual(sorted(links(read(target), "alternate")), sorted(alternates), href);
    }
  }
});

test("every page has its language home's header and footer, and its language link leads to the same page in the other language", () => {
  const parts = (html) => ["header", "footer"].map((tag) => html.match(new RegExp(`<${tag}[\\s\\S]*?</${tag}>`))[0]);
  for (const file of FILES) {
    const html = read(file);
    const home = read(HOMES[langOf(html)]);
    const [href, hreflang] = langLink(html);
    const alternate = links(html, "alternate").find(([h]) => h === hreflang);
    assert.equal(href, alternate ? alternate[1].slice(ORIGIN.length) : langLink(home)[0], file);
    assert.deepEqual(parts(html.replace(`class="lang" href="${href}"`, `class="lang" href="${langLink(home)[0]}"`)), parts(home), file);
  }
});

test("each language's footer links to the privacy page in that language", () => {
  for (const [lang, file] of Object.entries(PRIVACY)) {
    assert.equal(langOf(read(file)), lang, file);
    assert.match(read(HOMES[lang]).match(/<footer[\s\S]*?<\/footer>/)[0], new RegExp(`<a href="${served(file)}">`), lang);
  }
});

test("every link on the site leads to a page, a file or a redirect", () => {
  const redirects = read("_redirects").split("\n").filter(Boolean).map((line) => line.split(" ")[0]);
  const isFile = (href) => existsSync(new URL(href.slice(1), SITE)) && statSync(new URL(href.slice(1), SITE)).isFile();
  for (const file of FILES) {
    for (const [, href] of read(file).matchAll(/ href="(\/[^"]*)"/g)) {
      assert.ok(FILES.map(served).includes(href) || redirects.includes(href) || isFile(href), `${file}: ${href}`);
    }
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
