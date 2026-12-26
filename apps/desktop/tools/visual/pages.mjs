// Draws the sample pages of every starting look with the app's own code in headless Edge, with no window, and checks what
// needs a real canvas: run `npm run dev`, then `node tools/visual/pages.mjs <out folder>`. Writes one sheet and six JPG
// files per look. A page with an unexpected check, or a check that does not come when it should, fails the run.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openEdge } from "../edge.mjs";

const out = process.argv[2];
if (!out) throw new Error("usage: node tools/visual/pages.mjs <out folder>");
mkdirSync(out, { recursive: true });
const failed = [];
const { send, ev, close } = await openEdge();
try {
  await send("Page.enable");
  await send("Page.navigate", { url: "http://localhost:5173/" });
  for (let i = 0; (await ev("location.origin + ' ' + document.readyState").catch(() => "")) !== "http://localhost:5173 complete"; i++) {
    if (i > 100) throw new Error("the page did not open; is `npm run dev` running?");
    await new Promise((r) => setTimeout(r, 100));
  }
  const looks = await ev(`(async () => {
    const [draw, { START_LOOKS, lookOf }, { PAGE_SAMPLES }] = await Promise.all(["/src/ui/page-draw.ts", "/src/core/page-look.ts", "/src/ui/page-samples.ts"].map((m) => import(location.origin + m)));
    const jpg = (canvas) => canvas.toDataURL("image/jpeg", 0.95);
    const result = {};
    for (const [start, { photos, pages }] of Object.entries(PAGE_SAMPLES)) {
      const look = lookOf({ start });
      await draw.loadFonts(look);
      const loaded = {};
      for (const [id, p] of Object.entries(photos)) loaded[id] = { ...p, image: await draw.loadImage(p.url) };
      const at = performance.now();
      const drawn = pages.map((p) => draw.drawPage(look, p, "picture" in p ? loaded[p.picture] : null, null));
      const ms = Math.round(performance.now() - at);
      const codes = (l, page, photo) => draw.drawPage(l, page, photo ?? null, null).checks.map((c) => [c.code, c.part].filter(Boolean).join(" "));
      const cover = pages[0];
      const words = pages.at(-1);
      result[start] = {
        ms,
        sheet: jpg(draw.drawSheet(drawn.map((d) => d.canvas))),
        pages: drawn.map((d) => ({ url: jpg(d.canvas), checks: d.checks })),
        weak: codes({ ...look, colors: { ...look.colors, ink: look.colors.paper } }, words),
        noCredit: codes(look, cover, { ...loaded[cover.picture], credit: "" }),
        long: codes(look, { ...words, text: "word ".repeat(400) }),
        noFont: await draw.loadFonts({ ...look, font: { ...look.font, name: "No Such Font" } }).then(() => "", (e) => e.font),
      };
    }
    return result;
  })()`);
  const save = (name, url) => writeFileSync(join(out, name), Buffer.from(url.split(",")[1], "base64"));
  for (const [look, r] of Object.entries(looks)) {
    console.log(`${look}: ${r.pages.length} pages in ${r.ms} ms`);
    save(`${look}.jpg`, r.sheet);
    r.pages.forEach((p, i) => {
      save(`${look}-${i + 1}.jpg`, p.url);
      if (p.checks.length) failed.push(`${look} page ${i + 1}: ${JSON.stringify(p.checks)}`);
    });
    if (!r.weak.includes("contrast text")) failed.push(`${look}: a text in its background's color has no contrast check`);
    if (!r.noCredit.includes("credit")) failed.push(`${look}: a photo without a credit has no credit check`);
    if (!r.long.includes("overflow text")) failed.push(`${look}: a text that is too long has no overflow check`);
    if (r.noFont !== "No Such Font") failed.push(`${look}: a missing font is not reported`);
  }
} finally {
  await close();
}
for (const f of failed) console.error(`FAILED ${f}`);
console.log(failed.length ? `${failed.length} failed` : "all as expected");
process.exit(failed.length ? 1 : 0);
