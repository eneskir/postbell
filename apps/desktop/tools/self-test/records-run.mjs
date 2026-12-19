// Marks, undoes and skips shares in the release postbell.exe, then checks the store after a reopen; approves, undoes and
// revises a version 2 package in Onay and checks its decision file; skips a platform and approves with a note, then
// changes a picture and a text on disk and approves again; last, turns the language in Settings and reopens. The brand
// folder is a copy of the Initech fixtures:
//   node apps/desktop/tools/self-test/records-run.mjs <evidence file> [--exe <installed postbell.exe>]
// Clicks go through WebView2's debugging port, opened for this process only by WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, findPage } from "../cdp.mjs";
import { TEST_LANGUAGE, webviewArgs } from "./language.mjs";

// The run clicks and checks the labels the app shows in that language.
const ui = await import("../../src/ui/text.ts");
ui.setLanguage(TEST_LANGUAGE);
const t = ui.text;
const L = JSON.stringify;

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const OUT = args[0];
if (!OUT) throw new Error("usage: node tools/self-test/records-run.mjs <evidence file> [--exe <postbell.exe>]");
const given = args.includes("--exe") ? args[args.indexOf("--exe") + 1] : null;
const EXE = given ?? join(APP, "src-tauri/target/release/postbell.exe");
if (!given) {
  const newest = (d) => readdirSync(d, { recursive: true }).map((f) => join(d, f)).filter((f) => statSync(f).isFile() && !f.endsWith(".test.ts")).reduce((m, f) => Math.max(m, statSync(f).mtimeMs), 0);
  if (!existsSync(EXE) || statSync(EXE).mtimeMs < Math.max(newest(join(APP, "src")), newest(join(APP, "src-tauri/src")))) {
    console.log("postbell.exe is missing or older than its sources: run `npm run build` and `npx tauri build --no-bundle` first (or pass an installed exe with --exe)");
    process.exit(2);
  }
}

const base = join(tmpdir(), `postbell-records-run-${Date.now()}`);
const data = join(base, "data");
mkdirSync(data, { recursive: true });
// A copy, so the decision file is never written into the repository.
const FIX = join(base, "initech").replaceAll("\\", "/");
cpSync(join(APP, "..", "..", "contracts/fixtures/initech"), FIX, { recursive: true });
const seed = {
  version: 1,
  brands: [{ id: "initech", name: "Initech", sticker: "camera", folder: FIX }],
  groups: [],
  accounts: [{ id: "initech-x", brand: "initech", network: "x", handle: "@initech", language: "en", times: { x: "09:00" } }],
  records: [],
  settings: {},
  sidebar: { collapsed: false, width: 240, openBrands: ["initech"] },
};
const storePath = join(data, "store.json");
writeFileSync(storePath, JSON.stringify(seed, null, 2), "utf8");

const lines = [];
const say = (...a) => {
  const l = a.join(" ");
  lines.push(l);
  console.log(l);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (cond, what) => {
  ok &&= !!cond;
  say(`  [${cond ? "pass" : "FAIL"}] ${what}`);
};
const records = () => JSON.parse(readFileSync(storePath, "utf8")).records;
const digest = () => createHash("sha256").update(readFileSync(storePath)).digest("hex").slice(0, 16);

const CLOCK = `(() => { const R = Date; const off = new R(2026, 10, 13, 14, 20).getTime() - R.now(); class D extends R { constructor(...a) { if (a.length === 0) super(R.now() + off); else super(...a); } static now() { return R.now() + off; } } globalThis.Date = D; })();`;

async function launch(port, report) {
  const p = spawn(EXE, ["--self-test", report, "--self-test-stay", "--data-dir", data], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: webviewArgs(`--remote-debugging-port=${port}`) },
    stdio: "ignore",
  });
  const kill = () => execFileSync("taskkill", ["/F", "/T", "/PID", String(p.pid)], { stdio: "ignore" });
  const page = await findPage(port, 100);
  if (!page) {
    kill();
    throw new Error("the debugging port did not open (WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS did not take)");
  }
  const { ws, send, ev } = await connect(page);
  const waitFor = async (expr, what, ms = 10000) => {
    for (let t = 0; t < ms; t += 100) {
      if (await ev(expr)) return;
      await sleep(100);
    }
    const page = await ev(`JSON.stringify([location.href, document.body?.innerText.slice(0, 200)])`).catch((e) => String(e));
    throw new Error(`timed out: ${what}; page ${page}`);
  };
  // The fixtures are dated 12-16 November 2026: the page's clock is set to 13 November 14:20 and the page reloaded, so the run does not depend on the real date: yesterday's X is late and gets marked, today's X is skipped and stays in Bitenler.
  // The window shows about:blank before it loads the app; a reload then would keep it blank.
  await waitFor(`location.href !== "about:blank"`, "the app page");
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: CLOCK });
  await send("Page.reload", { ignoreCache: true });
  await sleep(500);
  await waitFor(`new Date().getDate() === 13 && new Date().getMonth() === 10`, "the fixed clock");
  say(`  process ${p.pid}`);
  return {
    ev,
    send,
    waitFor,
    close: () => {
      ws.close();
      kill();
    },
  };
}

const HELPERS = `
  window.__panel = (label) => [...(document.querySelector("aside.panel")?.querySelectorAll("button") ?? [])].find((b) => b.innerText.trim() === label && !b.disabled);
  window.__rows = () => [...document.querySelectorAll(".share-row-main")].map((r) => r.innerText.replace(/\\s+/g, " "));
  true`;
const xRow = (n) => `[...document.querySelectorAll(".share-row-main")].filter((r) => / X /.test(" " + r.innerText.replace(/\\s+/g, " ") + " "))[${n}]`;

async function openToday(a) {
  await a.waitFor(`!!document.querySelector('.nav-row[data-brand-page="initech"]')`, "Initech's page rows");
  await a.ev(HELPERS);
  await a.ev(`[...document.querySelectorAll('.nav-row[data-brand-page="initech"]')].find((b) => b.innerText.trim() === ${L(t.page.today)}).click()`);
  await a.waitFor(`document.querySelectorAll(".share-row-main").length > 0`, "Today rows");
}
async function press(a, label) {
  await a.waitFor(`!!__panel(${JSON.stringify(label)})`, `panel button «${label}»`);
  const before = JSON.stringify(records());
  await a.ev(`__panel(${JSON.stringify(label)}).click()`);
  // The store file is written a moment after the click; a press that writes nothing fails its check after 5 s.
  for (let t = 0; t < 5000 && JSON.stringify(records()) === before; t += 100) await sleep(100);
  say(`  «${label}» → records ${JSON.stringify(records().map((r) => [r.share, r.status]))}`);
}

// A mark moves the panel on to the next share and offers its undo in a notice, so each step opens its row afresh.
async function openRow(a, n) {
  if (await a.ev(`!!document.querySelector("aside.panel")`)) {
    await a.ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true`);
    await a.waitFor(`!document.querySelector("aside.panel")`, "the panel closed");
  }
  await a.ev(`${xRow(n)}.click()`);
  await a.waitFor(`!!document.querySelector("aside.panel")`, "the panel");
}
async function undoNotice(a) {
  const button = `[...document.querySelectorAll("[role=status] button")].find((b) => b.innerText.trim() === ${L(t.share.undo)})`;
  await a.waitFor(`!!${button}`, `the notice's «${t.share.undo}»`);
  const before = JSON.stringify(records());
  await a.ev(`${button}.click()`);
  for (let t = 0; t < 5000 && JSON.stringify(records()) === before; t += 100) await sleep(100);
  say(`  notice «${t.share.undo}» → records ${JSON.stringify(records().map((r) => [r.share, r.status]))}`);
}

try {
  say(`exe ${EXE}; data ${data}`);
  say("1. mark, undo, mark again, skip the other X");
  const a = await launch(9341, join(base, "r1.json"));
  await openToday(a);
  say(`  Today: ${JSON.stringify(await a.ev("__rows()"))}`);
  check(await a.ev(`!!${xRow(1)}`), "at least two X rows in Today (late 12 November and 13 November)");
  await a.ev(`${xRow(0)}.click()`);
  await sleep(300);
  check(await a.ev(`!!document.querySelector("aside.panel")`), "clicking a row opens the panel");
  await a.ev(`${xRow(0)}.click()`);
  await sleep(300);
  check(await a.ev(`!document.querySelector("aside.panel")`), "clicking the open row again closes the panel");
  await a.ev(`${xRow(0)}.click()`);
  await press(a, t.share.mark);
  check(records().length === 1 && records()[0].status === "done", "mark: one done record");
  await undoNotice(a);
  check(records().length === 0, "undo: the record is gone");
  await openRow(a, 0);
  // A post link typed as a person would: React reads the field from its input event.
  await a.ev(`(() => { const i = document.querySelector('aside.panel input[inputmode="url"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, " https://x.com/initech/status/1 "); i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  await press(a, t.share.mark);
  check(records()[0]?.link === "https://x.com/initech/status/1", "mark with a post link: the record keeps the trimmed link (store version 9)");
  const first = records()[0]?.share;
  await openRow(a, 0);
  await press(a, t.share.skip);
  const r1 = records();
  check(r1.length === 2 && r1.some((r) => r.share === first && r.status === "done") && r1.some((r) => r.share !== first && r.status === "skipped"), "two records: the marked one done, the other skipped");
  check(r1.every((r) => typeof r.title === "string" && /^2026-11-1[23]T[0-9]{2}:[0-9]{2}$/.test(r.planned ?? "")), "each record carries its content title and planned time (store version 2)");
  check(!readdirSync(data).some((f) => f.includes(".tmp")), "no temp file left");
  const h1 = digest();
  a.close();
  say(`  process force killed; store hash ${h1}`);
  await sleep(1500);

  say("2. reopen");
  const b = await launch(9342, join(base, "r2.json"));
  await openToday(b);
  const rows = await b.ev("__rows()");
  say(`  Today: ${JSON.stringify(rows)}`);
  const groups = await b.ev(`[...document.querySelectorAll(".share-group-title, h2")].map((h) => h.innerText.replace(/\\s+/g, " ")).join(" | ")`);
  say(`  groups: ${groups}`);
  check(rows.some((r) => r.includes(t.today.skipped)), `the skipped X has the «${t.today.skipped}» label`);
  check(digest() === h1, "the store file is unchanged after reopening");
  check(JSON.stringify(records()) === JSON.stringify(r1), "the same two records after reopening");
  b.close();
  await sleep(1500);

  say("3. approve, undo and revise a version 2 package in Onay");
  const PKG = join(FIX, "2026-11-16/carousel");
  const TITLE = "Two paintings of the same coast";
  const decisionFile = join(PKG, "postbell-decision.json");
  const decision = () => (existsSync(decisionFile) ? JSON.parse(readFileSync(decisionFile, "utf8")) : null);
  const states = () => decision()?.history.map((h) => h.state + (h.undo ? "(undo)" : "")) ?? [];
  const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const openCard = async (a) => {
    await a.waitFor(`!!document.querySelector('.nav-row[data-brand-page="initech"]')`, "Initech's page rows");
    await a.ev(HELPERS);
    // The row carries a count of the contents waiting for a decision.
    await a.ev(`[...document.querySelectorAll('.nav-row[data-brand-page="initech"]')].find((b) => b.innerText.trim().startsWith(${L(t.page.approval)})).click()`);
    await a.waitFor(`__rows().some((t) => t.includes(${JSON.stringify(TITLE)}))`, "the package's Onay row");
    await a.ev(`[...document.querySelectorAll(".share-row-main")].find((r) => r.innerText.includes(${JSON.stringify(TITLE)})).click()`);
  };
  const decide = async (a, label, rows) => {
    await a.waitFor(`!!__panel(${JSON.stringify(label)})`, `bar button «${label}»`);
    await a.ev(`__panel(${JSON.stringify(label)}).click()`);
    for (let t = 0; t < 10000 && states().length < rows; t += 100) await sleep(100);
    say(`  «${label}» → ${JSON.stringify(states())}`);
    // A decision moves the panel on to the next item still waiting: the run goes back to its own.
    await sleep(300);
    const here = `document.querySelector("aside.panel")?.innerText.includes(${JSON.stringify(TITLE)})`;
    if (!(await a.ev(here))) await a.ev(`[...document.querySelectorAll(".share-row-main")].find((r) => r.innerText.includes(${JSON.stringify(TITLE)})).click()`);
    await a.waitFor(here, "the package's card again");
  };
  const c = await launch(9343, join(base, "r3.json"));
  await openCard(c);
  check(decision() === null, "no decision file before deciding");
  await decide(c, t.approval.decision.approve, 1);
  const approved = decision()?.history[0];
  const manifestText = readFileSync(join(PKG, "manifest.json"), "utf8");
  const listed = [...new Set(JSON.parse(manifestText).files.map((f) => f.path))].sort();
  check(approved?.state === "approved" && approved.manifestText === manifestText && approved.fingerprint.manifest === sha(manifestText), "approve: one approved row carrying the manifest as it is on disk");
  check(JSON.stringify(approved?.fingerprint.files.map((f) => [f.path, f.sha256])) === JSON.stringify(listed.map((f) => [f, sha(readFileSync(join(PKG, f)))])), "approve: the fingerprint holds every listed file's sha256 of its bytes on disk");
  await c.waitFor(`document.querySelector(".panel-bar")?.innerText.includes(${L(t.approval.history.line("approved"))})`, "the decided bar");
  await decide(c, t.approval.decision.undo, 2);
  await decide(c, t.approval.decision.revise, 3);
  check(JSON.stringify(states()) === JSON.stringify(["approved", "pending(undo)", "revision"]), "undo and revise: three rows, the undo restoring pending");
  check(!readdirSync(PKG).some((f) => f.endsWith(".tmp")), "no temp file left in the package folder");
  await c.waitFor(`document.querySelector(".panel-bar")?.innerText.includes(${L(t.approval.history.line("revision"))})`, "the revised bar");
  const h3 = sha(readFileSync(decisionFile));
  c.close();
  await sleep(1500);

  say("4. reopen");
  const d = await launch(9344, join(base, "r4.json"));
  await openCard(d);
  await d.waitFor(`document.querySelector(".panel-bar")?.innerText.includes(${L(t.approval.history.line("revision"))})`, "the revised bar after reopening");
  const row = await d.ev(`__rows().find((t) => t.includes(${JSON.stringify(TITLE)}))`);
  say(`  row: ${row}`);
  check(row.endsWith(t.approval.status.revision), `the row shows «${t.approval.status.revision}» after reopening`);
  check(sha(readFileSync(decisionFile)) === h3, "the decision file is unchanged after reopening");
  d.close();
  await sleep(1500);

  say("5. undo, skip X, approve with an added note and a typed one");
  const e = await launch(9345, join(base, "r5.json"));
  await openCard(e);
  await decide(e, t.approval.decision.undo, 4);
  // The undo keeps every decision button busy until the package is read again.
  const skipX = L(t.approval.skip.skip("x"));
  await e.waitFor(`!!__panel(${skipX}) && __panel(${skipX}).getAttribute("aria-disabled") !== "true"`, `the «${t.approval.skip.skip("x")}» button, not busy`);
  await e.ev(`__panel(${skipX}).click()`);
  for (let t = 0; t < 10000 && (decision()?.skipped ?? []).length === 0; t += 100) await sleep(100);
  check(JSON.stringify(decision()?.skipped) === JSON.stringify(["x"]) && states().length === 4, "skip: the file lists X as skipped and gains no row");
  const NOTE = "Kapak biraz karanlık.";
  await e.waitFor(`!!document.querySelector(".note-field")`, "the note field");
  await e.ev(`document.querySelector(".note-field").focus()`);
  await e.send("Input.insertText", { text: NOTE });
  await e.waitFor(`!!__panel(${L(t.approval.notes.add)}) && !__panel(${L(t.approval.decision.approve)}).getAttribute("aria-disabled")`, `«${t.approval.notes.add}», the skip written`);
  await e.ev(`__panel(${L(t.approval.notes.add)}).click()`);
  // A second note is typed but not added: the decision takes it too.
  const TYPED = "Başlık iyi.";
  await e.waitFor(`document.querySelector(".note-field").value === ""`, "the note field emptied");
  await e.ev(`document.querySelector(".note-field").focus()`);
  await e.send("Input.insertText", { text: TYPED });
  await decide(e, t.approval.decision.approve, 5);
  const withNote = decision()?.history[4];
  check(withNote?.state === "approved" && JSON.stringify(withNote.notes) === JSON.stringify([{ text: NOTE, target: { kind: "content" } }, { text: TYPED, target: { kind: "content" } }]), "approve: the row carries the added note and the typed one, both on the whole content");
  check(JSON.stringify(decision()?.skipped) === JSON.stringify(["x"]), "approve: X stays skipped");
  await e.waitFor(`document.querySelectorAll(".card-history li").length === 5`, "five history lines");
  const lines = await e.ev(`[...document.querySelectorAll(".card-history li")].map((l) => l.innerText.replace(/\\s+/g, " "))`);
  say(`  history: ${JSON.stringify(lines)}`);
  check(lines[0]?.startsWith(t.approval.history.line("approved")) && lines[0].includes(t.approval.history.note(t.approval.notes.place({ kind: "content" }), NOTE)) && lines[1]?.startsWith(t.approval.history.line("undo")), "the card's history: the approval with its note on top, the undo under it");
  e.close();
  await sleep(1500);

  say("6. a picture and a text change on disk; approve again");
  const picture = join(PKG, "images/work-2-4x5.png");
  writeFileSync(picture, Buffer.concat([readFileSync(picture), Buffer.from("changed")]));
  const oldText = "Swipe for the second one.";
  writeFileSync(join(PKG, "manifest.json"), readFileSync(join(PKG, "manifest.json"), "utf8").replace(oldText, "Swipe for the later one."), "utf8");
  const f = await launch(9346, join(base, "r6.json"));
  await openCard(f);
  await f.waitFor(`!!document.querySelector(".card-warning")`, "the changed block");
  const row6 = await f.ev(`__rows().find((t) => t.includes(${JSON.stringify(TITLE)}))`);
  const blocks = await f.ev(`[...document.querySelectorAll(".card-warning p")].map((p) => p.innerText)`);
  say(`  row: ${row6}; blocks: ${JSON.stringify(blocks)}`);
  check(row6.endsWith(t.approval.status.changed), `the row shows «${t.approval.status.changed}»`);
  const changedBody = t.approval.changed.body({ since: "approved", summary: { pictures: 1, videos: 0, texts: 1, other: false } });
  check(blocks.includes(t.approval.changed.title("approved")) && blocks.includes(changedBody), "the block says what changed");
  const marked = await f.ev(`[...document.querySelectorAll(".card-changed")].map((p) => p.closest(".card-credit")?.querySelector(".card-work")?.innerText ?? p.innerText)`);
  const words = await f.ev(`[...document.querySelectorAll("mark.card-change")].map((m) => m.innerText)`);
  say(`  marks: ${JSON.stringify(marked)}; words: ${JSON.stringify(words)}`);
  check(JSON.stringify(marked) === JSON.stringify(["2. Blue Harbor, c. 1925"]) && JSON.stringify(words) === JSON.stringify(["later", "second"]), `«${t.approval.changed.file}» under the second work; the changed word, then the approved one`);
  await decide(f, t.approval.decision.reapprove, 6);
  const again = decision()?.history[5];
  const nowText = readFileSync(join(PKG, "manifest.json"), "utf8");
  check(again?.state === "approved" && again.manifestText === nowText && again.fingerprint.files.find((x) => x.path === "images/work-2-4x5.png")?.sha256 === sha(readFileSync(picture)), "approve again: the new row holds the manifest and the picture as they are on disk");
  await f.waitFor(`!document.querySelector(".card-warning p")?.innerText.includes(${L(t.approval.changed.title("approved"))}) && __rows().find((r) => r.includes(${JSON.stringify(TITLE)}))?.endsWith(${L(t.approval.status.approved)})`, "the row approved again");
  check(JSON.stringify(decision()?.skipped) === JSON.stringify(["x"]), "X stays skipped");
  f.close();

  say("7. Settings: the other language, at once and after a reopen");
  const other = TEST_LANGUAGE === "tr" ? "en-GB" : "tr";
  ui.setLanguage(other);
  const o = ui.text;
  ui.setLanguage(TEST_LANGUAGE);
  const navHas = (label) => `[...document.querySelectorAll(".nav-row")].some((b) => b.innerText.trim() === ${L(label)})`;
  const g = await launch(9347, join(base, "r7.json"));
  await g.waitFor(navHas(t.page.settings), "the Settings row");
  await g.ev(`[...document.querySelectorAll(".nav-row")].find((b) => b.innerText.trim() === ${L(t.page.settings)}).click()`);
  await g.waitFor(`!!document.getElementById("setting-language")`, "the Language row");
  // The list opens from the keyboard: a script's click() is not the pointer press it listens for.
  await g.ev(`(() => { const b = document.getElementById("setting-language"); b.focus(); b.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); return true; })()`);
  const count = 1 + Object.keys(ui.LANGUAGE_NAMES).length;
  await g.waitFor(`document.querySelectorAll('[role="menuitemradio"]').length === ${count}`, `the ${count} language choices`);
  const options = await g.ev(`[...document.querySelectorAll('[role="menuitemradio"]')].map((e) => e.innerText.replace("✓", "").trim())`);
  check(JSON.stringify(options) === JSON.stringify([t.settings.languageSystem, ...Object.values(ui.LANGUAGE_NAMES)]), `the list: ${options.join(", ")}`);
  await g.ev(`[...document.querySelectorAll('[role="menuitemradio"]')].find((e) => e.innerText.trim() === ${L(ui.LANGUAGE_NAMES[other])}).click()`);
  await g.waitFor(`document.documentElement.lang === ${L(o.locale)}`, `the page in ${other}`);
  await g.waitFor(`document.activeElement?.id === "setting-language"`, "the keyboard back on the row").catch(() => {});
  const turned = await g.ev(`[${navHas(o.page.settings)}, document.activeElement?.id ?? ""]`);
  // In self-test the shell builds no tray icon and logs the menu's first text instead.
  const trayLine = () => readFileSync(join(data, "logs", "postbell.log"), "utf8").trim().split(/\r?\n/).findLast((l) => l.includes(" tray: ")) ?? "";
  for (let ms = 0; ms < 5000 && !trayLine().endsWith(o.tray.labels.open); ms += 100) await sleep(100);
  say(`  after «${ui.LANGUAGE_NAMES[other]}»: Settings row ${turned[0]}, focus ${turned[1]}, log «${trayLine()}»`);
  check(turned[0] === true, `the window turns to ${other} without a restart («${o.page.settings}»)`);
  check(turned[1] === "setting-language", "the keyboard stays on the Language row");
  check(trayLine().endsWith(`tray: off (self-test), ${o.tray.labels.open}`), `the tray menu gets its ${other} text («${o.tray.labels.open}»)`);
  for (let ms = 0; ms < 5000 && JSON.parse(readFileSync(storePath, "utf8")).settings.language !== other; ms += 100) await sleep(100);
  check(JSON.parse(readFileSync(storePath, "utf8")).settings.language === other, `the store keeps ${other}`);
  g.close();
  const h = await launch(9348, join(base, "r8.json"));
  await h.waitFor(navHas(o.page.settings), `the reopened window in ${other}`);
  check((await h.ev(`document.documentElement.lang`)) === o.locale, `it opens in ${other} again`);
  h.close();
} catch (e) {
  ok = false;
  say(`ERROR: ${e.message}`);
}
const log = join(data, "logs", "postbell.log");
say(`  log: ${existsSync(log) ? readFileSync(log, "utf8").trim().split(/\r?\n/).join(" | ") : "(none)"}`);
say(`RESULT: ${ok ? "pass" : "FAIL"}`);
writeFileSync(OUT, `${lines.join("\n")}\n`, "utf8");
if (ok) rmSync(base, { recursive: true }); // a failed run keeps its folder to be looked at
process.exit(ok ? 0 : 1);
