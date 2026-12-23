// Runs a weekly session in the release postbell.exe: the window shrinks and stays above the others, a post is marked as
// scheduled, and the window goes back to its size and place. The app stays hidden, and nothing is dragged or copied: that
// would need the mouse and change the user's clipboard.
//   node apps/desktop/tools/self-test/session-run.mjs <evidence file>
import { execFileSync, spawn } from "node:child_process";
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
const HERE = dirname(fileURLToPath(import.meta.url));
const APP = resolve(HERE, "../..");
const OUT = process.argv[2];
if (!OUT) throw new Error("usage: node tools/self-test/session-run.mjs <evidence file>");
const PORT = 9344;

// Today, so the post is in the week the Calendar opens on, one minute before midnight, so its time is still ahead.
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const base = join(tmpdir(), `postbell-session-run-${Date.now()}`);
const data = join(base, "data");
mkdirSync(data, { recursive: true });
const folder = join(base, "initech");
const pkg = join(folder, today, "green-sky");
cpSync(join(APP, "..", "..", "contracts/fixtures/initech/2026-11-13/green-sky"), pkg, { recursive: true });
const manifest = join(pkg, "manifest.json");
writeFileSync(manifest, readFileSync(manifest, "utf8").replaceAll("2026-11-13", today), "utf8");
const account = (network, times) => ({ id: `initech-${network}`, brand: "initech", network, handle: "@initech", language: "en", times });
writeFileSync(
  join(data, "store.json"),
  JSON.stringify({
    version: 1,
    brands: [{ id: "initech", name: "Initech", sticker: "camera", folder: folder.replaceAll("\\", "/") }],
    groups: [],
    accounts: [account("x", { x: "23:59" }), account("pinterest", { pinterest: "23:59" })],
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

const p = spawn(join(APP, "src-tauri/target/release/postbell.exe"), ["--self-test", join(base, "r.json"), "--self-test-stay", "--data-dir", data], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: webviewArgs(`--remote-debugging-port=${PORT}`) },
  stdio: "ignore",
});
const windowNow = () => {
  const [width, height, left, top, above] = execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(HERE, "window-state.ps1"), String(p.pid)], { encoding: "utf8" }).trim().split(" ");
  return { width: Number(width), height: Number(height), left: Number(left), top: Number(top), above: above === "True" };
};
try {
  const { ev } = await connect(await findPage(PORT, 100));
  const waitFor = async (expr, what) => {
    for (let at = 0; at < 20000; at += 100) {
      if (await ev(expr).catch(() => false)) return;
      await sleep(100);
    }
    throw new Error(`timed out: ${what}; page: ${await ev(`document.body.innerText.slice(0, 400)`)}`);
  };
  const button = (within, label) => `[...document.querySelectorAll(${L(`${within} button`)})].find((b) => b.innerText.trim() === ${L(label)} && !b.disabled)`;
  const press = async (within, label) => {
    await waitFor(`!!${button(within, label)}`, `button «${label}»`);
    await ev(`${button(within, label)}.click()`);
  };
  const inner = () => ev(`[innerWidth, innerHeight, devicePixelRatio]`);

  await waitFor(`!!document.querySelector('.nav-row[data-brand-page="initech"]')`, "Initech's page rows");
  await ev(`[...document.querySelectorAll('.nav-row[data-brand-page="initech"]')].find((b) => b.innerText.trim() === ${L(t.page.calendar)}).click()`);
  const before = windowNow();
  say(`before: ${L(before)}, page ${L(await inner())}`);
  check(!before.above, "an ordinary window before the session");

  await press("main", t.session.start);
  await waitFor(`!!document.querySelector(".session-bar")`, "the session's bar");
  await sleep(1000);
  const small = windowNow();
  const [width, height] = await inner();
  say(`session: ${L(small)}, page ${width} x ${height}`);
  check(small.above, "above the other windows");
  check(width === 400 && height <= 720 && height >= 560, "as small as the panel");
  check((await ev(`document.documentElement.scrollWidth`)) <= width, "nothing runs out of its side");
  check((await ev(`document.querySelector(".panel-eyebrow").innerText`)).startsWith("1"), `the first post: ${await ev(`document.querySelector(".panel-eyebrow").innerText`)}`);

  await press(".session-bar", t.share.scheduledIt);
  await waitFor(`document.querySelector(".panel-eyebrow").innerText.startsWith("2")`, "the second post");
  await sleep(1000);
  const records = JSON.parse(readFileSync(join(data, "store.json"), "utf8")).records;
  check(records.length === 1 && /^[0-9a-f]{16}$/.test(records[0].scheduled), `one post kept as scheduled: ${L(records)}`);
  await press(".session-bar", t.share.scheduledIt);
  await waitFor(`!document.querySelector(".session-bar")`, "the end of the session");
  // The package's Instagram post has no account here.
  const left = await ev(`[...document.querySelectorAll("aside.panel .share-mini")].map((e) => e.innerText)`);
  check(left.length === 1 && left[0].includes("Instagram"), `only the post without an account is left: ${L(left)}`);
  await press("aside.panel", t.session.exit);
  await waitFor(`!!document.querySelector(".calendar-grid")`, "the Calendar");
  await sleep(1000);
  const after = windowNow();
  say(`after: ${L(after)}, page ${L(await inner())}`);
  check(L(after) === L(before), "the window is back at its size and place, no longer above the others");
} catch (e) {
  ok = false;
  say(`ERROR ${e.message}`);
} finally {
  try {
    execFileSync("taskkill", ["/F", "/T", "/PID", String(p.pid)], { stdio: "ignore" });
  } catch {
    say("  the app had closed by itself");
  }
  say(ok ? "ALL PASS" : "FAILED");
  writeFileSync(OUT, lines.join("\n") + "\n", "utf8");
}
process.exit(ok ? 0 : 1);
