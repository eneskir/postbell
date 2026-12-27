// Drives the release postbell.exe hidden through a brand's snippets, the morning summary setting, the Help page and the
// repeat warning, and asks the same data over `postbell --mcp`, as an AI app would:
//   node apps/desktop/tools/self-test/extras-run.mjs <evidence file>
// Never presses a copy button: that would replace what the user has on the clipboard.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, findPage } from "../cdp.mjs";
import { TEST_LANGUAGE, webviewArgs } from "./language.mjs";

const ui = await import("../../src/ui/text.ts");
ui.setLanguage(TEST_LANGUAGE);
const t = ui.text;
const L = JSON.stringify;

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = process.argv[2];
if (!OUT) throw new Error("usage: node tools/self-test/extras-run.mjs <evidence file>");
const EXE = join(APP, "src-tauri/target/release/postbell.exe");

const base = join(tmpdir(), `postbell-extras-run-${Date.now()}`);
const data = join(base, "data");
mkdirSync(data, { recursive: true });
const FIX = join(base, "initech").replaceAll("\\", "/");
cpSync(join(APP, "..", "..", "contracts/fixtures/initech"), FIX, { recursive: true });
const storePath = join(data, "store.json");
writeFileSync(
  storePath,
  JSON.stringify({
    version: 1,
    brands: [{ id: "initech", name: "Initech", sticker: "camera", folder: FIX }],
    groups: [],
    accounts: [{ id: "initech-x", brand: "initech", network: "x", handle: "@initech", language: "en", times: { x: "09:00" } }],
    records: [],
    settings: {},
    sidebar: { collapsed: false, width: 240, openBrands: ["initech"] },
  }),
  "utf8",
);

const lines = [];
const say = (...a) => {
  lines.push(a.join(" "));
  console.log(a.join(" "));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (cond, what) => {
  ok &&= !!cond;
  say(`  [${cond ? "pass" : "FAIL"}] ${what}`);
};
const store = () => JSON.parse(readFileSync(storePath, "utf8"));
const stored = async (test, what) => {
  for (let i = 0; i < 50; i++) {
    try {
      if (test(store())) return check(true, what);
    } catch {
      // The file is being replaced.
    }
    await sleep(100);
  }
  check(false, what);
};

// One tool call to a tool server of its own, as an AI app starts it.
function tool(name, args = {}) {
  const input = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "self-test", version: "1" } } },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } },
  ];
  const r = spawnSync(EXE, ["--mcp", "--data-dir", data], { input: input.map((m) => JSON.stringify(m)).join("\n") + "\n", encoding: "utf8", timeout: 20000 });
  const reply = r.stdout.split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 2);
  const text = reply?.result?.content?.[0]?.text ?? L(reply ?? r.stderr);
  return { error: reply?.result?.isError !== false, text, value: reply?.result?.isError === false ? JSON.parse(text) : null };
}

const CLOCK = `(() => { const R = Date; const off = new R(2026, 10, 13, 14, 20).getTime() - R.now(); class D extends R { constructor(...a) { if (a.length === 0) super(R.now() + off); else super(...a); } static now() { return R.now() + off; } } globalThis.Date = D; })();`;
const HELPERS = `
  window.__b = (label, root = document) => [...root.querySelectorAll("button")].find((b) => b.innerText.trim() === label && !b.disabled);
  window.__set = (el, value) => { Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); return true; };
  true`;

async function launch(port) {
  const p = spawn(EXE, ["--self-test", join(base, `${port}.json`), "--self-test-stay", "--data-dir", data], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: webviewArgs(`--remote-debugging-port=${port}`) },
    stdio: "ignore",
  });
  const kill = () => execFileSync("taskkill", ["/F", "/T", "/PID", String(p.pid)], { stdio: "ignore" });
  const page = await findPage(port, 100);
  if (!page) {
    kill();
    throw new Error("the debugging port did not open");
  }
  const { ws, send, ev } = await connect(page);
  const waitFor = async (expr, what, ms = 10000) => {
    for (let i = 0; i < ms; i += 100) {
      if (await ev(expr)) return;
      await sleep(100);
    }
    throw new Error(`timed out: ${what}; page ${await ev("document.body?.innerText.slice(0, 300)")}`);
  };
  const reload = async () => {
    await send("Page.reload", { ignoreCache: true });
    await sleep(500);
    await waitFor(`new Date().getDate() === 13 && !!document.querySelector('.nav-row[data-brand-page="initech"]')`, "the app with the fixed clock");
    await ev(HELPERS);
  };
  await waitFor(`location.href !== "about:blank"`, "the app page");
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: CLOCK });
  await reload();
  const click = async (expr, what) => {
    await waitFor(`!!(${expr})`, what);
    await ev(`(${expr}).click()`);
    await sleep(300);
  };
  const shot = async (name) => (await sleep(600), writeFileSync(OUT.replace(/\.txt$/, `-${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")));
  return { ev, waitFor, reload, click, shot, close: () => (ws.close(), kill()) };
}
const nav = (label) => `[...document.querySelectorAll(".nav-row")].find((b) => b.innerText.trim().startsWith(${L(label)}))`;
const brandNav = (label) => `[...document.querySelectorAll('.nav-row[data-brand-page="initech"]')].find((b) => b.innerText.trim().startsWith(${L(label)}))`;

let a;
try {
  say(`exe ${EXE}; data ${data}`);
  a = await launch(9361);

  say("1. a snippet, from the sidebar's brand settings");
  await a.click(brandNav(t.page.brandSettings), "the sidebar's brand settings");
  const addRow = `__b(${L(t.snippets.addButton)}, [...document.querySelectorAll(".setting-row")].find((r) => r.innerText.includes(${L(t.snippets.add)})))`;
  await a.click(addRow, "«Add a snippet»");
  await a.ev(`__set(document.querySelector(".snippet-form input[type=text]"), "Signature")`);
  await a.ev(`__set(document.querySelector(".snippet-form textarea"), "Initech, since 1999 #initech")`);
  await a.click(`__b(${L(t.snippets.save)}, document.querySelector(".snippet-form"))`, "save the snippet");
  await stored((s) => s.brands[0].snippets?.[0]?.text === "Initech, since 1999 #initech", "the store holds the snippet");
  await a.shot("snippet");
  const brands = tool("list_brands");
  check(brands.value?.[0]?.snippets?.[0]?.name === "Signature", "an AI app reads it with list_brands");

  say("2. it shows in the share panel");
  await a.click(brandNav(t.page.today), "Today");
  await a.click(`[...document.querySelectorAll(".share-row-main")].find((r) => / X /.test(" " + r.innerText.replace(/\\s+/g, " ") + " "))`, "an X row");
  check(await a.ev(`!!document.querySelector(".share-snippets")?.innerText.includes("Signature")`), "the share panel offers the snippet");
  await a.shot("panel");

  say("2b. the brand's rules: written by hand, changed by an AI app's proposal, undone");
  const rules = () => store().brands.find((b) => b.id === "initech").rules;
  await a.click(brandNav(t.page.brandSettings), "Brand settings");
  await a.click(`document.querySelector(${L(`[aria-label="${t.snippets.addButton}: ${t.rules.names.pictures}"]`)})`, "Add under Pictures");
  await a.ev(`__set(document.querySelector(".rules textarea"), "Real photos in daylight")`);
  await a.click(`__b(${L(t.snippets.save)}, document.querySelector(".rules"))`, "Save");
  await stored((s) => s.brands[0].rules?.set.pictures === "Real photos in daylight", "the store holds the rule");
  const read = tool("get_brand_rules", { brand: "initech" }).value;
  check(read?.rules.pictures === "Real photos in daylight" && !!read.revision, "an AI app reads it");
  const without = tool("create_post", { brand: "initech", id: "no-rules", date: "2026-11-13", language: "en", title: "Without the rules", rights: "own", files: [], entries: [{ platform: "x", files: [], text: "Hello", aiLabel: false }], sources: [], aiUsage: { voice: false, visuals: false, text: true } });
  check(without.error && without.text.includes("Real photos in daylight"), "a post without the rules' revision is refused");
  check(tool("suggest_brand_rules", { brand: "initech", pictures: "Flat drawings", why: "A test", revision: read.revision, agreed_in_chat: true }).value?.saved === false, "a yes in the chat does not save while the setting is off");
  await a.waitFor(`!!document.querySelector(".rules-proposal")`, "the proposal on the page").catch(async () => {
    await a.reload();
    await a.click(brandNav(t.page.brandSettings), "Brand settings");
  });
  await a.shot("rules");
  // A proposal takes no press in its first second, so the designer never answers one that came up under the pointer.
  await a.reload();
  await a.click(brandNav(t.page.brandSettings), "Brand settings");
  const accept = `__b(${L(t.rules.accept)}, document.querySelector(".rules-proposal"))`;
  await a.waitFor(`!!${accept}`, "the proposal after a reload");
  await sleep(1100);
  tool("suggest_brand_rules", { brand: "initech", pictures: "Photos from the web", why: "Another", revision: read.revision });
  await a.waitFor(`!!document.querySelector(".rules-proposal")?.innerText.includes("Photos from the web") && (${accept}.click(), true)`, "a press right as another proposal comes up");
  await sleep(500);
  check(rules().set.pictures === "Real photos in daylight" && !!rules().proposed, "the press as it came up accepted nothing");
  tool("suggest_brand_rules", { brand: "initech", pictures: "Flat drawings", why: "A test", revision: read.revision });
  await a.waitFor(`!!document.querySelector(".rules-proposal")?.innerText.includes("Flat drawings")`, "the first proposal again");
  await sleep(1100);
  await a.click(accept, "accept it");
  await stored((s) => s.brands[0].rules.set.pictures === "Flat drawings" && !s.brands[0].rules.proposed, "accepted, the store holds the new rule");
  await a.click(`document.querySelector(${L(`[aria-label="${t.toast.undo}: ${t.rules.changed}"]`)})`, "Undo");
  await stored((s) => s.brands[0].rules.set.pictures === "Real photos in daylight", "undone, the old rule is back");
  const revision = tool("get_brand_rules", { brand: "initech" }).value?.revision;
  check(rules().changed === undefined && revision === read.revision, "with the same revision as before");

  say("3. the morning summary");
  await a.click(nav(t.page.settings), "Settings");
  await a.waitFor(`!!document.getElementById("setting-morning-time")`, "the summary's time");
  await a.ev(`__set(document.getElementById("setting-morning-time"), "08:15")`);
  await stored((s) => s.settings.morningTime === "08:15", "the store holds 08:15");
  await a.click(`document.getElementById("setting-morning")`, "the switch");
  await stored((s) => s.settings.morningNotice === false, "the store holds the summary as off");
  check(await a.ev(`!document.getElementById("setting-morning-time")`), "the time leaves with the switch off");
  await a.click(`document.getElementById("setting-morning")`, "the switch again");
  await stored((s) => s.settings.morningNotice === true && s.settings.morningTime === "08:15", "on again with 08:15 kept");
  await a.shot("settings");

  say("4. Help");
  await a.click(nav(t.page.help), "Help");
  const ids = Object.keys(t.help.guides);
  await a.click(`document.querySelectorAll(".guide-row")[0]`, "the first guide");
  check(await a.ev(`document.querySelectorAll(".guide-row").length === ${ids.length} && document.querySelector("aside.panel")?.innerText.includes(document.querySelector(".guide-row").innerText.split(String.fromCharCode(10))[0])`), `${ids.length} guides; the first opens in the panel`);
  await a.shot("help");
  const guides = tool("list_guides");
  check(L(guides.value?.map((g) => g.id).sort()) === L([...ids].sort()), "an AI app lists the same guides");
  check(guides.value?.every((g) => tool("get_guide", { id: g.id }).value?.text.length > 500), "and reads each one");

  say("5. a post that repeats one already shared");
  await a.click(brandNav(t.page.today), "Today");
  await a.click(`[...document.querySelectorAll(".share-row-main")].find((r) => / X /.test(" " + r.innerText.replace(/\\s+/g, " ") + " "))`, "an X row");
  await a.click(`__b(${L(t.share.mark)}, document.querySelector("aside.panel"))`, "mark it shared");
  await stored((s) => s.records.length === 1, "one record");
  const id = store().records[0].share.split("/")[1];
  const listed = readManifest(id);
  const text = listed.entries.find((e) => e.platform === "x").text;
  const made = tool("create_post", { brand: "initech", rules: revision, id: "repeat-test", date: "2026-11-13", language: "en", title: "The same words again", rights: "own", files: [], entries: [{ platform: "x", files: [], text, aiLabel: false }], sources: [], aiUsage: { voice: false, visuals: false, text: true } });
  check(!made.error, `an AI app writes the same text as a new post (${made.text.slice(0, 160)})`);
  await a.reload();
  await a.click(brandNav(t.page.approval), "Approval");
  await a.click(`[...document.querySelectorAll("button, [role=button]")].find((b) => b.innerText.includes("The same words again"))`, "the new post's row");
  await a.waitFor(`document.body.innerText.includes(${L(t.repeat.same)})`, "the repeat warning").then(() => check(true, `the card says «${t.repeat.same}»`), (e) => check(false, String(e)));
  check(await a.ev(`document.querySelector(".approval-row-selected .approval-risk").textContent === ${L(t.approval.repeat)}`), `its row says «${t.approval.repeat}»`);
  await a.shot("repeat");
  check(!tool("withdraw_post", { brand: "initech", id: "repeat-test" }).error, "the AI app takes its post back");
} catch (e) {
  ok = false;
  say(`ERROR: ${e.stack ?? e}`);
  await a?.shot("error").catch(() => {});
} finally {
  a?.close();
}
say(`RESULT: ${ok ? "pass" : "FAIL"}`);
writeFileSync(OUT, lines.join("\n") + "\n", "utf8");
process.exit(ok ? 0 : 1);

function readManifest(id) {
  const all = execFileSync("git", ["-C", APP, "ls-files", "../../contracts/fixtures/initech"], { encoding: "utf8" }).split("\n").filter((f) => f.endsWith("manifest.json"));
  for (const f of all) {
    try {
      const m = JSON.parse(readFileSync(join(APP, f), "utf8"));
      if (m.id === id) return m;
    } catch {
      // The fixtures hold a broken manifest on purpose.
    }
  }
  throw new Error(`no fixture ${id}`);
}
