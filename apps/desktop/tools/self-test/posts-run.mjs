// Writes a post in the release postbell.exe, edits it, and checks each time what is on disk: the package, its files byte
// for byte, the marker and the decision. The brand folder is a copy of the Initech fixtures. Nothing is removed: that
// would put a folder in the user's Recycle Bin.
//   node apps/desktop/tools/self-test/posts-run.mjs <evidence file>
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
if (!OUT) throw new Error("usage: node tools/self-test/posts-run.mjs <evidence file>");
const EXE = join(APP, "src-tauri/target/release/postbell.exe");
const PORT = 9343;

const base = join(tmpdir(), `postbell-posts-run-${Date.now()}`);
const data = join(base, "data");
mkdirSync(data, { recursive: true });
const FIX = join(base, "initech").replaceAll("\\", "/");
cpSync(join(APP, "..", "..", "contracts/fixtures/initech"), FIX, { recursive: true });
const account = (network, times) => ({ id: `initech-${network}`, brand: "initech", network, handle: "@initech", language: "en", times });
writeFileSync(
  join(data, "store.json"),
  JSON.stringify({
    version: 1,
    brands: [{ id: "initech", name: "Initech", sticker: "camera", folder: FIX }],
    groups: [],
    accounts: [account("x", { x: "23:58" }), account("instagram", { "instagram-post": "23:59" })],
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
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (path) => JSON.parse(readFileSync(path, "utf8"));

const p = spawn(EXE, ["--self-test", join(base, "r.json"), "--self-test-stay", "--data-dir", data], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: webviewArgs(`--remote-debugging-port=${PORT}`) },
  stdio: "ignore",
});
try {
  const { ev } = await connect(await findPage(PORT, 100));
  const waitFor = async (expr, what, ms = 20000) => {
    for (let at = 0; at < ms; at += 100) {
      if (await ev(expr).catch(() => false)) return;
      await sleep(100);
    }
    throw new Error(`timed out: ${what}; page: ${await ev(`document.querySelector("aside.panel")?.innerText ?? document.body.innerText.slice(0, 400)`)}`);
  };
  const button = (within, label) => `[...document.querySelectorAll(${L(`${within} button`)})].find((b) => b.innerText.trim() === ${L(label)} && !b.disabled)`;
  const press = async (within, label) => {
    await waitFor(`!!${button(within, label)}`, `button «${label}»`);
    await ev(`${button(within, label)}.click()`);
  };
  const type = (id, value) => ev(`(() => { const e = document.getElementById(${L(id)}); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), "value").set.call(e, ${L(value)}); e.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  // Noise does not compress, so a large picture is sent in more than one part. Returns each file's sha256.
  const drop = (files) =>
    ev(`(async () => {
      const dt = new DataTransfer();
      const out = {};
      for (const [name, side] of ${L(files)}) {
        const c = new OffscreenCanvas(side, side);
        const g = c.getContext("2d");
        const d = g.createImageData(side, side);
        for (let i = 0; i < d.data.length; i += 65536) crypto.getRandomValues(d.data.subarray(i, i + 65536));
        for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255;
        g.putImageData(d, 0, 0);
        const f = new File([await c.convertToBlob()], name, { type: "image/png" });
        out[name] = { sha: [...new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()))].map((x) => x.toString(16).padStart(2, "0")).join(""), size: f.size };
        dt.items.add(f);
      }
      document.querySelector("aside.panel").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
      return out;
    })()`);
  const shown = (n) => `(() => { const i = [...document.querySelectorAll(".post-file img")]; return i.length === ${n} && i.every((x) => x.complete && x.naturalWidth > 0); })()`;

  say("1. a new post with a small and a large picture");
  await waitFor(`!!document.querySelector('.nav-row[data-brand-page="initech"]')`, "Initech's page rows");
  await ev(`[...document.querySelectorAll('.nav-row[data-brand-page="initech"]')].find((b) => b.innerText.trim() === ${L(t.page.contents)}).click()`);
  await press("main", t.post.new);
  await waitFor(`!!document.getElementById("post-text")`, "the form");
  const given = await drop([["Deniz Feneri 1.png", 400], ["Deniz Feneri 2.png", 2000]]);
  say(`  files: ${L(given)}`);
  check(given["Deniz Feneri 2.png"].size > 8 * 1024 * 1024, "the large picture is over one 8 MB part");
  await waitFor(shown(2), "both pictures in the form (the content policy lets them show)");
  await type("post-text", "The lighthouse nobody lit\n\nÜç baskı, tek gece.");
  await press("aside.panel", t.post.toCalendar);
  await waitFor(`!document.querySelector("aside.panel")`, "the save");
  const [id, ...others] = readdirSync(join(FIX, "posts"));
  check(others.length === 0, `one post folder: posts/${id}`);
  const dir = join(FIX, "posts", id);
  say(`  on disk: ${readdirSync(dir).join(", ")}`);
  const manifest = json(join(dir, "manifest.json"));
  const names = manifest.files.map((f) => f.path);
  check(sha(readFileSync(join(dir, names[0]))) === given["Deniz Feneri 1.png"].sha, `${names[0]} is the small picture byte for byte`);
  check(sha(readFileSync(join(dir, names[1]))) === given["Deniz Feneri 2.png"].sha, `${names[1]} is the large picture byte for byte`);
  check(manifest.schemaVersion === 2 && manifest.id === id && manifest.brand === "initech", "a version 2 manifest with the brand and the folder's id");
  check(L(manifest).includes("Üç baskı, tek gece."), "the text with its Turkish letters");
  check(existsSync(join(dir, "postbell-post.json")), "the marker");
  check(!readdirSync(dir).some((f) => /tmp|part/i.test(f)), "no temporary file left");
  check(json(join(dir, "postbell-decision.json")).history.at(-1).state === "approved", "approved in the decision file");
  await waitFor(`[...document.querySelectorAll(".share-row-main")].some((r) => r.innerText.includes("The lighthouse nobody lit"))`, "the post in Contents");

  say("2. an edit: a new text, the small picture out, another in");
  await ev(`[...document.querySelectorAll(".share-row-main")].find((r) => r.innerText.includes("The lighthouse nobody lit")).click()`);
  await press("aside.panel", t.post.edit);
  await waitFor(shown(2), "both saved pictures in the form");
  await ev(`document.querySelector(".post-file-remove").click()`);
  const second = await drop([["Deniz Feneri 1.png", 300]]);
  await waitFor(shown(2), "the new picture");
  await type("post-text", "The lighthouse, lit at last");
  await press("aside.panel", t.post.save);
  await waitFor(`!document.querySelector("aside.panel")`, "the save");
  const edited = json(join(dir, "manifest.json"));
  say(`  on disk: ${readdirSync(dir).join(", ")}; in the manifest: ${edited.files.map((f) => f.path).join(", ")}`);
  check(edited.files.length === 2 && edited.files[0].path === names[1], "the large picture is first now");
  check(sha(readFileSync(join(dir, edited.files[1].path))) === second["Deniz Feneri 1.png"].sha, "the new picture byte for byte");
  check(edited.files[1].path !== names[0], "the new picture has a name of its own, though the file was named the same");
  check(L(edited).includes("The lighthouse, lit at last") && !L(edited).includes("nobody lit\\n"), "the new text, and not the old");
  check(json(join(dir, "postbell-decision.json")).history.at(-1).state === "approved", "still approved");

  say("3. a post another program changed while the form was open");
  await waitFor(`[...document.querySelectorAll(".share-row-main")].some((r) => r.innerText.includes("lit at last"))`, "the edited post in Contents");
  await ev(`[...document.querySelectorAll(".share-row-main")].find((r) => r.innerText.includes("lit at last")).click()`);
  await press("aside.panel", t.post.edit);
  await waitFor(`!!document.getElementById("post-text")`, "the form");
  const other = L(edited).replaceAll("lit at last", "lit by someone else");
  writeFileSync(join(dir, "manifest.json"), other);
  await type("post-text", "My own words");
  await press("aside.panel", t.post.save);
  await waitFor(`!!${button("aside.panel", t.post.reopen)}`, "the refusal");
  check(readFileSync(join(dir, "manifest.json"), "utf8") === other, "the other program's text is not written over");
  await press("aside.panel", t.post.reopen);
  await waitFor(`document.getElementById("post-text")?.value.includes("lit by someone else")`, "the new version in the form");
  check(true, "the form opens the new version");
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
