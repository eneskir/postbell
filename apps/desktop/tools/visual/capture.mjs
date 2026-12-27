// Captures the fake shell's screens in headless Edge over CDP, with no window: run `npm run dev`, then
// `node tools/visual/capture.mjs <out folder> [--only <regex>] [--lang <tr | en-US | en-GB | de | es | fr | pt-BR>] [--width <px>]`; `--lang`
// stands in for Windows' language, Turkish by default; `--width` is the window's width, 1440 px by default.
// Under each scene's log line come the layout findings of `layout-check.mjs`: cut, wrapped or badly broken text. A finding
// that is not in its ALLOWED list fails the run.
// File names follow the Figma frame (`today/V2 · nav-min` → `today_v2--nav-min.png`); app-only screens start with `app--`.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DAY, at as localTime, parseDate } from "../../src/core/time.ts";
import { openEdge } from "../edge.mjs";
import { ALLOWED, layoutCheck } from "./layout-check.mjs";

const args = process.argv.slice(2);
const out = args[0];
const only = args.includes("--only") ? new RegExp(args[args.indexOf("--only") + 1]) : null;
const lang = args.includes("--lang") ? args[args.indexOf("--lang") + 1] : "tr";
// The Figma frames are 1440 px wide; the window can be as narrow as 1248 px (`tauri.conf.json`).
const WIDTH = args.includes("--width") ? Number(args[args.indexOf("--width") + 1]) : 1440;
if (!out || !(WIDTH >= 1248)) throw new Error("usage: node tools/visual/capture.mjs <out folder> [--only <regex>] [--lang <tr | en-US | en-GB | de | es | fr | pt-BR>] [--width <px, 1248 or more>]");
// The scenes click the labels the app shows in that language.
const ui = await import("../../src/ui/text.ts");
ui.setLanguage(lang);
const t = ui.text;
mkdirSync(out, { recursive: true });
const BASE = "http://localhost:5173/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const say = (...a) => {
  const l = a.join(" ");
  log.push(l);
  console.log(l);
};

const { send, ev, close } = await openEdge(["--hide-scrollbars", "--window-size=1440,900", `--lang=${lang}`, `--accept-lang=${lang}`]);

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Emulation.setFocusEmulationEnabled", { enabled: true });
// Edge drops `--accept-lang` about 5 s after it starts and reports English; this keeps the language for the whole run.
await send("Emulation.setUserAgentOverride", { userAgent: await ev("navigator.userAgent"), acceptLanguage: lang });
// The clock starts at 14:20 on 2026-11-12 like the Figma mockups, or at `clock=HH:MM:ss` and `day=YYYY-MM-DD` from the URL; the
// app never reads either.
await send("Page.addScriptToEvaluateOnNewDocument", {
  source: `(() => { const R = Date; const q = new URLSearchParams(location.search); const [h, m, s] = (q.get("clock") ?? "14:20:00").split(":").map(Number); const [y, mo, d] = (q.get("day") ?? "2026-11-12").split("-").map(Number); const off = new R(y, mo - 1, d, h, m, s || 0).getTime() - R.now(); class D extends R { constructor(...a) { if (a.length === 0) super(R.now() + off); else super(...a); } static now() { return R.now() + off; } } globalThis.Date = D; })();`,
});
// Headless Edge denies clipboard writes unless granted.
await send("Browser.grantPermissions", { origin: new URL(BASE).origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] }).catch((e) => say("clipboard permission failed:", e.message));

const at = async (sel, text) => {
  const p = await ev(`(() => {
    const els = [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    const t = ${JSON.stringify(text ?? null)};
    const name = (e) => (e.innerText || "").trim();
    const e = t === null ? els[0] : els.find((e) => name(e) === t || e.getAttribute("aria-label") === t) ?? els.find((e) => name(e).includes(t));
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  if (!p) throw new Error(`not found: ${sel} «${text ?? ""}»`);
  return p;
};
// Real mouse events: Radix menus open on pointer down, not on click.
const mouse = (type, x, y, down) => send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !down ? "none" : "left", buttons: down ? 1 : 0, clickCount: type === "mouseMoved" ? 0 : 1 });
const hover = async (sel, text) => {
  const p = await at(sel, text);
  await mouse("mouseMoved", p.x, p.y);
  await sleep(150);
  return p;
};
const tap = async (sel, text) => {
  const p = await hover(sel, text);
  await mouse("mousePressed", p.x, p.y, true);
  await mouse("mouseReleased", p.x, p.y, false);
  await sleep(300);
};
const key = async (k, code, vk) => {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk });
  await sleep(200);
};
const enter = () => key("Enter", "Enter", 13);
const esc = () => key("Escape", "Escape", 27);
const retype = async (value) => {
  const tag = await ev(`(() => { const a = document.activeElement; if (a && a.select) a.select(); return a ? a.tagName + "." + a.className : "none"; })()`);
  if (!tag.startsWith("INPUT")) throw new Error("focus is not in a field: " + tag);
  await send("Input.insertText", { text: value });
  await sleep(200);
};
const dragTo = async (from, x, y) => {
  await mouse("mouseMoved", from.x, from.y);
  await mouse("mousePressed", from.x, from.y, true);
  const n = 8;
  for (let i = 1; i <= n; i++) {
    await mouse("mouseMoved", from.x + ((x - from.x) * i) / n, from.y + ((y - from.y) * i) / n, true);
    await sleep(30);
  }
  await sleep(300);
};
const calendarDrag = {
  posts: (day, title) => ev(`[...document.querySelectorAll('[data-move-day="${day}"] .chip')].filter((c) => c.getAttribute("aria-label").includes(${JSON.stringify(title)})).length`),
  drop: async (from, title, to) => {
    const p = await at(`[data-move-day="${from}"] .chip`, title);
    const q = await ev(`(() => { const r = document.querySelector('[data-move-day="${to}"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 20 }; })()`);
    await dragTo(p, q.x, q.y);
    await mouse("mouseReleased", q.x, q.y, false);
    await sleep(800);
  },
  expect: async (what, title, want) => {
    for (const [day, n] of Object.entries(want)) {
      const got = await calendarDrag.posts(day, title);
      if (got !== n) throw new Error(`${what}: ${got} cards on ${day}, not ${n}`);
    }
  },
};
const cancelDrag = async () => {
  await esc();
  await mouse("mouseReleased", WIDTH - 140, 600);
};

// The right button's press and release: Chromium fires contextmenu between them.
const rightClick = async (p) => {
  await mouse("mouseMoved", p.x, p.y);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "right", buttons: 2, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "right", buttons: 0, clickCount: 1 });
  await sleep(300);
};
const open = async (brand = "Initech", page = t.page.today) => {
  await tap(".nav-brand", brand);
  await tap(".nav-row", page);
};
const groupMenu = async (g = "Müşteri A") => {
  await hover(".nav-group", g);
  await tap(`[aria-label="${t.nav.groupMenu(g)}"]`);
};
const ungroup = async () => {
  await groupMenu();
  await tap('[role="menuitem"]', t.nav.removeGroup);
};
// The weekly session of Initech's week, in a window as small as the shell makes it.
const session = async () => {
  await ungroup();
  await open("Initech", t.page.calendar);
  await tap(".calendar-nav .button", t.session.start);
  await send("Emulation.setDeviceMetricsOverride", { width: 400, height: 720, deviceScaleFactor: 1, mobile: false });
  await sleep(600);
};
const inSession = async (label) => {
  await tap(".session-bar .button", label);
  await sleep(600);
};
const sessionEnd = async () => {
  await session();
  for (let i = 0; i < 12 && (await ev(`!!document.querySelector(".session-bar")`)); i++) await inSession(t.share.scheduledIt);
  await mouse("mouseMoved", 200, 600);
  await until(`document.querySelector(".toast") === null`, "the toast to leave");
};
const collapse = () => tap(".nav-row", t.nav.collapse);
const away = () => mouse("mouseMoved", WIDTH - 140, 600);
// Onay with Fri 20 in the middle of the screen, so Mon 23 shows below it.
const toMove = async () => {
  await ungroup();
  await open("Initech", t.page.approval);
  await ev(`document.querySelector('[data-move-day="2026-11-20"]').scrollIntoView({ block: "center" })`);
  await sleep(200);
};
// A post's images shown large, opened from the card's image named `from`.
const PAGES_POST = "Under the bridge";
const large = async (from) => {
  await ungroup();
  await open("Initech", t.page.approval);
  await tap(".share-row-main", PAGES_POST);
  await ev(`document.querySelector('[data-picture="${from}"]').scrollIntoView({ block: "center" })`);
  await tap(`[data-picture="${from}"]`);
};
const PAGE_TEXT = "Trains run below the road here, and the lamps shake.";
// The page alone, its text typed anew and the page drawn with it.
const correctPage = async (id, value = PAGE_TEXT) => {
  await tap(`[data-file="${id}"]`);
  await tap("#page-text");
  await ev(`document.activeElement.select()`);
  await send("Input.insertText", { text: value });
  await until(`!!document.querySelector(".large-paper canvas")`, "the corrected page");
  await sleep(500);
};
const pickPhoto = async (w, h, type = "image/png") => {
  await ev(`(async () => {
    const c = new OffscreenCanvas(${w}, ${h});
    const g = c.getContext("2d");
    const sky = g.createLinearGradient(0, 0, ${w}, ${h});
    sky.addColorStop(0, "#2f6690"); sky.addColorStop(1, "#c8553d");
    g.fillStyle = sky; g.fillRect(0, 0, ${w}, ${h});
    g.fillStyle = "#ffffff"; g.beginPath(); g.arc(${w} / 2, ${h} / 2, ${h} / 5, 0, 7); g.fill();
    const dt = new DataTransfer();
    dt.items.add(new File([await c.convertToBlob()], "photo", { type: ${JSON.stringify(type)} }));
    const input = document.querySelector('.page-fields input[type="file"]');
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await sleep(900);
};
const pageName = (n) => t.approval.notes.place({ kind: "file", name: { role: "page", n, part: null } });
const moveRows = () => Promise.all([at(".share-row-main", "The model who never sat"), at(".share-row-main", "The window bricked up later")]);
// Picks a note target in the bar's menu, types the note and adds it.
const addNote = async (target, note) => {
  await tap(".note-target");
  await tap(".menu-item", target);
  await tap(".note-field");
  await send("Input.insertText", { text: note });
  await sleep(200);
  await tap(".note-compose .button", t.approval.notes.add);
};
const brandSettings = async (brand = "Initech") => {
  await hover(".nav-brand", brand);
  await tap(`[aria-label="${t.nav.brandMenu(brand)}"]`);
  await tap('[role="menuitem"]', t.page.brandSettings);
};
const settings = async (brand = "Initech") => {
  await open(brand);
  await brandSettings(brand);
};
// The snippets are under the posting times, below the window, and the page design under them.
const toSnippets = () => ev(`[...document.querySelectorAll(".settings-group")].at(-3).scrollIntoView({ block: "center" })`);
const toRules = () => ev(`document.querySelector(".rules").closest(".settings-group").scrollIntoView({ block: "start" })`);
const toLook = () => ev(`document.querySelector(".look").scrollIntoView({ block: "start" })`);
// A canvas is 300 wide until its page is drawn on it.
const drawnPages = async () => {
  for (let i = 0; i < 100; i++) {
    if (await ev(`[...document.querySelectorAll(".look canvas")].every((c) => c.width !== 300)`)) return sleep(400);
    await sleep(50);
  }
  throw new Error("the sample pages were not drawn within 5 s");
};
const look = async () => { await settings(); await toLook(); await drawnPages(); };
const pickFrom = async (id, item) => { await tap(`#${id}`); await tap("[role=menuitemradio]", item); await sleep(400); };
const otherFont = async () => {
  await tap("#look-font");
  await ev(`[...document.querySelectorAll("[role=menuitemradio]")].find((i) => i.getAttribute("aria-checked") !== "true").click()`);
  await sleep(600);
};
const colorField = async (title, hex) => {
  await tap(".look-color label", title);
  await ev(`document.activeElement.select()`);
  await send("Input.insertText", { text: hex });
  await sleep(500);
};
// After the group menu Chromium keeps keyboard focus mode, so the blur keeps a :focus-visible ring out of the shot.
const expand = async (brand = "Initech") => {
  await tap(".nav-brand", brand);
  await ev(`document.activeElement?.blur()`);
};
const noDump = () => ev(`document.querySelectorAll(".dev-dump").forEach((e) => (e.closest(".page-body").style.display = "none"))`);
const row = (t) => tap(".share-row-main", t);
// The posters' share at a time, among the week's other shares at the same time.
const posters = async (time) => {
  const r = await ev(`(() => { const b = [...document.querySelectorAll(".share-row-main")].find((x) => x.textContent.includes("Posters from two cities") && x.textContent.includes(${JSON.stringify(time)})); if (!b) return false; b.click(); return true; })()`);
  if (!r) throw new Error(`not found: posters at ${time}`);
  await sleep(300);
};
// The 09:00 row, as the language writes that time.
// Waits up to 15 s for a page expression to hold.
const until = async (expr, what) => {
  for (let i = 0; i < 150; i++) {
    if (await ev(expr).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`waited for ${what}`);
};
// The sample carousel's card in Approval, scrolled to its crop button, and the crop window it opens.
const cropCard = async () => {
  await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Two paintings of the same coast");
  await ev(`document.querySelector("aside.panel .card-page-actions").scrollIntoView({ block: "center" })`);
};
const cropOpen = async () => {
  await tap("aside.panel .card-page-actions button", t.approval.card.crop.button(2));
  await until(`!!document.querySelector(".crop-stage")`, "the crop window's page");
};
// The post form, opened from Contents.
const postForm = async () => {
  await ungroup(); await open("Initech", t.page.contents); await tap(".page-top button", t.post.new);
};
// Files as a drag from Explorer gives them: pictures of the given sizes and, with `video`, a second of video recorded here
// as that type. `type` is the drag event, `on` the element under the pointer.
const giveFiles = async (sizes, { type = "drop", on = "aside.panel", video = false, extra = [] } = {}) => {
  await ev(`(async () => {
    const dt = new DataTransfer();
    for (const [i, [w, h, name]] of ${JSON.stringify(sizes)}.entries()) {
      const c = new OffscreenCanvas(w, h);
      const g = c.getContext("2d");
      g.fillStyle = ["#c8553d", "#2f6690", "#588157", "#e9c46a"][i % 4];
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#ffffff";
      g.beginPath(); g.arc(w * (0.3 + 0.15 * i), h / 2, Math.min(w, h) / 4, 0, 7); g.fill();
      dt.items.add(new File([await c.convertToBlob()], name, { type: "image/png" }));
    }
    const type = ${JSON.stringify(video)};
    if (type) {
      const c = document.createElement("canvas");
      [c.width, c.height] = [1080, 1920];
      const g = c.getContext("2d");
      const recorder = new MediaRecorder(c.captureStream(30), { mimeType: "video/" + type });
      const parts = [];
      recorder.ondataavailable = (e) => parts.push(e.data);
      const stopped = new Promise((r) => (recorder.onstop = r));
      const size = () => parts.reduce((n, p) => n + p.size, 0);
      recorder.start(200);
      // On a busy computer the encoder gives its first bytes late.
      for (let i = 0; i < 30 || (size() < 1000 && i < 400); i++) {
        g.fillStyle = "#2f6690"; g.fillRect(0, 0, 1080, 1920);
        g.fillStyle = "#ffffff"; g.fillRect(140, 300 + (i % 30) * 20, 800, 500);
        await new Promise((r) => setTimeout(r, 33));
      }
      recorder.stop(); await stopped;
      if (size() < 1000) throw new Error("the recording holds " + size() + " bytes");
      dt.items.add(new File(parts, "making-of." + type, { type: "video/" + type }));
    }
    for (const name of ${JSON.stringify(extra)}) dt.items.add(new File(["x"], name));
    document.querySelector(${JSON.stringify(on)}).dispatchEvent(new DragEvent(${JSON.stringify(type)}, { bubbles: true, cancelable: true, dataTransfer: dt }));
  })()`);
  await sleep(500);
};
const POSTERS = [[1080, 1350, "lighthouse-1.png"], [1080, 1350, "lighthouse-2.png"], [1080, 1350, "lighthouse-3.png"]];
const postText = async (value) => {
  await ev(`document.getElementById("post-text").focus()`);
  await send("Input.insertText", { text: value });
  await sleep(200);
};
const POST_TEXT = "The lighthouse nobody lit\n\nThree sheets from the harbour series, drawn from the keeper's own logbook.";
const postSave = async (label) => {
  await tap("aside.panel .decision-bar button", label);
  await until(`!document.querySelector("aside.panel")`, "the form to close");
};
// Photos turned into pages: the first page opens alone, with the cursor in its text.
const toPages = async (caption = POST_TEXT) => {
  await postForm(); await giveFiles(POSTERS); await postText(caption);
  await tap(".post-add button", t.post.toPages);
  await until(`document.activeElement?.id === "page-text" && !!document.querySelector(".large-paper canvas")`, "the first page's text");
  await sleep(500);
};
const PAGE_TEXTS = ["The lighthouse nobody lit", "The keeper wrote the weather down every night.", "Then the harbour moved."];
const writePages = async () => {
  for (const [i, value] of PAGE_TEXTS.entries()) {
    if (i > 0) await tap(`[data-file="page-${i + 1}"]`);
    await until(`document.activeElement?.id === "page-text"`, `the text of page ${i + 1}`);
    await send("Input.insertText", { text: value });
  }
  await sleep(700);
};
const NINE = t.time(9 * 60);
const NARROW = { width: 1248, height: 900 };
const pick = async (label, value) => {
  await ev(`(() => { const l = [...document.querySelectorAll("aside.panel label")].find((x) => x.innerText.trim() === ${JSON.stringify(label)}); const s = document.getElementById(l.htmlFor); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await sleep(200);
};
const keyboard = () => key("Shift", "ShiftLeft", 16);
const clearTime = async (format) => {
  await brandSettings();
  await ev(`(() => { const f = [...document.querySelectorAll(".setting-row")].find((e) => e.innerText.includes(${JSON.stringify(format)})).querySelector(".field-time"); f.focus(); f.select(); })()`);
  await key("Backspace", "Backspace", 8);
  await ev(`document.activeElement.blur()`);
  await tap(".nav-row", t.page.today);
};

const SETUP = { width: 560, height: 360 };
const press = async (label, until) => {
  await tap(".setup-actions .button", label);
  for (let i = 0; i < 50 && !(await ev(`!!document.querySelector(${JSON.stringify(until)})`)); i++) await sleep(100);
  if (!(await ev(`!!document.querySelector(${JSON.stringify(until)})`))) throw new Error(`timed out: ${until}`);
  await mouse("mouseMoved", 0, 0);
};

const scenes = [
  ["today_v2--nav-groups", "", async () => { await open(); await away(); }],
  ["today_v2--nav-collapsed", "", async () => { await open(); await collapse(); await away(); }],
  ["today_v2--nav-min", "", async () => { await open(); await ungroup(); const h = await at(".nav-handle"); await dragTo(h, 180, h.y); await mouse("mouseReleased", 180, h.y); await away(); }],
  ["today_v2--nav-max-drag", "", async () => { await open(); await ungroup(); const h = await at(".nav-handle"); await dragTo(h, 330, h.y); return () => mouse("mouseReleased", 330, h.y); }],
  ["today_v2--nav-group-closed", "", async () => { await open(); await tap(".nav-group-toggle", "Müşteri A"); await away(); }],
  ["today_v2--nav-group-menu", "", async () => { await open(); await groupMenu(); }],
  ["today_v2--nav-group-rename", "", async () => { await open(); await groupMenu(); await tap('[role="menuitem"]', t.nav.rename); await away(); }],
  ["today_v2--nav-brand-drag", "", async () => { await open(); const p = await at(".nav-brand", "Initech"); await dragTo(p, p.x + 96, 308); return cancelDrag; }],
  ["today_v2--nav-toggle-hover", "", async () => { await open(); await ungroup(); await away(); await hover(".nav-row", t.nav.collapse); }],
  ["today_v2--nav-collapsed-tooltip", "", async () => { await open(); await collapse(); await away(); await hover(".nav-group"); await sleep(900); }],
  ["today_v2--nav-collapsed-brand-tooltip", "", async () => { await open(); await collapse(); await away(); await hover(".nav-brand", "Initech"); await sleep(900); }],
  ["today_v2--nav-collapsed-clash", "", async () => {
    await open();
    await groupMenu();
    await tap('[role="menuitem"]', t.nav.rename);
    await retype("Müşteri Ayva");
    await enter();
    await groupMenu("Müşteri Ayva");
    await tap('[role="menuitem"]', t.nav.newGroup);
    await retype("Müşteri Ağaç");
    await enter();
    await collapse();
    await away();
  }],
  ["today_v2--nav-resize-hover", "", async () => { await open(); await ungroup(); await away(); await hover(".nav-handle"); }],
  ["today_v2--nav-group-drag", "?store=groups", async () => { await open(); const p = await at(".nav-group-toggle", "Müşteri B"); await dragTo(p, p.x + 96, 235); return cancelDrag; }],
  ["contents_v1--nav-collapsed", "", async () => { await open("Initech", t.page.contents); await ungroup(); await collapse(); await away(); }],
  ["settings_v1--nav-collapsed", "", async () => { await open(); await ungroup(); await tap(".nav-row", t.page.settings); await collapse(); await away(); }],
  ["settings_v1--default", "?store=backup", async () => { await tap(".nav-row", t.page.settings); await away(); }],
  ["settings_v1--ai-apps", "?packaged", async () => { await tap(".nav-row", t.page.settings); await ev(`document.getElementById("setting-ai-rules").closest(".settings-group").scrollIntoView({ block: "start" })`); await away(); }],
  ["settings_v1--change-open", "?store=backup", async () => { await tap(".nav-row", t.page.settings); await tap("button", t.settings.reminderOption(30)); }],
  ["settings_v1--language-open", "?store=backup", async () => { await tap(".nav-row", t.page.settings); await tap("#setting-language"); }],
  // Each choice turns the whole window at once and leaves the keyboard on the row; «Same as Windows» returns to the run's
  // language.
  ["app--language-switch", "", async () => {
    await tap(".nav-row", t.page.settings);
    const seen = () => ev(`[document.documentElement.lang, document.querySelector(".nav-row[aria-current=page]")?.innerText.trim(), document.activeElement?.id ?? ""].join(" | ")`);
    let system = t.settings.languageSystem;
    for (const target of ["tr", "en-GB", "en-US", "system"]) {
      await tap("#setting-language");
      await tap('[role="menuitemradio"]', target === "system" ? system : ui.LANGUAGE_NAMES[target]);
      await sleep(300);
      ui.setLanguage(target === "system" ? lang : target);
      const want = [ui.text.locale, ui.text.page.settings, "setting-language"].join(" | ");
      system = ui.text.settings.languageSystem;
      const got = await seen();
      say(`  ${target}:`, got);
      if (got !== want) throw new Error(`after choosing ${target} the window shows ${got}, not ${want}`);
    }
    await away();
  }],
  ["settings_v1--launch-failed", "?store=backup&autostart=fail", async () => { await tap(".nav-row", t.page.settings); await tap("#setting-launch"); await away(); }],
  ["settings_v1--launch-blocked", "?store=backup&autostart=blocked", async () => { await tap(".nav-row", t.page.settings); await tap("#setting-launch"); await away(); }],
  ["settings_v1--remove-all", "?store=backup&packaged", async () => { await tap(".nav-row", t.page.settings); await away(); }],
  ["settings_v1--remove-all-confirm", "?store=backup&packaged", async () => { await tap(".nav-row", t.page.settings); await tap("button", t.settings.removeAllButton); }],
  ["settings_v1--import-confirm", "?store=backup", async () => { await tap(".nav-row", t.page.settings); await tap("button", t.settings.import); }],
  ["settings_v1--import-error", "?store=backup&data=bad", async () => { await tap(".nav-row", t.page.settings); await tap("button", t.settings.import); await away(); }],
  ["settings_v1--recovery", "?store=corrupt", async () => { await tap("button", t.store.openSettings); await away(); }],
  ["settings_v1--backup-dialog", "?store=backup", async () => {
    await tap(".nav-row", t.page.settings);
    await tap(".setting-control .button", t.backup.save);
    await retype("ornek-parola-uzun");
    await ev(`document.querySelectorAll("dialog input")[1].focus()`);
    await retype("ornek-parola-uzun");
    await away();
  }],
  ["settings_v1--restore-dialog", "?store=backup", async () => {
    await tap(".nav-row", t.page.settings);
    await tap(".setting-control .button", t.backup.restore);
    await retype("ornek-parola-uzun");
    await away();
  }],
  ["settings_v1--restore-error", "?store=backup", async () => {
    await tap(".nav-row", t.page.settings);
    await tap(".setting-control .button", t.backup.restore);
    await retype("yanlis-parola-123");
    await tap("dialog .button", t.backup.restoreButton);
    await away();
  }],
  ["settings_v1--restore-partial", "?store=backup&backup=partial", async () => {
    await tap(".nav-row", t.page.settings);
    await tap(".setting-control .button", t.backup.restore);
    await retype("ornek-parola-uzun");
    await tap("dialog .button", t.backup.restoreButton);
    await away();
  }],
  ["accounts_v1--backup-reminder", "?store=backup", async () => { await ungroup(); await open("Initech", t.page.accounts); await away(); }],
  ["app--drag-over-badge", "", async () => {
    await open();
    const p = await at(".nav-brand", "Globex");
    const q = await at(".nav-brand", "Initech");
    await dragTo(p, q.x, q.y);
    say("  check:", await ev(`(() => { const r = document.querySelector('.nav-brand[data-brand="initech"]'); const row = r.closest(".nav-brand-row"); const b = r.querySelector(".nav-badge").getBoundingClientRect(); return "badge right " + Math.round(b.right) + ", ⋯ opacity " + getComputedStyle(row.querySelector(".nav-actions")).opacity + ", row background " + getComputedStyle(r).backgroundColor; })()`));
    return cancelDrag;
  }],
  ["contents_v1--empty", "?packages=empty", async () => { await open("Initech", t.page.contents); await away(); }],
  ["contents_v1--error", "?packages=missing", async () => { await open("Initech", t.page.contents); await away(); }],
  ["app--contents-unreadable", "?packages=unreadable", async () => { await open("Initech", t.page.contents); await away(); }],
  ["app--contents-rejected", "", async () => { await open("Initech", t.page.contents); await away(); }],
  ["contents_v1--default", "", async () => { await ungroup(); await open("Initech", t.page.contents); await tap(".share-row-main", "The dog hiding in the corner"); await away(); }],
  // The cells that hold a time have a fixed width. Every minute of the day and every day of a year are written into one of
  // each; the widest stays for the picture and for the layout check.
  ["app--widest-times", "", async () => {
    await ungroup();
    await open("Initech", t.page.contents);
    await tap(".share-row-main", "The dog hiding in the corner");
    await away();
    const widest = (sel, texts) => ev(`(() => {
      const node = [...document.querySelector(${JSON.stringify(sel)}).childNodes].find((n) => n.nodeType === 3);
      const range = document.createRange();
      let best = ["", 0];
      for (const s of ${JSON.stringify(texts)}) {
        node.data = s;
        range.selectNodeContents(node);
        const w = range.getBoundingClientRect().width;
        if (w > best[1]) best = [s, w];
      }
      node.data = best[0];
      return { text: best[0], width: best[1], cell: node.parentElement.getBoundingClientRect().width };
    })()`);
    const minutes = [...Array(24 * 60).keys()];
    const time = await widest(".share-mini-time", minutes.map((m) => t.time(m)));
    const today = parseDate("2026-11-12");
    const minute = minutes.find((m) => t.time(m) === time.text);
    const next = await widest(".content-next", [...Array(367).keys()].map((n) => t.contents.next({ plannedAt: { kind: "at", at: localTime(today, minute) + (n - 1) * DAY }, status: { kind: n <= 1 ? "late" : "upcoming" } }, today)));
    for (const w of [time, next]) say(`  widest: «${w.text}» is ${w.width.toFixed(1)} px in a cell of ${w.cell} px`);
  }],
  // Late posts of earlier days: their day before the time, whole days late, and the Late group's skip.
  ["today_v1--late-days", "?day=2026-11-14", async () => { await away(); }],
  ["app--late-skip-earlier", "?day=2026-11-14", async () => {
    await tap(".share-group-action", t.today.skipEarlier);
    // Late posts of today stay; those of earlier days, and with them the button, go.
    const left = await ev(`document.querySelectorAll(".share-group-action").length`);
    if (left !== 0) throw new Error("the skip button is still there");
    await away();
  }],
  // Marking a post opens the next one still waiting; Alt+Down goes a row on.
  ["app--share-next", "", async () => {
    await open("Initech", t.page.today);
    const first = await ev(`document.querySelector(".share-row-main")?.dataset.share`);
    await tap(".share-row-main");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 });
    await sleep(500);
    const next = await ev(`document.querySelector('[aria-current="true"]')?.dataset.share`);
    if (!next || next === first) throw new Error("after the mark: " + next);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 1 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 1 });
    await sleep(300);
    const back = await ev(`document.querySelector('[aria-current="true"]')?.dataset.share`);
    if (!back || back === next) throw new Error("Alt+Down stayed on " + back);
    await away();
  }],
  ["contents_v1--no-selection", "", async () => { await ungroup(); await open("Initech", t.page.contents); await away(); }],
  ["contents_v1--loading", "?packages=wait", async () => { await ungroup(); await open("Initech", t.page.contents); await away(); }],
  ["app--contents-go-late", "", async () => {
    await ungroup();
    await open("Initech", t.page.contents);
    await tap(".share-row-main", "The dog hiding in the corner");
    await tap("aside.panel button", t.contents.goLate("x"));
    await away();
  }],
  ["app--contents-skip-left", "", async () => {
    await ungroup();
    await open("Initech", t.page.contents);
    await tap(".share-row-main", "The dog hiding in the corner");
    await tap("aside.panel button", t.contents.skipLeft);
    await away();
  }],
  // The sample text-only X thread: its row and card on Approval, then, approved, its share panel on its day.
  ["app--approval-text-only", "?day=2026-11-18", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "The archive opens on Saturdays"); await away(); }],
  ["app--share-text-only", "?day=2026-11-18", async () => {
    await ungroup();
    await open("Initech", t.page.approval);
    await tap(".share-row-main", "The archive opens on Saturdays");
    await tap(".decision-bar .button", t.approval.decision.approve);
    await sleep(800);
    await tap(".nav-row", t.page.today);
    await tap(".share-row-main", "The archive opens on Saturdays");
    await away();
  }],
  ["approval_v1--week", "?packages=weeks", async () => { await ungroup(); await open("Initech", t.page.approval); await away(); }],
  // The week approved in full opens again; a decision by its key moves the card on to the next item still waiting.
  ["approval_v1--unfolded", "?packages=weeks", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".week-label .share-group-action", t.approval.showWeek); await away(); }],
  ["approval_v1--decide-next", "?packages=weeks", async () => {
    await ungroup();
    await open("Initech", t.page.approval);
    await tap(".share-row-main", "The color that faded first");
    await key("h", "KeyH", 72);
    await sleep(800);
    const shown = await ev(`document.querySelector(".approval-row-selected .share-title")?.textContent`);
    if (shown !== "The window bricked up later") throw new Error("after H: " + shown);
    await away();
  }],
  // «The model who never sat» (Fri 20) dragged onto Mon 23, as in `approval/V1 · drag`; its menu's day grid; the drop.
  ["approval_v1--drag", "?packages=weeks", async () => { await toMove(); const [p, q] = await moveRows(); await dragTo(p, q.x, q.y); return cancelDrag; }],
  ["approval_v1--move-day", "?packages=weeks", async () => { await toMove(); const [p] = await moveRows(); await rightClick(p); await tap(".menu-item", t.approval.move.menu); await hover(".move-grid-day", "23"); }],
  ["approval_v1--moved", "?packages=weeks", async () => {
    await toMove();
    const [p, q] = await moveRows();
    await dragTo(p, q.x, q.y);
    await mouse("mouseReleased", q.x, q.y, false);
    await sleep(800);
    const day = await ev(`[...document.querySelectorAll(".share-row")].find((r) => r.querySelector(".share-title")?.textContent === "The model who never sat")?.dataset.moveDay`);
    if (day !== "2026-11-23") throw new Error("not moved: " + day);
    await sleep(200);
    const focused = await ev(`document.activeElement?.closest("[data-move-dir]")?.querySelector(".share-title")?.textContent ?? null`);
    if (focused !== "The model who never sat") throw new Error("focus not on the moved row: " + focused);
    await away();
  }],
  // The toast's Undo puts the content back on Fri 20.
  ["approval_v1--move-undo", "?packages=weeks", async () => {
    await toMove();
    const [p, q] = await moveRows();
    await dragTo(p, q.x, q.y);
    await mouse("mouseReleased", q.x, q.y, false);
    await sleep(800);
    await tap(".toast button", t.approval.move.undo);
    await sleep(800);
    const day = await ev(`[...document.querySelectorAll(".share-row")].find((r) => r.querySelector(".share-title")?.textContent === "The model who never sat")?.dataset.moveDay`);
    if (day !== "2026-11-20") throw new Error("undo: " + day);
    await away();
  }],
  // Escape during a drag drops nothing and opens no card.
  ["approval_v1--drag-cancel", "?packages=weeks", async () => {
    await toMove();
    const [p, q] = await moveRows();
    await dragTo(p, q.x, q.y);
    await cancelDrag();
    await sleep(300);
    const state = await ev(`[[...document.querySelectorAll(".share-row")].find((r) => r.querySelector(".share-title")?.textContent === "The model who never sat")?.dataset.moveDay, document.querySelectorAll(".approval-row-selected, .share-row[data-dragging]").length]`);
    if (state[0] !== "2026-11-20" || state[1] !== 0) throw new Error("cancel: " + JSON.stringify(state));
    await away();
  }],
  // An approved content dropped on Mon 23 has its posts there in the calendar, none left on Thu 19; a pending one has none.
  ["approval_v1--moved-calendar", "?packages=weeks", async () => {
    await toMove();
    const [p, q] = await Promise.all([at(".share-row-main", "Gold leaf over a mistake"), at(".share-row-main", "The window bricked up later")]);
    await dragTo(p, q.x, q.y);
    await mouse("mouseReleased", q.x, q.y, false);
    await sleep(800);
    await tap(".nav-row", t.page.calendar);
    const posts = (d) => ev(`[...document.querySelectorAll('section[aria-label="${t.calendar.day(d)}"] .chip')].filter((c) => c.getAttribute("aria-label").includes("Gold leaf over a mistake")).length`);
    await tap("button", t.calendar.next);
    const off = await posts("2026-11-19");
    await tap("button", t.calendar.next);
    const on = await posts("2026-11-23");
    if (on === 0 || off !== 0) throw new Error(`calendar: ${on} on Mon 23, ${off} on Thu 19`);
    await away();
  }],
  // The same by keyboard: the menu key, into the grid, a week down from the first open day, past the content's own day.
  ["approval_v1--move-keys", "?packages=weeks", async () => {
    await toMove();
    await ev(`[...document.querySelectorAll(".share-row-main")].find((b) => b.querySelector(".share-title")?.textContent === "The model who never sat").focus()`);
    await key("ContextMenu", "ContextMenu", 93);
    await key("ArrowDown", "ArrowDown", 40);
    await key("ArrowRight", "ArrowRight", 39);
    await key("ArrowDown", "ArrowDown", 40);
    await key("ArrowRight", "ArrowRight", 39);
    const label = await ev(`document.activeElement?.getAttribute("aria-label")`);
    if (label !== t.approval.move.day("2026-11-21", false)) throw new Error("grid focus: " + label);
    await enter();
    await sleep(800);
    const day = await ev(`[...document.querySelectorAll(".share-row")].find((r) => r.querySelector(".share-title")?.textContent === "The model who never sat")?.dataset.moveDay`);
    if (day !== "2026-11-21") throw new Error("not moved: " + day);
    await away();
  }],
  ["approval_v1--empty", "?packages=empty", async () => { await ungroup(); await open("Initech", t.page.approval); await away(); }],
  ["approval_v1--loading", "?packages=wait", async () => { await ungroup(); await open("Initech", t.page.approval); await away(); }],
  ["approval_v1--error", "?packages=missing", async () => { await ungroup(); await open("Initech", t.page.approval); await away(); }],
  ["large_v1--all", "?packages=pages", async () => { await large("page-3"); await away(); }],
  ["large_v1--page", "?packages=pages", async () => {
    await large("page-3");
    await tap('[data-file="page-3"]');
    await tap(".note-field");
    await send("Input.insertText", { text: "Is there a sharper photo of the arches?" });
    await tap(".note-compose .button", t.approval.notes.add);
    await away();
  }],
  ["large_v1--steps", "?packages=pages", async () => {
    const focus = () => ev(`document.activeElement.dataset.file ?? document.activeElement.dataset.picture ?? document.activeElement.className`);
    const target = () => ev(`document.querySelector(".note-target-value").innerText`);
    const expect = async (what, is, should) => { if ((await is()) !== should) throw new Error(`${what}: ${await is()}, not ${should}`); };
    const listAt = () => ev(`document.querySelector("main.page").scrollTop`);
    await ungroup();
    await open("Initech", t.page.approval);
    await ev(`document.querySelector("main.page").scrollTo(0, 120)`);
    await tap(".share-row-main", PAGES_POST);
    await tap('[data-picture="page-3"]');
    await expect("opened on", focus, "page-3");
    await key("ArrowDown", "ArrowDown", 40);
    await key("ArrowLeft", "ArrowLeft", 37);
    const reached = await focus();
    // A button needs the key's character too.
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await sleep(200);
    await expect("shown alone", focus, reached);
    await expect("the empty note's place", target, pageName(Number(reached.slice(5))));
    await key("Home", "Home", 36);
    await key("ArrowDown", "ArrowDown", 40);
    await expect("the next page", focus, "page-2");
    await tap(".note-field");
    await send("Input.insertText", { text: "Wait" });
    await tap('[data-file="page-4"]');
    await expect("a typed note's place", target, pageName(2));
    await tap(".note-compose .button", t.approval.notes.add);
    await expect("the next note's place on page 4", target, pageName(4));
    await tap('[data-file="page-2"]');
    await tap(".card-note .button");
    await expect("after deleting the only note", focus, "field note-field");
    await tap(".note-field");
    await send("Input.insertText", { text: "Wait" });
    await tap(".note-compose .button", t.approval.notes.add);
    await tap('[data-file="page-5"]');
    await expect("the next note's place", target, pageName(5));
    await esc();
    await expect("back among all pages", focus, "page-5");
    await expect("the place among all pages", target, t.approval.notes.place({ kind: "content" }));
    if (!(await ev(`document.querySelector('[data-file="page-2"]').getAttribute("aria-label")`)).includes(t.approval.large.notes(1))) throw new Error("page 2 does not say it has a note");
    await esc();
    await expect("back at the list", focus, "page-5");
    if (await ev(`document.querySelector("main.page").hidden`)) throw new Error("the list stayed hidden");
    await expect("the list's place", listAt, 120);
    await esc();
    if (await ev(`!!document.querySelector("aside.panel")`)) throw new Error("the panel stayed open");
    await away();
  }],
  ["large_v1--correct", "?packages=pages", async () => { await large("page-3"); await correctPage("page-3"); await away(); }],
  ["large_v1--correct-all", "?packages=pages", async () => { await large("page-3"); await correctPage("page-3"); await tap('[data-file="page-5"]'); await correctPage("page-5", "The bridge in its second winter."); await esc(); await away(); }],
  ["large_v1--correct-empty", "?packages=pages", async () => { await large("page-3"); await correctPage("page-3"); await ev(`document.querySelector("#page-text").select()`); await key("Backspace", "Backspace", 8); await away(); }],
  ["large_v1--correct-number", "?packages=pages", async () => { await large("page-4"); await correctPage("page-4", "between the two towers"); await away(); }],
  ["large_v1--correct-photo", "?packages=pages", async () => { await large("page-2"); await correctPage("page-2"); await pickPhoto(700, 900); await away(); }],
  ["large_v1--correct-refused", "?packages=pages", async () => { await large("page-2"); await tap('[data-file="page-2"]'); await pickPhoto(700, 900, "image/gif"); await away(); }],
  ["large_v1--correct-steps", "?packages=pages", async () => {
    const same = async (what, is, should) => { if (is !== should) throw new Error(`${what}: ${is}, not ${should}`); };
    const value = (id) => ev(`document.querySelector("#${id}")?.value`);
    const zoom = () => ev(`Number(document.querySelector(".page-zoom").value)`);
    // The middle of the page as it is drawn, as a sum of its colors.
    const look = () => ev(`(() => { const c = document.querySelector(".large-paper canvas"); const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 41) s = (s * 31 + d[i]) % 1e9; return s; })()`);
    const bar = () => ev(`[...document.querySelectorAll(".panel-bar p, .panel-bar span")].map((e) => e.innerText).join(" ")`);
    const closed = () => ev(`document.querySelectorAll('.panel-bar button[aria-disabled="true"]').length`);
    await large("page-3");
    await tap('[data-file="page-3"]');
    const before = await value("page-text");
    await until(`!!document.querySelector(".large-photo")`, "the photo's area");
    await correctPage("page-3");
    const typed = await look();
    if (!(await bar()).includes(t.approval.notes.pending(0, [3]))) throw new Error("the bar: " + (await bar()));

    // The photo follows the pointer, and the keys move and enlarge it.
    const p = await at(".large-photo");
    await dragTo(p, p.x - 60, p.y + 10);
    await mouse("mouseReleased", p.x - 60, p.y + 10, false);
    await sleep(500);
    const dragged = await look();
    if (dragged === typed) throw new Error("dragging did not move the photo");
    await ev(`document.querySelector(".large-photo").focus()`);
    await key("+", "NumpadAdd", 107);
    await key("+", "NumpadAdd", 107);
    await sleep(400);
    if (!((await zoom()) > 1.15)) throw new Error("the photo's size after +: " + (await zoom()));
    const enlarged = await look();
    await key("ArrowLeft", "ArrowLeft", 37);
    await sleep(400);
    await same("the page an arrow key on the photo shows", await ev(`document.querySelector('[data-file][aria-selected="true"], [data-file][aria-current]')?.dataset.file ?? "page-3"`), "page-3");
    if ((await look()) === enlarged) throw new Error("the arrow key did not move the photo");

    // Everything undone, and that undone.
    await tap(".page-fields .button", t.approval.page.revert);
    await same("the text after undoing", await value("page-text"), before);
    await tap(".page-fields .button", t.approval.page.restore);
    await same("the text after taking that back", await value("page-text"), PAGE_TEXT);

    // An empty text closes the decision.
    await ev(`document.querySelector("#page-text").select()`);
    await tap("#page-text");
    await ev(`document.querySelector("#page-text").select()`);
    await key("Backspace", "Backspace", 8);
    await same("closed buttons without a text", await closed(), 3);
    await sleep(400);
    if ((await look()) === enlarged) throw new Error("the page still shows the text");
    if (!(await bar()).includes(t.approval.page.textless([3]))) throw new Error("the bar without a text: " + (await bar()));
    await send("Input.insertText", { text: PAGE_TEXT });
    await sleep(600);
    await same("closed buttons with a text", await closed(), 0);

    // Another kind has other fields; what was written stays.
    await ev(`(() => { const s = document.querySelector("#page-kind"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "text"); s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await sleep(500);
    await same("the credit of a page of text", await value("page-credit"), undefined);
    await same("the text of a page of text", await value("page-text"), PAGE_TEXT);

    // A second page with the designer's own photo, then the decision.
    await tap('[data-file="page-2"]');
    await pickPhoto(1600, 2000);
    await same("the credit of another photo", await value("page-credit"), "");
    await sleep(600);
    await tap(".panel-bar button", t.approval.decision.approve);
    await until(`!document.querySelector(".page-large")`, "the approval");
    await sleep(500);
    await tap(".share-row-main", PAGES_POST);
    await same("the files as they were saved", await ev(`[...document.querySelectorAll("[data-picture] img")].slice(0, 6).map((i) => i.src.startsWith("blob:")).join()`), "false,true,true,false,false,false");
    await tap('[data-picture="page-3"]');
    await tap('[data-file="page-3"]');
    await same("the fields after a decision", await value("page-text"), undefined);
    await away();
  }],
  // Closing the panel or deciding from the large view leads to the list's row, not to a list still hidden.
  ["large_v1--leave", "?packages=pages", async () => {
    const row = () => ev(`document.activeElement.querySelector(".share-title")?.textContent ?? document.activeElement.className`);
    await large("page-3");
    await tap(`[aria-label="${t.panel.close}"]`);
    if ((await row()) !== PAGES_POST) throw new Error("after closing: " + (await row()));
    await tap(".share-row-main", PAGES_POST);
    await tap('[data-picture="page-2"]');
    await tap('[data-file="page-2"]');
    await key("h", "KeyH", 72);
    await sleep(800);
    if ((await row()) !== "The color that faded first") throw new Error("after H: " + (await row()));
    if (await ev(`!!document.querySelector(".page-large")`)) throw new Error("the large view stayed open");
    await away();
  }],
  ["large_v1--one", "?packages=pages&count=1&drawn=no", async () => { await large("page-1"); await away(); }],
  ["large_v1--two", "?packages=pages&count=2&shape=wide", async () => { await large("page-1"); await away(); }],
  ["large_v1--ten", "?packages=pages&count=10", async () => { await large("page-1"); await ev(`document.querySelector(".page-large").scrollTo(0, 9999)`); await sleep(300); await away(); }],
  ["large_v1--twenty", "?packages=pages&count=20&shape=reel", async () => { 
    await large("page-20");
    const seen = await ev(`(() => { const r = document.activeElement.getBoundingClientRect(); return r.top < innerHeight - 100 && r.bottom > 100; })()`);
    if (!seen) throw new Error("page 20 is out of sight");
    await away();
  }],
  ["large_v1--mixed", "?packages=pages&count=10&shape=mixed&drawn=no", async () => { await large("page-2"); await away(); }],
  ["large_v1--wide-page", "?packages=pages&count=20&shape=mixed", async () => { await large("page-2"); await tap('[data-file="page-2"]'); await away(); }],
  ["approval_v1--card", "?packages=card", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await away(); }],
  ["approval_v1--card-risk", "?packages=card-risk", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await away(); }],
  ["approval_v1--card-carousel", "?packages=card-carousel", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Posters from two cities, 1949-1972"); await away(); }],
  // The decision bar under the card: undecided, reading the files (the fake shell's fourth hash never answers), a failed write, a decision given.
  // `approval/V1 · preview-x`, `· preview-instagram`, `· card-threads`, `· card-facebook`, `· card-bluesky`: one card on five
  // platforms, scrolled to each section, with its approximate preview.
  ...["preview-x", "preview-instagram", "card-threads", "card-facebook", "card-bluesky"].map((p, i) => [
    `approval_v1--${p}`,
    "?packages=card-five",
    async () => {
      await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Posters from two cities, 1949-1972");
      await ev(`(() => { const c = document.querySelector(".panel-content"); c.scrollTop += document.querySelectorAll("aside.panel .card-section-head")[${i}].getBoundingClientRect().top - c.getBoundingClientRect().top - 24; })()`);
      await away();
    },
  ]),
  // `approval/V1 · card · over`, `· credit-missing`: the card as it opens; `· ratio`: scrolled to the Instagram pages.
  ["approval_v1--card-over", "?packages=card-over", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await away(); }],
  ["approval_v1--card-credit-missing", "?packages=card-credit-missing", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await away(); }],
  [
    "approval_v1--card-ratio",
    "?packages=card-ratio",
    async () => {
      await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city");
      await ev(`(() => { const c = document.querySelector(".panel-content"); c.scrollTop += document.querySelectorAll("aside.panel .card-section-head")[1].getBoundingClientRect().top - c.getBoundingClientRect().top - 24; })()`);
      await away();
    },
  ],
  // Cropping: the sample carousel's square page 2 under a 4:5 first page gets «Crop page 2»; the window's frame keeps
  // the first page's shape, moved once with an arrow key; after «Save» the page shows cropped and the warning is gone.
  ["app--crop-button", "", async () => { await cropCard(); await away(); }],
  ["app--crop-dialog", "", async () => { await cropCard(); await cropOpen(); await key("ArrowRight", "ArrowRight", 39); }],
  ["app--crop-saved", "", async () => {
    await cropCard(); await cropOpen();
    await tap(".dialog button", t.approval.card.crop.save);
    await until(`!document.querySelector(".crop-stage") && !!document.querySelector(".card-cropped")`, "the crop to be saved");
    await ev(`document.querySelector("aside.panel .card-cropped").scrollIntoView({ block: "center" })`);
    await away();
  }],
  // The page's file changed while the window was open: no crop is kept for a picture nobody saw.
  ["app--crop-changed", "?crop=changed", async () => {
    await cropCard(); await cropOpen();
    await tap(".dialog button", t.approval.card.crop.save);
    await until(`(document.querySelector(".toast")?.innerText ?? "").includes(${JSON.stringify(t.toast.fileChanged)})`, "the message about the changed page");
    await until(`document.querySelector(".dialog").innerText.includes(${JSON.stringify(t.approval.card.crop.failed)})`, "the window to say the crop was not saved");
  }],
  // Opened again, the window starts at the saved crop and offers to remove it.
  ["app--crop-remove", "", async () => {
    await cropCard(); await cropOpen();
    await tap(".dialog button", t.approval.card.crop.save);
    await until(`!document.querySelector(".crop-stage")`, "the crop to be saved");
    await cropOpen();
    // Back in the window the content is read again: the frame stays where it was moved.
    const at = () => ev(`document.querySelector(".crop-frame").style.left`);
    const saved = await at();
    await key("ArrowRight", "ArrowRight", 39);
    const moved = await at();
    await ev(`window.dispatchEvent(new Event("focus"))`);
    await sleep(1000);
    if (moved === saved || (await at()) !== moved) throw new Error(`the crop frame went from ${moved} to ${await at()} (saved ${saved})`);
  }],
  // Approved on its day, the Instagram post lists the cropped page with its crop and a button that shows its file.
  ["app--crop-share", "?day=2026-11-16&store=post-time", async () => {
    await cropCard(); await cropOpen();
    await tap(".dialog button", t.approval.card.crop.save);
    await until(`!document.querySelector(".crop-stage")`, "the crop to be saved");
    await tap(".panel-bar button", t.approval.decision.approve);
    await until(`!document.querySelector(".panel-bar button[aria-disabled]")`, "the approval to be written");
    await tap(".nav-row", t.page.today);
    await until(`[...document.querySelectorAll(".share-row-main")].some((x) => x.innerText.includes("Two paintings of the same coast") && x.innerText.includes("Instagram"))`, "the post's row");
    await ev(`[...document.querySelectorAll(".share-row-main")].find((x) => x.innerText.includes("Two paintings of the same coast") && x.innerText.includes("Instagram")).click()`);
    await sleep(300);
    const row = `[...document.querySelectorAll("aside.panel .share-item")].find((r) => r.innerText.includes(${JSON.stringify(t.share.cropped)}))`;
    await until(`!!${row}`, "the cropped page's row");
    await ev(`${row}.scrollIntoView({ block: "center" })`);
    await ev(`${row}.querySelector("button").click()`);
    await sleep(200);
    const revealed = await ev(`window.postbellCrops.revealed ?? "none"`);
    if (!/^[0-9a-f]{16}[.]png$/.test(revealed)) throw new Error(`«${t.share.reveal}» showed ${revealed}, not the crop`);
    say("  revealed:", revealed);
    // The post's own button has the shell check every file of the carousel, not the first alone.
    await tap("aside.panel .share-actions button", t.share.revealMany);
    await sleep(200);
    const shown = await ev(`window.postbellRevealed ?? []`);
    if (shown.length < 2) throw new Error("only " + JSON.stringify(shown) + " was checked before the folder opened");
    say("  checked:", shown.length, "files");
    await away();
  }],
  ["approval_v1--decision", "?packages=card", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await away(); }],
  ["approval_v1--decision-busy", "?packages=card-carousel&decision=busy", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Posters from two cities, 1949-1972"); await tap(".panel-bar button", t.approval.decision.approve); await away(); }],
  ["approval_v1--decision-write-error", "?packages=card&decision=write-error", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await tap(".panel-bar button", t.approval.decision.approve); await away(); }],
  // Notes: one on a work's picture and one on X's post, written with the next decision; the target menu open upward.
  ["approval_v1--note-anchored", "?packages=card", async () => {
    await ungroup();
    await open("Initech", t.page.approval);
    await tap(".share-row-main", "Paper collages from one city");
    await addNote(t.approval.notes.place({ kind: "work", n: 2 }), "Kırpma sağ kenardaki bileti kesiyor.");
    await addNote(t.approval.notes.place({ kind: "text", platform: "x" }), "Son yarım cümle kalksın.");
    await away();
  }],
  ["approval_v1--note-target-menu", "?packages=card", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await tap(".note-target"); await away(); }],
  ["approval_v1--skip-platform", "?packages=card", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await tap(".card-section-head .button", t.approval.skip.skip("x")); await away(); }],
  // «Karar geçmişi» at the card's end: approve, undo, «Değişsin» with two notes, approve on a changed package.
  ["approval_v1--history", "?packages=card-history", async () => {
    await ungroup();
    await open("Initech", t.page.approval);
    await tap(".share-row-main", "Paper collages from one city");
    await ev(`(() => { let e = document.querySelector(".card-history"); while (e && e.scrollHeight <= e.clientHeight) e = e.parentElement; e.scrollTop = e.scrollHeight; })()`);
    await away();
  }],
  // Changed since the approval: the yellow block, «Dosya değişti», the changed words and the approved text, «Yeniden onayla».
  ["approval_v1--changed", "?packages=card-changed", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await away(); }],
  ["approval_v1--changed-revision", "?packages=card-changed-revision", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await away(); }],
  ["app--approval-decided", "?packages=card", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await tap(".panel-bar button", t.approval.decision.approve); await away(); }],
  ["calendar_v1--week", "", async () => { await ungroup(); await open("Initech", t.page.calendar); await away(); }],
  ["calendar_v1--empty", "", async () => { await ungroup(); await open("Initech", t.page.calendar); await tap(".calendar-nav .button", "›"); await away(); }],
  // A content with X, Instagram, Threads, Facebook and Bluesky entries, approved here, on its day next week.
  ["calendar_v1--five-platforms", "", async () => {
    await ungroup();
    await open("Initech", t.page.approval);
    await tap(".share-row-main", "The same coast on five platforms");
    await tap(".panel-bar button", t.approval.decision.approve);
    await tap(".nav-row", t.page.calendar);
    await tap(".calendar-nav .button", "›");
    await away();
  }],
  ["calendar_v1--selected", "", async () => {
    await ungroup();
    await open("Initech", t.page.calendar);
    await tap(".chip-late");
    await away();
    say("  check:", await ev(`(() => { const w = [...document.querySelectorAll(".calendar-column")].map((c) => c.getBoundingClientRect().width.toFixed(1)); const over = [...document.querySelectorAll(".chip, .chip *, .calendar-day")].filter((e) => e.scrollWidth > e.clientWidth + 1).length; return "columns " + [...new Set(w)].join("/") + " x" + w.length + ", overflowing " + over; })()`));
  }],
  ["calendar_v1--loading", "?packages=wait", async () => { await ungroup(); await open("Initech", t.page.calendar); await away(); }],
  ["calendar_v1--error", "?packages=missing", async () => { await ungroup(); await open("Initech", t.page.calendar); await away(); }],
  ["calendar_v1--unscheduled", "", async () => { await ungroup(); await open(); await clearTime("Pinterest"); await tap(".nav-row", t.page.calendar); await away(); }],
  ["app--calendar-finished-compact", "", async () => {
    await ungroup();
    await open("Initech", t.page.calendar);
    await tap(".chip-late");
    await tap("aside.panel button", t.share.mark);
    await away();
    const word = await ev(`document.querySelector(".chip-finished .chip-status")?.innerText`);
    if (word !== t.calendar.status.done) throw new Error("finished card: " + word);
  }],
  ["app--calendar-finished", "", async () => {
    await ungroup();
    await open("Initech", t.page.calendar);
    await tap(".chip-late");
    await tap("aside.panel button", t.share.mark);
    await esc();
    await away();
    say("  check:", await ev(`document.querySelector(".page-summary").innerText + " | finished cards " + document.querySelectorAll(".chip-finished").length`));
  }],
  // A post moves to another day, never to a past one, and one already shared stays where it is.
  ["app--calendar-drag", "?packages=weeks", async () => {
    await ungroup();
    await open("Initech", t.page.calendar);
    const { posts, drop, expect } = calendarDrag;
    const [blue, painter] = ["A blue that cost more than gold", "The painter who signed twice"];
    await drop("2026-11-13", blue, "2026-11-11");
    await expect("dropped on a past day", blue, { "2026-11-11": 0, "2026-11-13": 1 });
    await drop("2026-11-13", blue, "2026-11-15");
    await expect("dropped on Sunday", blue, { "2026-11-13": 0, "2026-11-15": 1 });
    if ((await posts("2026-11-12", painter)) !== 1) throw new Error("the sample has no post on 2026-11-12");
    await tap('[data-move-day="2026-11-12"] .chip', painter);
    await tap("aside.panel button", t.share.mark);
    await esc();
    await drop("2026-11-12", painter, "2026-11-15");
    await expect("already shared", painter, { "2026-11-12": 1, "2026-11-15": 0 });
    await away();
  }],
  // A version 1 package has no decision file to hold a new day, so its card is not dragged and no error shows.
  ["app--calendar-drag-old", "", async () => {
    await ungroup();
    await open("Initech", t.page.calendar);
    const { posts, drop, expect } = calendarDrag;
    const sky = "Why this sky is green";
    const n = await posts("2026-11-13", sky);
    if (n === 0) throw new Error("the sample has no post on 2026-11-13");
    await drop("2026-11-13", sky, "2026-11-15");
    await expect("a version 1 package", sky, { "2026-11-13": n, "2026-11-15": 0 });
    if (await ev(`!!document.querySelector(".toast")`)) throw new Error("a message shows after dragging a version 1 package");
    await away();
  }],
  ["app--calendar-keys", "", async () => {
    await ungroup();
    await open("Initech", t.page.calendar);
    await ev(`document.querySelector(".chip-late").focus()`);
    await keyboard();
    const order = [];
    for (const [k, c, n] of [["ArrowDown", "ArrowDown", 40], ["ArrowRight", "ArrowRight", 39], ["ArrowUp", "ArrowUp", 38], ["ArrowLeft", "ArrowLeft", 37], ["ArrowLeft", "ArrowLeft", 37]]) {
      await key(k, c, n);
      order.push(k + " → " + (await ev(`document.activeElement.dataset.day + "/" + document.activeElement.dataset.index`)));
    }
    say("  keys:", order.join(", "));
    // A button activates on the key's text, so Enter is sent with it.
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await sleep(300);
    say("  enter:", await ev(`document.querySelector("aside.panel h2")?.innerText ?? "no panel"`));
  }],
  ["history_v1--default", "?store=history", async () => { await tap(".nav-row", t.page.history); await away(); }],
  // The ⋯ of a shared row with a post link: «Open post», then «Mark as don't repost».
  ["history_v1--row-menu", "?store=history", async () => {
    await tap(".nav-row", t.page.history);
    await away();
    await hover(".share-row-main", "The dog hiding in the corner");
    await tap(".history-row-more button");
    const items = await ev(`[...document.querySelectorAll('[role="menuitem"]')].map((e) => e.innerText.trim())`);
    if (JSON.stringify(items) !== JSON.stringify([t.history.openPost, t.history.noRepost])) throw new Error("menu: " + JSON.stringify(items));
  }],
  // Marked: the red tag shows, Undo waits, and the menu offers to remove the mark; the menu key opens it.
  ["history_v1--no-repost", "?store=history", async () => {
    await tap(".nav-row", t.page.history);
    await away();
    await hover(".share-row-main", "The dog hiding in the corner");
    await tap(".history-row-more button");
    await tap('[role="menuitem"]', t.history.noRepost);
    await sleep(300);
    const state = await ev(`(() => { const r = document.querySelector('.history-row[data-share$="/instagram-reels"]'); return [r.querySelector(".tag")?.innerText.trim(), r.querySelector("[data-undo]").disabled]; })()`);
    if (state[0] !== t.history.tag || state[1] !== false) throw new Error("marked: " + JSON.stringify(state));
    await ev(`document.querySelector('.history-row[data-share$="/instagram-reels"] .share-undo').focus()`);
    await key("ContextMenu", "ContextMenu", 93);
    const items = await ev(`[...document.querySelectorAll('[role="menuitem"]')].map((e) => e.innerText.trim())`);
    if (!items.includes(t.history.clearMark)) throw new Error("menu key: " + JSON.stringify(items));
    await esc();
    await rightClick(await at(".share-row-main", "The dog hiding in the corner"));
    const right = await ev(`document.querySelectorAll('[role="menuitem"]').length`);
    if (right !== 2) throw new Error("right click: " + right);
    await esc();
    await away();
  }],
  // «Post ↗» hands the stored link to the shell.
  ["app--history-post", "?store=history", async () => {
    await tap(".nav-row", t.page.history);
    await away();
    await tap(".history-post button");
    const opened = await ev(`JSON.stringify(window.postbellPost ?? null)`);
    if (opened !== JSON.stringify({ platform: "instagram-reels", url: "https://www.instagram.com/reel/ABC123/" })) throw new Error("opened: " + opened);
  }],
  ["history_v1--empty", "", async () => { await tap(".nav-row", t.page.history); await away(); }],
  ["history_v1--loading", "?store=history&packages=wait", async () => { await tap(".nav-row", t.page.history); await away(); }],
  ["history_v1--error", "?store=corrupt", async () => { await tap(".nav-row", t.page.history); await away(); }],
  ["history_v1--filter-open", "?store=history", async () => { await tap(".nav-row", t.page.history); await tap(".history-filter"); }],
  ["history_v1--search", "?store=history", async () => { await tap(".nav-row", t.page.history); await ev(`document.querySelector("#history-search").focus()`); await retype("globex"); }],
  ["board_v1", "?board=sample", async () => { await tap(".nav-row", t.page.board); await away(); }],
  ["board_v1--empty", "", async () => { await tap(".nav-row", t.page.board); await away(); }],
  ["board_v1--request-menu", "?board=sample", async () => {
    await tap(".nav-row", t.page.board);
    await away();
    await rightClick(await at(".board-card", "Ask followers which network to add next"));
  }],
  // «Request a post» puts the request on the clipboard and only then marks the card in the board file.
  ["app--board-request", "?board=sample", async () => {
    await tap(".nav-row", t.page.board);
    await away();
    await rightClick(await at(".board-card", "Teaser: the bell icon drawn by hand, 3 frames"));
    await tap('[role="menuitem"]', t.board.request);
    await sleep(700);
    const asked = await ev(`JSON.stringify(JSON.parse(window.postbellBoards.general.text).cards.find((c) => c.id === "c-1").post ?? null)`);
    const pasted = await ev(`navigator.clipboard.readText()`);
    say("  clipboard:", pasted);
    if (asked !== JSON.stringify({ state: "requested" }) || !pasted.includes('"item": "c-1"')) throw new Error(`request: ${asked}`);
  }],
  // «In Approval» on Week 1 opens the post an AI app wrote from it.
  ["app--board-in-approval", "?board=sample", async () => {
    await tap(".nav-row", t.page.board);
    await away();
    await tap(".board-post-link");
    const shown = await ev(`(document.querySelector(".crumbs")?.innerText ?? "") + " | " + (document.querySelector("aside.panel")?.innerText.slice(0, 120) ?? "no panel")`);
    say("  opened:", shown);
    if (!shown.includes(t.page.approval) || shown.includes("no panel")) throw new Error("not opened");
  }],
  ["history_v1--search-none", "?store=history", async () => { await tap(".nav-row", t.page.history); await ev(`document.querySelector("#history-search").focus()`); await retype("zzz"); }],
  ["app--history-skipped", "?store=history", async () => {
    await tap(".nav-row", t.page.history);
    await tap(".history-filter");
    await tap('[role="menuitemradio"]', t.history.filters.skipped);
    await away();
  }],
  ["app--history-tip", "?store=history", async () => {
    await tap(".nav-row", t.page.history);
    await away();
    await hover(".share-row-main", "The dog hiding in the corner");
    await sleep(900);
    say("  tip:", await ev(`document.querySelector(".tip")?.innerText ?? "no tip"`));
  }],
  ["history_v1--gone", "?store=history", async () => {
    await tap(".nav-row", t.page.history);
    await away();
    await hover(".share-row-main", "initech-2026-11-11-old-letter");
    await sleep(900);
    say("  gone:", await ev(`document.querySelectorAll(".history-gone").length + " gone, " + document.querySelectorAll("[data-undo]").length + " can be undone | " + (document.querySelector(".tip")?.innerText ?? "no tip")`));
  }],
  // Five opens of Geçmiş with 5,000 records: click to the first painted frame with the first page in place (budget 200 ms).
  ["app--history-5000", "?store=many", async () => {
    await tap(".nav-row", t.page.home);
    const runs = [];
    for (let i = 0; i < 5; i++) {
      runs.push(
        await ev(`new Promise((done) => {
          const go = [...document.querySelectorAll(".nav-row")].find((e) => e.innerText.trim() === ${JSON.stringify(t.page.history)});
          const t0 = performance.now();
          go.click();
          const wait = () => (document.querySelector(".history-more") ? requestAnimationFrame(() => setTimeout(() => done(Math.round(performance.now() - t0)))) : requestAnimationFrame(wait));
          wait();
        })`),
      );
      await tap(".nav-row", t.page.home);
      await sleep(300);
    }
    await tap(".nav-row", t.page.history);
    await away();
    await ev(`document.querySelector(".history-more").scrollIntoView({ block: "center" })`);
    await tap(".history-more .button");
    say("  after more:", await ev(`document.querySelectorAll("[data-undo]").length + " | " + (document.querySelector(".history-more")?.innerText ?? "no more")`));
    say("  open ms:", runs.join(", "), "| rows", await ev(`document.querySelectorAll("[data-undo]").length`), "|", await ev(`document.querySelector(".history-more").innerText`));
  }],
  ["app--history-undo", "?store=history", async () => {
    await tap(".nav-row", t.page.history);
    await ev(`document.querySelector('[data-undo="initech/initech-2026-11-12-hidden-dog/instagram-reels"]').focus()`);
    await keyboard();
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await sleep(300);
    say("  after undo:", await ev(`document.querySelector(".page-summary").innerText + " | focus " + (document.activeElement.dataset.undo ?? document.activeElement.tagName)`));
    await open();
    await away();
    say("  today:", await ev(`[...document.querySelectorAll(".share-group")].map((g) => g.querySelector(".share-group-label").innerText.replace(/\\s+/g, " ") + ": " + [...g.querySelectorAll(".share-platform")].map((p) => p.innerText).join(", ")).join(" | ")`));
  }],
  ["brand-new_v1--default", "", async () => { await tap(".nav-row", t.page.brandNew); await away(); }],
  ["app--brand-new-sticker", "", async () => {
    await tap(".nav-row", t.page.brandNew);
    const tiles = () => ev(`[...document.querySelectorAll("button.tile")].map((b) => b.getAttribute("aria-label") + "=" + b.getAttribute("aria-pressed"))`);
    const [first, second] = await tiles();
    if (!first?.endsWith("=true") || !second?.endsWith("=false")) throw new Error(`the first free sticker is not the picked one: ${first}, ${second}`);
    await tap("button.tile[aria-pressed=false]");
    const after = await tiles();
    if (after[0] !== first.replace("true", "false") || after[1] !== second.replace("false", "true")) throw new Error(`the second sticker was not picked: ${after}`);
    await away();
  }],
  ["brand-settings_v1--default", "", async () => { await settings(); await away(); }],
  ["look_v1--default", "", async () => { await look(); await away(); }],
  ["look_v1--poster", "", async () => { await look(); await tap(".look-choice", t.look.looks.poster); await sleep(600); await away(); }],
  ["look_v1--book", "", async () => { await look(); await tap(".look-choice", t.look.looks.book); await sleep(600); await away(); }],
  ["look_v1--hard-to-read", "", async () => { await look(); await colorField(t.look.colors.ink, "#5a5f5c"); await away(); }],
  ["look_v1--fonts", "", async () => { await look(); await tap("#look-font"); await away(); }],
  ["look_v1--replaced", "", async () => {
    await look();
    await pickFrom("look-size", "3:4");
    await pickFrom("look-placement", t.look.placements.edge);
    await tap(".look-choice", t.look.looks.book);
    await sleep(600);
    const shows = async (what, ...parts) => { const now = await ev(`document.querySelector("#look-placement").innerText + " | " + document.querySelector("#look-size").innerText + " | " + document.querySelector(".look-choice[aria-checked=true]").innerText`); for (const p of parts) if (!now.includes(p)) throw new Error(`${what}: «${p}» is not in «${now}»`); };
    await shows("after another look", "3:4", t.look.looks.book);
    await tap("button", t.toast.undo);
    await sleep(600);
    await shows("after undo", "3:4", t.look.placements.edge, t.look.looks.photo);
    await away();
  }],
  ["look_v1--font-missing", "?look=gone-font", async () => { await look(); await ev(`document.querySelector("#look-font").scrollIntoView({ block: "center" })`); await away(); }],
  ["look_v1--logo", "", async () => {
    await look();
    await tap(".look-choice", t.look.looks.book);
    await ev(`(async () => {
      const c = new OffscreenCanvas(600, 200);
      const g = c.getContext("2d");
      g.font = "700 150px Inter"; g.fillStyle = "#2b453b"; g.textBaseline = "middle"; g.fillText("Initech", 0, 100);
      const dt = new DataTransfer();
      dt.items.add(new File([await c.convertToBlob()], "logo.png", { type: "image/png" }));
      const input = document.querySelector(".look input[type=file]");
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await sleep(800); await away();
  }],
  ["look_v1--logo-svg", "", async () => {
    await look();
    await ev(`(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><rect width="300" height="100" fill="tomato"/></svg>'], "logo.svg", { type: "image/svg+xml" }));
      const input = document.querySelector('.look input[type="file"]');
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      // Another look, chosen while the logo is still being saved, has to stay.
      document.querySelectorAll(".look-choice")[1].click();
    })()`);
    await until(`!!document.querySelector(".look input[type=file]")?.closest(".setting-row")?.innerText.includes(${JSON.stringify(t.look.logoRemove)})`, "the logo to be kept");
    await until(`document.querySelector(".look-choice[aria-checked=true]").innerText.includes(${JSON.stringify(t.look.looks.poster)})`, "the look chosen meanwhile");
    await away();
  }],
  ["look_v1--logo-refused", "", async () => {
    await look();
    await ev(`(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(["not a picture"], "logo.png", { type: "image/png" }));
      const input = document.querySelector(".look input[type=file]");
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      document.querySelector(".look .settings-group").lastElementChild.scrollIntoView({ block: "center" });
    })()`);
    await sleep(500); await away();
  }],
  ["look_v1--logo-missing", "?look=gone-logo", async () => { await look(); await ev(`document.querySelector(".look .settings-group").lastElementChild.scrollIntoView({ block: "center" })`); await away(); }],
  ["repeat_v1--panel", "?store=repeat", async () => { await open(); await ungroup(); await tap(".share-row-main"); await away(); }],
  ["repeat_v1--card", "?store=repeat", async () => { await ungroup(); await open("Initech", t.page.approval); await row("The same coast on five platforms"); await away(); }],
  // Another brand's account and characters that do not show, on the card and in the share panel.
  ["warnings_v1--card", "?packages=card&store=foreign", async () => { await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city"); await away(); }],
  ["warnings_v1--text", "?packages=card&store=foreign", async () => {
    await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city");
    await ev(`document.querySelector(".post-hidden").scrollIntoView({ block: "center" })`); await away();
  }],
  ["warnings_v1--panel", "?store=foreign", async () => { await open(); await ungroup(); await tap(".share-row-main"); await away(); }],
  // An AI app rewrites the post while its card is open: the card says so, and a press right after it approves nothing.
  ["warnings_v1--changed", "?packages=card", async () => {
    await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city");
    await ev(`window.fakeRewrite = true; window.dispatchEvent(new Event("focus"))`);
    await until(`document.querySelector(".card-change") !== null`, "the change to show");
    await key("a", "KeyA", 65);
    await sleep(300);
    if (await ev(`document.querySelector(".decision-decided") !== null`)) throw new Error("a press right after the change approved the post");
    await away();
  }],
  // An AI app draws pages 3 and 5 anew while the designer writes on page 3: the pages are named and marked, and the words stay.
  ["warnings_v1--pages-changed", "?packages=pages", async () => {
    await large("page-3"); await correctPage("page-3");
    await ev(`window.fakeRewrite = true; window.dispatchEvent(new Event("focus"))`);
    await until(`document.querySelector(".toast")?.textContent.includes(${JSON.stringify(t.approval.page.lost([3]))})`, "the page to be named");
    const said = await ev(`document.querySelector(".decision-bar .card-changed").textContent`);
    if (said !== t.approval.changed.whileOpen([3, 5].map((n) => ({ kind: "file", name: { role: "page", n, part: null } })), false)) throw new Error("the bar says: " + said);
    const marked = await ev(`[...document.querySelectorAll(".large-small")].filter((b) => b.title.includes(${JSON.stringify(t.approval.changed.title("opened"))})).map((b) => b.dataset.file).join()`);
    if (marked !== "page-3,page-5") throw new Error("marked: " + marked);
    if ((await ev(`document.querySelector("aside.panel .card-field .share-caption").textContent`)) !== PAGE_TEXT) throw new Error("the words are gone");
    // Out of the field, the next letter typed could be a decision's key.
    if ((await ev(`document.activeElement.id`)) !== "page-text") throw new Error("the cursor left the text");
    await away();
  }],
  // An AI app replaces the pages with plain images: the first approval is refused, and the words stay on the card.
  ["warnings_v1--pages-gone", "?packages=pages", async () => {
    await large("page-3"); await correctPage("page-3"); await esc(); await esc();
    await ev(`window.fakeRewrite = "files"; window.dispatchEvent(new Event("focus"))`);
    await until(`document.querySelector(".decision-bar .card-changed") !== null`, "the change to show");
    await sleep(1100);
    await tap(".panel-bar button", t.approval.decision.approve);
    await until(`[...document.querySelectorAll("aside.panel .page-soft")].some((p) => p.textContent === ${JSON.stringify(t.approval.page.lostText(3))})`, "the words to stay");
    if (await ev(`document.querySelector(".decision-decided") !== null`)) throw new Error("approved without a second look");
    await away();
  }],
  // The same on the card, where the page's picture is small.
  ["warnings_v1--pages-changed-all", "?packages=pages", async () => {
    await large("page-3"); await correctPage("page-3"); await esc();
    await ev(`window.fakeRewrite = true; window.dispatchEvent(new Event("focus"))`);
    await until(`document.querySelector(".decision-bar .card-changed") !== null`, "the change to show");
    await sleep(5500); await away();
  }],
  // Skipping a platform writes Postbell's own file, which is no change of the post: the approval pressed right after it counts.
  ["warnings_v1--skip-approve", "?packages=card", async () => {
    await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city");
    await tap(".card-section-head .button", t.approval.skip.skip("x"));
    await until(`[...document.querySelectorAll(".card-section-head .button")].every((b) => b.textContent !== ${JSON.stringify(t.approval.skip.skip("x"))})`, "the platform to be skipped");
    await key("a", "KeyA", 65);
    await until(`document.querySelector(".toast") !== null`, "the approval to be written");
    await away();
  }],
  ["warnings_v1--changed-approve", "?packages=card", async () => {
    await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", "Paper collages from one city");
    await ev(`window.fakeRewrite = true; window.dispatchEvent(new Event("focus"))`);
    await until(`document.querySelector(".card-change") !== null`, "the change to show");
    await sleep(1100);
    await tap(".panel-bar button", t.approval.decision.approve);
    // The next post's card opens, without the change of this one.
    await until(`document.querySelector(".toast") !== null && document.querySelector(".card-change") === null`, "the approval to be written");
    await away();
  }],
  // The browser profile an account opens in: its form, its details, the share panel, and one the browser no longer has.
  ["browser_v1--form", "?store=browser", async () => {
    await ungroup(); await open("Initech", t.page.accounts); await tap(".account-row-main", "X");
    await tap("aside.panel button", t.accounts.editDetails); await pick(t.accounts.fieldOpensIn, "brave/Profile 1"); await away();
  }],
  ["browser_v1--detail", "?store=browser", async () => { await ungroup(); await open("Initech", t.page.accounts); await tap(".account-row-main", "X"); await away(); }],
  ["browser_v1--share", "?store=browser", async () => {
    await open(); await ungroup(); await tap(".share-row-main", "X"); await tap("aside.panel .share-step button", t.share.open("@initech", "x")); await away();
    const to = await ev(`JSON.stringify(window.postbellOpened?.opensIn ?? null)`);
    if (to !== '{"browser":"brave","profile":"Default"}') throw new Error(`the share page opened in ${to}`);
  }],
  ["browser_v1--missing", "?store=browser", async () => {
    await open(); await ungroup(); await tap(".share-row-main", "Instagram"); await tap("aside.panel .share-step button", t.share.open("@initech", "instagram-reels")); await away();
  }],
  ["browser_v1--missing-form", "?store=browser", async () => {
    await open(); await ungroup(); await tap(".share-row-main", "Instagram"); await tap("aside.panel .share-step button", t.share.open("@initech", "instagram-reels"));
    await tap(".toast button", t.accounts.editDetails); await away();
  }],
  // A post given to its platform's own scheduler: offered while its time is ahead, then tagged, then changed here.
  ["schedule_v1--panel", "", async () => { await open(); await ungroup(); await row("TikTok"); await ev(`document.querySelector("aside.panel .share-step:last-of-type").scrollIntoView({ block: "end" })`); await away(); }],
  ["schedule_v1--asking", "", async () => {
    await open(); await ungroup(); await row("TikTok");
    await tap("aside.panel .share-step button", t.share.open("@initech", "tiktok"));
    await ev(`window.dispatchEvent(new Event("focus"))`);
    await until(`document.querySelector(".share-question") !== null`, "the question");
    await ev(`document.querySelector(".share-question").scrollIntoView({ block: "center" })`); await away();
  }],
  ["schedule_v1--marked", "", async () => { await open(); await ungroup(); await row("TikTok"); await tap("aside.panel button", t.share.markScheduled); await away(); }],
  ["schedule_v1--scheduled", "", async () => {
    await open(); await ungroup(); await row("TikTok"); await tap("aside.panel button", t.share.markScheduled);
    await row("TikTok"); await until(`document.querySelector(".toast") === null`, "the toast to leave"); await away();
  }],
  ["schedule_v1--moved", "?store=scheduled", async () => { await open(); await ungroup(); await row("TikTok"); await away(); }],
  ["schedule_v1--edited", "?store=scheduled", async () => { await open(); await ungroup(); await row("Why this sky is green"); await away(); }],
  ["schedule_v1--calendar", "?store=scheduled", async () => { await open(); await ungroup(); await row("YouTube Shorts"); await tap("aside.panel button", t.share.markScheduled); await key("Escape", "Escape", 27); await tap(".sidebar .nav-row, .nav-row", t.page.calendar); await away(); }],
  ["schedule_v1--contents", "?store=scheduled", async () => { await ungroup(); await open("Initech", t.page.contents); await tap(".share-row-main", "The dog hiding in the corner"); await away(); }],
  ["schedule_v1--history", "?store=scheduled", async () => { await open(); await ungroup(); await row("YouTube Shorts"); await tap("aside.panel button", t.share.markScheduled); await tap(".nav-row", t.page.history); await away(); }],
  // The weekly session: the button, the first post, the next one, a put-off one, a changed one and the end.
  ["session_v1--calendar", "", async () => { await ungroup(); await open("Initech", t.page.calendar); await away(); }],
  ["session_v1--calendar-panel", "", async () => { await ungroup(); await open("Initech", t.page.calendar); await tap(".chip", "A signature under the varnish"); await away(); }],
  ["session_v1--first", "", session],
  ["session_v1--handed", "", async () => {
    await session();
    const p = await at(".drag-out", "");
    await dragTo(p, p.x + 60, p.y + 40);
    await mouse("mouseReleased", p.x + 60, p.y + 40, false);
    const dragged = await ev("JSON.stringify(window.postbellHanded ?? null)");
    await ev("window.postbellHanded = undefined");
    await tap("aside.panel .button", t.share.copyFiles(1));
    const copied = await ev("JSON.stringify(window.postbellHanded ?? null)");
    if (dragged === "null" || dragged !== copied) throw new Error(`dragged ${dragged}, copied ${copied}`);
    say("  handed:", dragged);
  }],
  ["session_v1--next", "", async () => { await session(); await inSession(t.share.scheduledIt); }],
  ["session_v1--later", "", async () => { await session(); await inSession(t.session.later); }],
  ["session_v1--changed", "?store=scheduled", async () => {
    await session();
    for (let i = 0; i < 12 && !(await ev(`document.querySelector(".session-bar")?.innerText.includes(${JSON.stringify(t.share.changedThere)})`)); i++) await inSession(t.session.later);
  }],
  ["session_v1--end", "", sessionEnd],
  // Instagram has no account here, so its posts are left to share by hand.
  ["session_v1--end-left", "?store=no-instagram", sessionEnd],
  ["session_v1--back", "", async () => {
    await session();
    await tap("aside.panel .panel-close");
    await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    if (!(await ev(`!!document.querySelector(".calendar-grid")`))) throw new Error("the calendar did not come back");
  }],
  ["help_v1--list", "", async () => { await tap(".nav-row", t.page.help); await away(); }],
  ["help_v1--guide", "?packaged", async () => { await tap(".nav-row", t.page.help); await tap(".guide-row"); await away(); }],
  ["help_v1--connect", "?packaged", async () => { await tap(".nav-row", t.page.help); await tap(".guide-row"); await tap("button", t.help.connect); await away(); }],
  // Keyboard: Enter opens a guide, Escape closes it and gives the row its focus back.
  ["help_v1--keys", "", async () => {
    await tap(".nav-row", t.page.help);
    await ev(`document.querySelectorAll(".guide-row")[1].focus()`);
    // A native button is pressed only by a key event that carries its character.
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await sleep(300);
    const heading = await ev(`document.querySelector("aside.panel .panel-heading")?.innerText`);
    if (heading !== t.help.guides["carousel-pages"].title) throw new Error("opened: " + heading);
    await esc();
    const back = await ev(`!document.querySelector("aside.panel") && document.activeElement === document.querySelectorAll(".guide-row")[1]`);
    if (!back) throw new Error("focus did not go back to the row");
  }],
  ["help_v1--guide-copied", "", async () => {
    await tap(".nav-row", t.page.help);
    await tap(".guide-row", t.help.guides["phone-alerts"].title);
    await tap("aside.panel button", t.help.copyRequest);
    await away();
    const copied = await ev(`navigator.clipboard.readText()`);
    if (copied !== t.help.request("phone-alerts")) throw new Error("copied: " + copied);
  }],
  // The designer's own post: the form, its saves and the ways into it.
  ["post_v1--empty", "", async () => { await postForm(); await away(); }],
  ["post_v1--filled", "?snippets", async () => { await postForm(); await giveFiles(POSTERS); await postText(POST_TEXT); await away(); }],
  ["post_v1--own-text", "?snippets", async () => {
    await postForm(); await giveFiles(POSTERS); await postText(POST_TEXT); await pick(t.post.whose, "x"); await postText(" Only on X."); await away();
  }],
  ["post_v1--video", "", async () => { await postForm(); await giveFiles([], { video: "mp4" }); await until(`!!document.querySelector(".post-file")`, "the video"); await postText(POST_TEXT); await away(); }],
  // A recording that states no length.
  ["post_v1--video-webm", "", async () => { await postForm(); await giveFiles([], { video: "webm" }); await until(`!!document.querySelector(".post-file")`, "the video"); await away(); }],
  ["post_v1--video-title", "", async () => {
    await postForm(); await giveFiles([], { video: "mp4" }); await until(`!!document.querySelector(".post-file")`, "the video"); await postText(POST_TEXT);
    await until(`!!document.getElementById("post-title")`, "the YouTube title");
    await ev(`document.getElementById("post-title").scrollIntoView({ block: "center" })`); await away();
  }],
  ["post_v1--day", "", async () => {
    await postForm(); await postText(POST_TEXT); await tap(".post-day");
    await ev(`document.querySelector(".post-month").scrollIntoView({ block: "center" })`); await away();
  }],
  // Arrow keys walk the month, and Escape closes only the month.
  ["post_v1--day-keys", "", async () => {
    await postForm(); await tap(".post-day");
    await key("ArrowDown", "ArrowDown", 40); await key("ArrowRight", "ArrowRight", 39);
    const day = await ev(`document.activeElement.dataset.day`);
    if (day !== "2026-11-21") throw new Error(`the arrows reached ${day}`);
    await esc();
    if (!(await ev(`!document.querySelector(".post-month") && !!document.querySelector("aside.panel .post-form")`))) throw new Error("Escape closed more than the month");
    await away();
  }],
  // Arrow keys and a drag both change the order of the files.
  ["post_v1--order", "", async () => {
    await postForm(); await giveFiles(POSTERS);
    const order = () => ev(`[...document.querySelectorAll("[data-post-file]")].map((e) => e.dataset.postFile).join(" ")`);
    await ev(`document.querySelectorAll(".post-file-main")[0].focus()`);
    await key("ArrowRight", "ArrowRight", 39);
    const keyed = await order();
    if (keyed !== "lighthouse-2 lighthouse-1 lighthouse-3") throw new Error(`by keys: ${keyed}`);
    const [from, to] = await ev(`[2, 0].map((i) => { const r = document.querySelectorAll(".post-file")[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })`);
    await dragTo(from, to.x, to.y); await mouse("mouseReleased", to.x, to.y);
    const dragged = await order();
    if (dragged !== "lighthouse-3 lighthouse-2 lighthouse-1") throw new Error(`by drag: ${dragged}`);
    await away();
  }],
  ["post_v1--problems", "", async () => {
    await postForm(); await ev(`document.querySelectorAll("aside.panel .post-account input:checked").forEach((c) => c.click())`);
    await tap("aside.panel .decision-bar button", t.post.toCalendar); await away();
  }],
  ["post_v1--refused", "", async () => { await postForm(); await giveFiles(POSTERS.slice(0, 1), { extra: ["notes.pdf", "poster.psd"] }); await away(); }],
  ["post_v1--saving", "?post=slow", async () => {
    await postForm(); await giveFiles(POSTERS); await postText(POST_TEXT); await tap("aside.panel .decision-bar button", t.post.toCalendar); await sleep(1600); await away();
  }],
  ["post_v1--failed", "?post=full", async () => {
    await postForm(); await giveFiles(POSTERS); await postText(POST_TEXT); await tap("aside.panel .decision-bar button", t.post.toCalendar); await sleep(500); await away();
  }],
  // Ctrl+Enter saves, and the post is on the calendar.
  ["post_v1--added", "", async () => {
    await postForm(); await giveFiles(POSTERS); await postText(POST_TEXT);
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 });
    await until(`document.querySelector(".toast")?.innerText.includes(${JSON.stringify(t.post.added("2026-11-13"))}) === true`, "the toast of the added post");
    await tap(".nav-row", t.page.calendar);
    await until(`[...document.querySelectorAll('[data-move-day="2026-11-13"] .chip')].some((c) => c.getAttribute("aria-label").includes("lighthouse"))`, "the post on the calendar"); await away();
  }],
  ["post_v1--waiting", "", async () => {
    await postForm(); await postText(POST_TEXT); await postSave(t.post.toApproval);
    await tap(".toast button"); await tap(".share-row-main", "The lighthouse nobody lit"); await away();
  }],
  ["post_v1--tools", "", async () => {
    await postForm(); await giveFiles(POSTERS); await postText(POST_TEXT); await postSave(t.post.toCalendar);
    await tap(".nav-row", t.page.calendar); await tap(".chip", "The lighthouse nobody lit"); await away();
  }],
  ["post_v1--edit", "", async () => {
    await postForm(); await giveFiles(POSTERS); await postText(POST_TEXT); await postSave(t.post.toCalendar);
    await tap(".share-row-main", "The lighthouse nobody lit");
    await tap("aside.panel .post-tools button", t.post.edit); await postText(" Printed in two colours."); await away();
  }],
  // Images saved anew in another program while the form is open are shown in it: the new day and the approval count.
  ["post_v1--edit-exported", "", async () => {
    await postForm(); await giveFiles(POSTERS); await postText(POST_TEXT); await postSave(t.post.toCalendar);
    await tap(".share-row-main", "The lighthouse nobody lit");
    await tap("aside.panel .post-tools button", t.post.edit); await postText(" Printed in two colours.");
    await ev(`window.fakeExport = true; window.dispatchEvent(new Event("focus"))`); await sleep(700);
    await tap(".post-day"); await tap('[data-day="2026-11-21"]');
    await tap("aside.panel .decision-bar button", t.post.save);
    await until(`[...document.querySelectorAll(".toast")].some((e) => e.textContent.includes(${JSON.stringify(t.post.saved)}))`, "the post to be saved and approved");
    await away();
  }],
  ["post_v1--edit-pages", "?packages=pages", async () => {
    await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", PAGES_POST);
    await tap("aside.panel .post-tools button", t.post.edit); await away();
  }],
  ["post_v1--edit-pages-open", "?packages=pages", async () => {
    await ungroup(); await open("Initech", t.page.approval); await tap(".share-row-main", PAGES_POST);
    await tap("aside.panel .post-tools button", t.post.edit); await tap(".post-pages button", t.post.openPages); await away();
    if (!(await ev(`!!document.querySelector(".page-fields")`))) throw new Error("the first page did not open");
  }],
  // The form shows a page as it is corrected, before it is saved.
  ["post_v1--edit-pages-corrected", "?packages=pages", async () => {
    await large("page-3"); await tap('[data-file="page-3"]'); await correctPage("page-3");
    await key("Escape", "Escape", 27); await key("Escape", "Escape", 27); await sleep(500);
    await tap("aside.panel .post-tools button", t.post.edit); await sleep(700); await away();
    const shown = await ev(`[...document.querySelectorAll(".post-form img")].map((i) => i.src.startsWith("blob:")).join()`);
    if (shown !== "false,false,true,false,false,false") throw new Error("the form's pages: " + shown);
  }],
  ["post_v1--pages", "", async () => { await toPages(); await away(); }],
  ["post_v1--pages-written", "", async () => { await toPages(); await writePages(); await away(); }],
  ["post_v1--pages-approved", "", async () => {
    await toPages(); await writePages();
    await tap(".decision-bar button", t.approval.decision.approve); await sleep(900); await away();
    if (await ev(`!!document.querySelector(".page-fields")`)) throw new Error("the post still waits");
  }],
  ["post_v1--pages-undone", "", async () => {
    await toPages();
    await send("Input.insertText", { text: PAGE_TEXTS[0] });
    await tap(".toast button", t.toast.undo); await sleep(500); await away();
    const back = await ev(`[document.querySelectorAll(".post-file").length, document.getElementById("post-text")?.value.length > 0].join()`);
    if (back !== "3,true") throw new Error("the form after undo: " + back);
  }],
  // In another look, the pages of the same photos are drawn anew.
  ["post_v1--pages-new-look", "", async () => {
    const drawing = () => ev(`(() => { const c = document.querySelector(".large-paper canvas"); return [...c.getContext("2d").getImageData(0, 0, c.width, c.height).data].reduce((s, v) => (s * 31 + v) % 1000000007, 7); })()`);
    await toPages();
    await send("Input.insertText", { text: PAGE_TEXTS[0] }); await sleep(500);
    const before = await drawing();
    await tap(".toast button", t.toast.undo); await sleep(500);
    await brandSettings("Initech"); await toLook(); await drawnPages(); await otherFont();
    await tap(".nav-row", t.page.contents); await tap(".page-top button", t.post.new);
    await tap(".post-add button", t.post.toPages);
    await until(`!!document.querySelector(".large-paper canvas")`, "the first page"); await sleep(700); await away();
    if ((await drawing()) === before) throw new Error("the page kept its earlier look");
  }],
  // Another new post was started while Undo was on offer.
  ["post_v1--pages-not-undone", "", async () => {
    await toPages();
    await tap(".nav-row", t.page.contents); await tap(".page-top button", t.post.new); await postText("Another post");
    await tap(".toast button", t.toast.undo); await sleep(500); await away();
    const kept = await ev(`[document.getElementById("post-text")?.value, document.querySelector(".toast")?.textContent].join()`);
    if (kept !== "Another post," + t.post.notUndone("started")) throw new Error("after undo: " + kept);
  }],
  // A page taken out in the form is no lost correction.
  ["post_v1--pages-one-out", "", async () => {
    await toPages(); await writePages();
    await key("Escape", "Escape", 27); await key("Escape", "Escape", 27); await sleep(500);
    await tap("aside.panel .post-tools button", t.post.edit); await sleep(400);
    await ev(`document.querySelectorAll(".post-file-remove")[1].click()`); await sleep(300);
    await postSave(t.post.toApproval);
    await tap(".share-row-main", "The lighthouse nobody lit"); await tap("[data-picture]"); await tap('[data-file="page-3"]'); await sleep(700); await away();
    const seen = await ev(`[document.getElementById("page-text")?.value, document.querySelectorAll(".large-small").length, document.querySelector(".toast")?.textContent.includes(${JSON.stringify(t.approval.page.lost([1]))}) ?? false].join("|")`);
    if (seen !== PAGE_TEXTS[2] + "|2|false") throw new Error("the pages left: " + seen);
  }],
  // The photos made pages again keep the text; saved as they are, they are an ordinary post that can be approved.
  ["post_v1--pages-again", "", async () => {
    await toPages();
    await send("Input.insertText", { text: PAGE_TEXTS[0] });
    await tap(".toast button", t.toast.undo); await sleep(500);
    await tap(".post-add button", t.post.toPages);
    await until(`document.getElementById("page-text")?.value === ${JSON.stringify(PAGE_TEXTS[0])}`, "the text written before");
    await sleep(500); await away();
  }],
  ["post_v1--pages-to-plain", "", async () => {
    await toPages(); await tap(".toast button", t.toast.undo); await sleep(500);
    await postSave(t.post.toCalendar); await sleep(500); await away();
    const said = await ev(`document.querySelector(".toast")?.textContent ?? ""`);
    if (!said.startsWith(t.post.added("2026-11-13"))) throw new Error("the plain post: " + said);
  }],
  ...["font", "logo"].map((what) => ["post_v1--pages-no-" + what, "?look=gone-" + what, async () => {
    await postForm(); await giveFiles(POSTERS); await tap(".post-add button", t.post.toPages);
    await until(`!!document.querySelector(".post-files-status .form-field-error")`, "the reason"); await away();
  }]),
  ["post_v1--remove", "", async () => {
    await postForm(); await postText(POST_TEXT); await postSave(t.post.toCalendar);
    await tap(".share-row-main", "The lighthouse nobody lit");
    await tap("aside.panel .post-tools button", t.post.remove); await away();
  }],
  ["post_v1--cancelled", "", async () => { await postForm(); await postText(POST_TEXT); await tap("aside.panel .decision-bar button", t.post.cancel); await away(); }],
  ["post_v1--drop-day", "", async () => { await ungroup(); await open("Initech", t.page.calendar); await giveFiles(POSTERS, { type: "dragover", on: '.calendar-column[data-move-day="2026-11-14"]' }); }],
  ["post_v1--dropped-day", "", async () => { await ungroup(); await open("Initech", t.page.calendar); await giveFiles(POSTERS, { on: '.calendar-column[data-move-day="2026-11-14"]' }); await away(); }],
  ["post_v1--calendar-add", "", async () => { await ungroup(); await open("Initech", t.page.calendar); await hover('.calendar-column[data-move-day="2026-11-14"] .calendar-add'); }],
  ["post_v1--empty-folder", "?packages=empty", async () => { await ungroup(); await open("Initech", t.page.contents); await away(); }],
  ["post_v1--no-accounts", "?packages=empty", async () => { await ungroup(); await open("Globex", t.page.contents); await tap("main button", t.post.new); await away(); }],
  ["brand-rules_v1--empty", "", async () => { await settings(); await toRules(); await away(); }],
  ["brand-rules_v1--filled", "?rules", async () => { await settings(); await toRules(); await away(); }],
  ["brand-rules_v1--edit", "?rules", async () => { await settings(); await toRules(); await tap(`[aria-label="${t.snippets.edit}: ${t.rules.names.pictures}"]`); await away(); }],
  ["brand-rules_v1--proposed", "?rules=proposed", async () => { await settings(); await toRules(); await away(); }],
  // Accepted, then undone from the row that stays after the notice is gone.
  ["brand-rules_v1--accepted", "?rules=proposed", async () => { await settings(); await toRules(); await tap(".rules-proposal button", t.rules.accept); await toRules(); await away(); }],
  ["brand-rules_v1--changed", "?rules=changed", async () => { await settings(); await toRules(); await away(); }],
  ["brand-rules_v1--undone", "?rules=changed", async () => { await settings(); await toRules(); await tap(`[aria-label="${t.toast.undo}: ${t.rules.changed}"]`); await toRules(); await away(); }],
  ["snippets_v1--list", "?snippets", async () => { await settings(); await toSnippets(); await away(); }],
  ["snippets_v1--edit", "?snippets", async () => { await settings(); await toSnippets(); await tap(`[aria-label="${t.snippets.edit}: Signature"]`); await away(); }],
  ["snippets_v1--errors", "", async () => { await settings(); await toSnippets(); await tap(".setting-row button", t.snippets.addButton); await toSnippets(); await tap(".snippet-form button", t.snippets.save); await away(); }],
  ["snippets_v1--panel", "?snippets", async () => { await open(); await ungroup(); await row("TikTok"); await away(); }],
  // The copied button keeps its width: the tick takes the copy icon's place.
  ["snippets_v1--copied", "?snippets", async () => {
    await open();
    await ungroup();
    await row("TikTok");
    const width = () => ev(`document.querySelector(".share-snippets .button").getBoundingClientRect().width`);
    const before = await width();
    await tap(".share-snippets .button");
    await away();
    const after = await width();
    if (after !== before) throw new Error(`copied button: ${before} px, then ${after} px`);
  }],
  ["brand-settings_v1--remove-confirm", "", async () => { await settings(); await tap("button", t.brandForm.removeOpen); await away(); }],
  ["brand-settings_v1--sticker-picker", "", async () => { await settings(); await tap("button", t.brandForm.stickerPick); await away(); }],
  ["brand-settings_v1--schedule-error", "", async () => {
    await settings();
    await ev(`[...document.querySelectorAll(".setting-row")].find((e) => e.innerText.includes("Pinterest")).querySelector("input").focus()`);
    await retype("25:00");
    await away();
  }],
  ["brand-settings_v1--schedule-empty", "", async () => {
    await settings();
    const n = await ev(`document.querySelectorAll(".field-time").length`);
    for (let i = 0; i < n; i++) {
      await ev(`(() => { const f = document.querySelectorAll(".field-time")[${i}]; f.focus(); f.select(); })()`);
      await key("Backspace", "Backspace", 8);
    }
    await ev(`document.activeElement.blur()`);
    await away();
  }],
  // The field reads a time the way the language writes it, and «14:20» in every language.
  // With no time set anywhere, typing the first one offers to open Postbell with Windows.
  ["app--launch-offer", "?store=no-times", async () => {
    await settings();
    await ev(`document.querySelector(".field-time").focus()`);
    await send("Input.insertText", { text: t.meridiem ? "9:00 AM" : "09:00" });
    await enter();
    await sleep(300);
    const toast = await ev(`document.querySelector(".toast")?.innerText ?? ""`);
    if (!toast.includes(t.toast.launchOffer)) throw new Error("no offer: " + toast);
    await away();
  }],
  ["app--brand-time-typed", "", async () => {
    await settings();
    const field = `[...document.querySelectorAll(".setting-row")].find((e) => e.innerText.includes("Pinterest")).querySelector("input")`;
    const type = async (v) => {
      await ev(`${field}.focus()`);
      await retype(v);
      await enter();
      return ev(`${field}.value`);
    };
    const want = [t.time(8 * 60), t.time(14 * 60 + 20)];
    for (const typed of t.meridiem ? ["2:20pm", "2:20 PM", "2:20 p", "14:20"] : ["14:20", "14.20"]) {
      const shown = [await type("8:00"), await type(typed)];
      say(`  typed «${typed}»:`, shown.join(" then "));
      if (shown.join() !== want.join()) throw new Error(`the field shows ${shown.join(" then ")}, not ${want.join(" then ")}`);
    }
    await away();
  }],
  ["app--brand-times-no-accounts", "", async () => { await settings("Globex"); await away(); }],
  ["today_v2--default", "", async () => { await open(); await ungroup(); await row(NINE); await away(); }],
  // `today/V2 · carousel-x`, `· carousel-x-reply`, `· carousel-instagram`, `· threads`, `· facebook`, `· bluesky`: the posters approved for today.
  // A frame lower in the panel scrolls to its step; `-reply` comes back from X as `today_v2--returned` does.
  ...[
    ["carousel-x", NINE, null],
    ["carousel-x-reply", NINE, -1],
    ["carousel-instagram", t.time(18 * 60 + 30), null],
    ["threads", t.time(17 * 60), 3],
    ["facebook", t.time(17 * 60 + 30), 1],
    ["bluesky", t.time(18 * 60), 2],
  ].map(([name, time, step]) => [
    `today_v2--${name}`,
    "?packages=share-five&store=post-time",
    async () => {
      await open(); await ungroup(); await posters(time);
      if (name === "carousel-x-reply") {
        await tap("aside.panel button", t.share.open("@initech", "x"));
        if ((await ev(`window.postbellOpened?.page ?? "none"`)) !== "none") throw new Error("X was opened with a Page");
        await ev(`window.dispatchEvent(new Event("focus"))`);
      }
      if (name === "facebook") {
        // The button sits below the panel's fold, out of reach of a pointer.
        await ev(`[...document.querySelectorAll("aside.panel button")].find((b) => b.textContent === ${JSON.stringify(t.share.openPage("Initech"))})?.click()`);
        const page = await ev(`window.postbellOpened?.page ?? "none"`);
        if (page !== "@initech") throw new Error(`Facebook opened with page ${page}`);
      }
      if (step !== null) await ev(`(() => { const c = document.querySelector(".panel-content"); const s = [...document.querySelectorAll("aside.panel .share-step")].at(${step}); c.scrollTop += s.getBoundingClientRect().top - c.getBoundingClientRect().top - 24; })()`);
      await away();
    },
  ]),
  ["today_v2--checks", "?packages=over", async () => { await open(); await ungroup(); await row("Instagram Reels"); await away(); }],
  ["today_v2--checks-ok", "", async () => { await open(); await ungroup(); await row(NINE); await tap("aside.panel .check", t.share.accountCheck("@initech", "x")); await away(); }],
  // Back from the platform: the window's focus event, which the browser taking focus away and giving it back would send.
  // A link from another site holds the mark and says why.
  ["today_v2--mark-link-error", "", async () => {
    await open();
    await ungroup();
    await row(NINE);
    await ev(`document.querySelector('aside.panel input[inputmode="url"]').focus()`);
    await retype("https://www.instagram.com/p/ABC123/");
    await tap("aside.panel button", t.share.mark);
    const state = await ev(`[document.querySelector("aside.panel .form-field-error")?.innerText ?? "none", document.activeElement?.getAttribute("inputmode")]`);
    if (state[0] !== t.share.linkProblem("x", "other-site") || state[1] !== "url") throw new Error("link error: " + JSON.stringify(state));
    await away();
  }],
  // A good link is stored with the mark and opens from History.
  ["app--mark-link", "", async () => {
    await open();
    await ungroup();
    await row(NINE);
    await ev(`document.querySelector('aside.panel input[inputmode="url"]').focus()`);
    await retype("  https://x.com/initech/status/1  ");
    await enter();
    // The mark opens the next post still waiting; focus goes to its row.
    const focused = await ev(`document.activeElement?.classList.contains("share-row-main") && document.activeElement.getAttribute("aria-current") === "true"`);
    if (!focused) throw new Error("focus after Enter: " + (await ev(`document.activeElement?.outerHTML.slice(0, 120)`)));
    await esc();
    await tap(".nav-row", t.page.history);
    await away();
    await tap(".history-post button");
    const opened = await ev(`JSON.stringify(window.postbellPost ?? null)`);
    if (opened !== JSON.stringify({ platform: "x", url: "https://x.com/initech/status/1" })) throw new Error("opened: " + opened);
  }],
  ["today_v2--returned", "", async () => { await open(); await ungroup(); await row(NINE); await tap("aside.panel button", t.share.open("@initech", "x")); await ev(`window.dispatchEvent(new Event("focus"))`); await away(); }],
  // The narrowest window: the open menu yields to the panel, comes back when it closes, and stays open once the user expands it.
  ["app--narrow-panel", "", async () => { await open(); await ungroup(); await row(NINE); await mouse("mouseMoved", 600, 700); }, NARROW],
  ["app--narrow-panel-kept", "", async () => { await open(); await ungroup(); await row(NINE); await tap(".nav-row", t.nav.expand); await row(t.time(18 * 60 + 30)); await mouse("mouseMoved", 600, 700); }, NARROW],
  ["app--narrow-panel-closed", "", async () => { await open(); await ungroup(); await row(NINE); await tap(".panel-close"); await mouse("mouseMoved", 600, 700); }, NARROW],
  ["app--narrow-panel-collapsed", "", async () => { await open(); await ungroup(); await collapse(); await row(NINE); await tap(".panel-close"); await mouse("mouseMoved", 600, 700); }, NARROW],
  ["today_v2--no-selection", "", async () => { await open(); await ungroup(); await away(); }],
  ["today_v2--empty", "?packages=future", async () => { await open(); await ungroup(); await away(); }],
  ["today_v2--brand-created", "?packages=future", async () => { await ungroup(); await open("Globex"); await away(); }],
  ["today_v2--loading", "?packages=wait", async () => { await open(); await ungroup(); await away(); }],
  ["today_v2--error", "?store=corrupt", async () => { await away(); }],
  ["today_v2--file-missing", "?packages=no-files", async () => { await open(); await ungroup(); await row(NINE); await away(); }],
  ["today_v2--account-missing", "", async () => { await ungroup(); await open("Globex"); await row("X"); await away(); }],
  ["today_v2--packages-error", "", async () => { await open(); await ungroup(); await row(NINE); await tap(".notice button", t.notice.details); await away(); }],
  ["app--packages-error-closed", "", async () => { await open(); await ungroup(); await row(NINE); await away(); }],
  ["app--packages-error-focus", "", async () => {
    await open();
    await ungroup();
    await row(NINE);
    await keyboard();
    await ev(`[...document.querySelectorAll(".notice button")].find((b) => b.innerText.trim() === ${JSON.stringify(t.notice.details)}).focus()`);
    await key(" ", "Space", 32);
    say("  check:", await ev(`(() => { const b = document.activeElement; const l = document.getElementById(b.getAttribute("aria-controls")); return b.innerText.trim() + ", aria-expanded " + b.getAttribute("aria-expanded") + ", list hidden " + l.hidden + ", outline " + getComputedStyle(b).outlineWidth; })()`));
    await away();
  }],
  ["today_v2--hover-focus", "", async () => {
    await open();
    await ungroup();
    await row(NINE);
    await keyboard();
    await ev(`[...document.querySelectorAll("aside.panel button")].find((b) => b.innerText.trim() === ${JSON.stringify(t.share.mark)}).focus()`);
    await hover(".share-row-main", "Instagram Reels");
  }],
  ["today_v2--unscheduled", "", async () => { await open(); await ungroup(); await clearTime("TikTok"); await row(NINE); await away(); }],
  ["today_v2--unscheduled-selected", "", async () => { await open(); await ungroup(); await clearTime("TikTok"); await row("TikTok"); await away(); }],
  ["today_v2--toast", "", async () => { await open(); await ungroup(); await row(NINE); await tap("aside.panel button", t.share.copy); await sleep(200); await away(); }],
  // A file that changed since it was read is not shown in Explorer: a message says so and the content is read again.
  ["app--file-changed", "?open=changed", async () => {
    await open(); await ungroup(); await row(NINE);
    await tap("aside.panel button", t.share.reveal);
    await until(`(document.querySelector(".toast")?.innerText ?? "").includes(${JSON.stringify(t.toast.fileChanged)})`, "the message about the changed file");
    await away();
  }],
  ["today-all_v1--default", "", async () => { await ungroup(); await expand(); await row(NINE); await noDump(); await away(); }],
  ["today-all_v1--problems", "", async () => { await ungroup(); await expand(); await row(NINE); await noDump(); await away(); }],
  ["app--home-problems-open", "", async () => { await ungroup(); await expand(); await row(NINE); await noDump(); await tap(".notice button", t.notice.details); await away(); }],
  ["today-all_v1--empty", "?packages=future", async () => { await ungroup(); await expand(); await noDump(); await away(); }],
  ["today-all_v1--loading", "?packages=wait", async () => { await ungroup(); await expand(); await away(); }],
  ["today-all_v1--first-run", "?store=missing", async () => { await noDump(); await away(); }],
  ["app--home-partial-error", "?packages=mixed", async () => { await ungroup(); await noDump(); await away(); }],
  ["app--home-partial-error-panel", "?packages=mixed", async () => { await ungroup(); await expand(); await row(NINE); await noDump(); await sleep(300); await away(); }],
  ["accounts_v1--default", "", async () => { await ungroup(); await open("Initech", t.page.accounts); await away(); }],
  // `accounts/V1 · facebook-page` and `· add-facebook-page`.
  ["accounts_v1--facebook-page", "", async () => { await ungroup(); await open("Initech", t.page.accounts); await tap('[data-account="initech-facebook"]'); await away(); }],
  ["accounts_v1--add-facebook-page", "?store=no-page", async () => { await ungroup(); await open("Initech", t.page.accounts); await tap(".button", t.accounts.add); await pick(t.accounts.fieldNetwork, "facebook"); await away(); }],
  ["app--accounts-threads", "?store=threads", async () => { await ungroup(); await open("Initech", t.page.accounts); await away(); }],
  ["accounts_v1--empty", "?packages=empty", async () => { await ungroup(); await open("Globex", t.page.accounts); await away(); }],
  ["accounts_v1--loading", "?packages=wait", async () => { await ungroup(); await open("Globex", t.page.accounts); await away(); }],
  ["accounts_v1--add-form", "", async () => { await ungroup(); await open("Globex", t.page.accounts); await tap(".account-row", "Instagram"); await away(); }],
  ["accounts_v1--add-form-error", "", async () => {
    await ungroup();
    await open("Globex", t.page.accounts);
    await tap(".account-row", "Instagram");
    await tap("aside.panel button", t.accounts.save);
    await away();
  }],
  ["app--account-detail", "", async () => { await ungroup(); await open("Initech", t.page.accounts); await tap(".account-row-main", "Instagram @initech"); await away(); }],
  ["accounts_v1--password-shown", "", async () => { await ungroup(); await open("Initech", t.page.accounts); await tap(".account-row-main", "Instagram @initech"); await tap("aside.panel button", t.accounts.show); await away(); }],
  ["accounts_v1--error", "?vault=error", async () => { await ungroup(); await open("Initech", t.page.accounts); await tap(".account-row-main", "Instagram @initech"); await away(); }],
  ["accounts_v1--edit-form", "", async () => { await ungroup(); await open("Initech", t.page.accounts); await tap(".account-row-main", "Instagram @initech"); await tap("aside.panel button", t.accounts.editDetails); await away(); }],
  ["accounts_v1--remove-confirm", "", async () => {
    await ungroup();
    await open("Initech", t.page.accounts);
    await tap(".account-row-main", "Instagram @initech");
    await tap("aside.panel button", t.accounts.editDetails);
    await tap("aside.panel button", t.accounts.removeOpen);
    await away();
  }],
  ["app--account-add-general", "", async () => {
    await ungroup();
    await open("Initech", t.page.accounts);
    await tap(".accounts > .button", t.accounts.add);
    await pick(t.accounts.fieldNetwork, "instagram");
    await pick(t.accounts.fieldLanguage, "tr");
    await away();
  }],
  ["app--close-hover", "", async () => { await open(); await ungroup(); await row(NINE); await hover(".window-button-close"); }],
  ["setup_v1--welcome", "?setup=setup", async () => {}, SETUP],
  ["setup_v1--installing", "?setup=setup&wait", async () => { await press(t.setup.install, ".setup-busy"); await sleep(400); }, SETUP],
  ["setup_v1--done", "?setup=setup", async () => { await press(t.setup.install, ".setup-done"); }, SETUP],
  ["setup_v1--update", "?setup=setup&installed=older", async () => {}, SETUP],
  ["setup_v1--same", "?setup=setup&installed=same", async () => {}, SETUP],
  ["setup_v1--newer", "?setup=setup&installed=newer", async () => {}, SETUP],
  ["setup_v1--error", "?setup=setup&error=SETUP_APP_RUNNING", async () => { await press(t.setup.install, ".setup-error"); }, SETUP],
  ["uninstall_v1--confirm", "?setup=uninstall", async () => {}, SETUP],
  ["uninstall_v1--confirm-delete", "?setup=uninstall", async () => { await tap(".check", t.setup.removeData); await mouse("mouseMoved", 0, 0); if (!(await ev(`document.querySelector(".check input").getAttribute("aria-describedby") === document.querySelector(".setup-warning").id`))) throw new Error("the warning does not describe the box"); }, SETUP],
  ["uninstall_v1--done", "?setup=uninstall", async () => { await press(t.setup.remove, ".setup-done"); }, SETUP],
  ["uninstall_v1--error", "?setup=uninstall&error=UNINSTALL_DIR_LOCKED", async () => { await press(t.setup.remove, ".setup-error"); }, SETUP],
  // «Saati geldi» must appear from the timer alone: shoot before 18:30, then wait past it with no input events.
  ["app--time-due", "?clock=18:29:35", async () => {
    await open();
    await ungroup();
    await away();
    const tiktokRow = `[...document.querySelectorAll(".share-row")].map((r) => r.innerText.replace(/\\s+/g, " ")).find((t) => t.includes("TikTok")) ?? "-"`;
    const clock = `new Date().toTimeString().slice(0, 8)`;
    say("  before:", await ev(clock), "|", await ev(tiktokRow));
    const shot = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(out, "app--time-due-before.png"), Buffer.from(shot.data, "base64"));
    const left = await ev(`new Date(2026, 10, 12, 18, 30, 2).getTime() - Date.now()`);
    if (left < 0) throw new Error(`the before shot came after 18:30 (${await ev(clock)})`);
    await sleep(left);
    say("  after:", await ev(clock), "|", await ev(tiktokRow));
  }],
];

let failed = 0;
let findings = 0;
const allowed = new Set(ALLOWED.filter((a) => a.lang === lang).map((a) => a.finding));
const unseen = new Set(allowed);
for (const [name, query, setup, size] of scenes) {
  if (only && !only.test(name)) continue;
  try {
    const { width, height } = size ?? { width: WIDTH, height: 900 };
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: BASE + query });
    // Up to 20 s: Vite's first page after a cold start can take over 5 s.
    for (let i = 0; i < 200; i++) {
      if (await ev(`document.readyState === "complete" && !!document.querySelector(".nav-list .nav-brand, .setup")`).catch(() => false)) break;
      await sleep(100);
    }
    await sleep(300);
    const after = await setup();
    await sleep(400);
    await ev(`document.getAnimations().forEach((a) => a.finish())`);
    await sleep(100);
    const shot = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(out, `${name}.png`), Buffer.from(shot.data, "base64"));
    const state = await ev(`(() => { const a = document.activeElement; const crumbs = document.querySelector(".crumbs")?.innerText.replace(/\\s+/g, " ") ?? ""; return "path: " + crumbs + " | focus: " + (a ? a.tagName + (a.className ? "." + String(a.className).split(" ")[0] : "") : "-") + " | menu width: " + Math.round(document.querySelector(".nav")?.getBoundingClientRect().width ?? 0); })()`);
    const found = await ev(layoutCheck());
    const layout = found.filter((f) => !allowed.has(f));
    say("ok", name, "|", state, "| layout:", layout.length || "none");
    for (const finding of layout) say("  layout:", finding);
    for (const finding of found) if (allowed.has(finding)) say("  allowed:", finding);
    for (const finding of found) unseen.delete(finding);
    findings += layout.length;
    if (after) await after();
  } catch (e) {
    failed++;
    say("ERROR", name, String(e.message ?? e).slice(0, 300));
  }
}
// A full run also fails on an allowed finding that no scene shows any more.
if (!only) for (const finding of unseen) say("  layout: allowed, but no scene shows it:", finding);
if (!only) findings += unseen.size;
say(`layout: ${findings} findings at ${WIDTH} px in ${lang}`);
writeFileSync(join(out, "capture.txt"), log.join("\n") + "\n");
const left = await close();
if (left) say("profile left in temp:", left);
process.exit(failed || findings ? 1 : 0);
