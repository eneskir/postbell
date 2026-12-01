// Line-break check for postbell.app: `node tools/site/line-breaks.mjs` (needs Edge). Serves apps/site, then on every page,
// at every width from 360 to 800 px, with and without text-wrap: pretty (Firefox has none), it finds a split name,
// a sentence's first word alone at a line end, a 1-2 letter word at a line end, and a one-word last line; from 320 px up,
// horizontal overflow. Exits 1 on any finding not in ALLOWED.
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, findPage } from "../../apps/desktop/tools/cdp.mjs";

const SITE = fileURLToPath(new URL("../../apps/site/", import.meta.url));
const PAGES = readdirSync(SITE, { recursive: true })
  .filter((file) => file.endsWith(".html"))
  .sort()
  .map((file) => [
    readFileSync(join(SITE, file), "utf8").match(/<html lang="([^"]+)">/)[1],
    "/" + file.split(sep).join("/").replace(/(^|\/)index\.html$/, "$1"),
  ]);
const NAMES = {
  en: ["YouTube Shorts", "Windows Credential Manager", "MIT License", "Windows 10"],
  tr: ["YouTube Shorts", "Windows Kimlik Bilgisi Yöneticisi'nde", "MIT Lisansı", "Windows 10"],
};
// The Turkish name of Credential Manager and the word after it do not fit on one line below 400 px; the name splits there.
// A list item on the privacy page opens with a folder path that fills the line on its own below the widths in its entries.
const ALLOWED = [
  { lang: "tr", finding: "name split «Windows Kimlik Bilgisi Yöneticisi'nde»", below: 400 },
  { lang: "en", finding: "sentence start at line end «%LOCALAPPDATA%\\app.postbell» in «%LOCALAPPDATA%\\app.postbell hold»", below: 376 },
  { lang: "tr", finding: "sentence start at line end «%LOCALAPPDATA%\\app.postbell» in «%LOCALAPPDATA%\\app.postbell klas»", below: 400 },
];
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^[\\/]+/, "");
  const file = join(SITE, path, path === "" || path.endsWith("\\") || path.endsWith("/") ? "index.html" : "");
  if (!file.startsWith(SITE) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const EDGE = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
if (!EDGE) throw new Error("Edge not found");
const PORT = 9341;
const profile = join(tmpdir(), "postbell-line-breaks-edge");
const proc = spawn(EDGE, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--hide-scrollbars", "--lang=en-US", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs in the page: words are read across text nodes, so «License» and the «.» after its link are one word.
const CHECK = (names, rules) => `(() => {
  const found = [];
  if (document.documentElement.scrollWidth > innerWidth) found.push("horizontal overflow");
  if (!${rules}) return found;
  for (const el of document.querySelectorAll("h1, h2, p, li")) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let text = "";
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      nodes.push({ n, start: text.length });
      text += n.data;
    }
    const pos = (off, end) => {
      const x = nodes.findLast((k) => (end ? k.start < off : k.start <= off));
      return [x.n, off - x.start];
    };
    const words = [];
    for (const m of text.matchAll(/\\S+/g)) {
      const r = document.createRange();
      r.setStart(...pos(m.index, false));
      r.setEnd(...pos(m.index + m[0].length, true));
      const rect = r.getClientRects()[0];
      if (rect) words.push({ w: m[0], top: rect.top });
    }
    let line = 0;
    words.forEach((x, i) => {
      if (i > 0 && Math.abs(x.top - words[i - 1].top) >= 4) line++;
      x.line = line;
    });
    const head = el.textContent.trim().replace(/\\s+/g, " ").slice(0, 32);
    const last = words.filter((x) => x.line === line);
    if (line > 0 && last.length === 1) found.push(\`one-word last line «\${last[0].w}» in «\${head}»\`);
    words.forEach((x, i) => {
      const next = words[i + 1];
      if (!next || next.line === x.line) return;
      if (x.w.replace(/[^\\p{L}\\p{N}]/gu, "").length <= 2) found.push(\`short word at line end «\${x.w}» in «\${head}»\`);
      else if (i === 0 || /[.!?:]$/.test(words[i - 1].w)) found.push(\`sentence start at line end «\${x.w}» in «\${head}»\`);
    });
    for (const name of ${JSON.stringify(names)}) {
      const parts = name.split(" ");
      words.forEach((x, i) => {
        const seq = words.slice(i, i + parts.length);
        if (seq.length === parts.length && seq.every((s, k) => s.w.replace(/[.,]$/, "") === parts[k]) && seq[0].line !== seq[seq.length - 1].line) found.push(\`name split «\${name}»\`);
      });
    }
  }
  return found;
})()`;

const spans = (ws) => {
  const out = [];
  for (const w of ws) {
    const last = out[out.length - 1];
    if (last && last[1] === w - 1) last[1] = w;
    else out.push([w, w]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ");
};

let failures = 0;
try {
  const { ws, send, ev } = await connect(await findPage(PORT, 100));
  await send("Page.enable");
  await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  for (const [lang, path] of PAGES) {
    for (const mode of ["text-wrap", "no pretty"]) {
      await send("Emulation.setDeviceMetricsOverride", { width: 800, height: 800, deviceScaleFactor: 1, mobile: false });
      await send("Page.navigate", { url: base + path });
      for (let i = 0; i < 40 && !(await ev(`document.readyState === "complete" && document.fonts.status === "loaded" && location.pathname === "${path}"`)); i++) await sleep(250);
      if (mode === "no pretty") await ev(`document.querySelectorAll("p, li").forEach((e) => { e.style.textWrap = "wrap"; }); true`);
      const byFinding = new Map();
      for (let w = 320; w <= 800; w++) {
        await send("Emulation.setDeviceMetricsOverride", { width: w, height: 800, deviceScaleFactor: 1, mobile: w < 768 });
        for (const f of await ev(CHECK(NAMES[lang], w >= 360))) {
          if (ALLOWED.some((a) => a.lang === lang && a.finding === f && w < a.below)) continue;
          byFinding.set(f, [...(byFinding.get(f) ?? []), w]);
        }
      }
      failures += byFinding.size;
      console.log(`${path} · ${mode}: ${byFinding.size} findings`);
      for (const [f, widths] of byFinding) console.log(`  ${f} @ ${spans(widths)} px`);
    }
  }
  ws.close();
} finally {
  proc.kill();
  server.close();
}
process.exit(failures === 0 ? 0 : 1);
