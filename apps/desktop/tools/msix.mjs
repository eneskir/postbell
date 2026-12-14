// Builds the Microsoft Store package: `npm run msix` (clean tree), `npm run msix -- --allow-dirty` for a trial, and
// `--no-build` to pack the exe already in target/release. Postbell is a Tauri exe that Tauri cannot pack as MSIX, so this
// lays out the package by hand: the exe, msix/assets and the manifest, then resources.pri (makepri) and the .msix
// (makeappx). The Store signs the package; the unsigned layout in target/release/msix/layout installs locally with
// `Add-AppxPackage -Register <layout>\AppxManifest.xml` when Windows' developer mode is on.
import { execFileSync, execSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fillManifest, IDENTITY, msixVersion, publisherDisplayName } from "./msix-manifest.mjs";

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cargoBin = join(process.env.USERPROFILE ?? "", ".cargo", "bin");
const env = { ...process.env, PATH: existsSync(cargoBin) ? `${cargoBin}${delimiter}${process.env.PATH ?? ""}` : process.env.PATH };
const sh = (cmd) => execSync(cmd, { cwd: APP, env, stdio: "inherit" });
const out = (cmd, args) => execFileSync(cmd, args, { cwd: APP, env, encoding: "utf8" }).trim();
const fail = (message) => {
  console.error(`msix: ${message}`);
  process.exit(1);
};

// The newest Windows SDK that has both tools.
function sdkTool(name) {
  const root = join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Windows Kits", "10", "bin");
  const versions = existsSync(root) ? readdirSync(root).filter((v) => /^10\.\d+\.\d+\.\d+$/.test(v)) : [];
  versions.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  for (const v of versions.reverse()) {
    const path = join(root, v, "x64", name);
    if (existsSync(path)) return path;
  }
  fail(`${name} not found; install the Windows SDK (App Certification Kit and MSIX packaging tools)`);
}

const dirty = out("git", ["status", "--porcelain", "--untracked-files=all"]);
if (dirty && !process.argv.includes("--allow-dirty")) fail("the working tree is not clean; commit, or pass --allow-dirty for a trial:\n" + dirty);
const commit = out("git", ["rev-parse", "--short=10", "HEAD"]) + (dirty ? " (dirty tree)" : "");
const version = msixVersion(JSON.parse(readFileSync(join(APP, "package.json"), "utf8")).version);

if (!process.argv.includes("--no-build")) {
  sh("npm run check");
  sh("npx --no-install tauri build --ci --no-bundle");
}

const release = join(APP, "src-tauri", "target", "release");
const exe = join(release, "postbell.exe");
if (!existsSync(exe)) fail(`no exe at ${exe}; run without --no-build`);
const info = JSON.parse(out("powershell", ["-NoProfile", "-NonInteractive", "-Command", `(Get-Item -LiteralPath '${exe}').VersionInfo | Select-Object FileVersion | ConvertTo-Json -Compress`]));
if (!version.startsWith(String(info.FileVersion ?? "").replace(/\.0$/, ""))) fail(`the exe is version ${info.FileVersion}, the package ${version}; rebuild without --no-build`);

const work = join(release, "msix");
const layout = join(work, "layout");
rmSync(work, { recursive: true, force: true });
mkdirSync(layout, { recursive: true });
copyFileSync(exe, join(layout, "postbell.exe"));
cpSync(join(APP, "msix", "assets"), join(layout, "assets"), { recursive: true });
const template = readFileSync(join(APP, "msix", "AppxManifest.template.xml"), "utf8");
writeFileSync(join(layout, "AppxManifest.xml"), fillManifest(template, { ...IDENTITY, version, publisherDisplayName: publisherDisplayName(JSON.parse(readFileSync(join(APP, "src-tauri", "tauri.conf.json"), "utf8"))) }));

// resources.pri maps each image name to its scale and target size variants; without it Windows shows only the base names.
const makepri = sdkTool("makepri.exe");
const priconfig = join(work, "priconfig.xml");
execFileSync(makepri, ["createconfig", "/cf", priconfig, "/dq", "en-US_tr-TR", "/pv", "10.0.0", "/o"], { stdio: "pipe" });
// One package, not a bundle: keep every variant in resources.pri instead of the per-scale resource packs makepri splits off.
writeFileSync(priconfig, readFileSync(priconfig, "utf8").replace(/<packaging>[\s\S]*?<\/packaging>/, ""));
execFileSync(makepri, ["new", "/pr", layout, "/cf", priconfig, "/mn", join(layout, "AppxManifest.xml"), "/of", join(layout, "resources.pri"), "/o"], { stdio: "pipe" });

const file = join(work, `Postbell_${version}_x64.msix`);
execFileSync(sdkTool("makeappx.exe"), ["pack", "/d", layout, "/p", file, "/o"], { stdio: "pipe" });

const files = readdirSync(layout, { recursive: true }).length;
console.log(
  `\nmsix: ${file}\n  ${IDENTITY.name} ${version}, ${IDENTITY.publisher}, commit ${commit}\n` +
    `  ${(statSync(file).size / 1024 / 1024).toFixed(2)} MB, ${files} files and folders in the layout\n  layout ${layout}`,
);
