// Headless Edge with no window, on a free port and with a profile of its own, for the tools that look at the interface.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, findPage } from "./cdp.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Returns the page's `send` and `ev`, and `close`, which ends the browser and removes its profile; when the profile cannot
// be removed, `close` returns where it is.
export async function openEdge(args = []) {
  const exe = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
  if (!exe) throw new Error("Edge not found");
  // Edge's helper processes outlive `kill()` for seconds and keep the port and the profile: a run that reused them got the
  // previous run's browser, in that run's language.
  const port = await new Promise((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
  const profile = mkdtempSync(join(tmpdir(), "postbell-visual-edge-"));
  const proc = spawn(exe, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", ...args, "about:blank"], { stdio: "ignore" });
  const { ws, send, ev } = await connect(await findPage(port, 60));
  const close = async () => {
    // Edge asked to close takes its helper processes with it; killed, it leaves them behind for seconds with the profile's
    // files open.
    const closed = new Promise((r) => (proc.exitCode === null ? proc.once("exit", r) : r()));
    send("Browser.close").catch(() => {});
    await Promise.race([closed, sleep(10000)]);
    proc.kill();
    ws.close();
    for (let i = 0; existsSync(profile); i++) {
      try {
        rmSync(profile, { recursive: true, force: true });
      } catch {
        if (i === 40) return profile;
        await sleep(250);
      }
    }
    return null;
  };
  return { send, ev, close };
}
