import "./fonts.css";
import "./tokens.gen.css";
import "./layout.css";
import "./styles.css";
import "./shell.css";
import "./components.css";
import "./today.css";
import "./contents.css";
import "./calendar.css";
import "./approval.css";
import "./history.css";
import "./board.css";
import "./share-panel.css";
import "./accounts.css";
import "./post.css";
import "./help.css";
import "./look.css";
import "./large.css";
import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { resolveLanguage } from "../core/language.ts";
import { App } from "./App.tsx";
import { tauriPort } from "./port/tauri.ts";
import { setLanguage } from "./text.ts";

// Windows' language until the store is read, or until the shell names setup's language.
setLanguage(resolveLanguage("system", navigator.languages));

const inTauri = "__TAURI_INTERNALS__" in window;
const label = inTauri ? getCurrentWindow().label : null;
const setup = inTauri ? label === "setup" : new URLSearchParams(location.search).has("setup");

async function app(): Promise<ReactNode> {
  if (setup) {
    const { SetupApp } = await import("./setup-app.tsx");
    const port = inTauri ? (await import("./port/setup-tauri.ts")).setupTauriPort : (await import("./port/setup-fake.ts")).setupFakePort;
    return <SetupApp port={port} />;
  }
  const port = inTauri ? tauriPort : (await import("./port/fake.ts")).fakePort;
  return <App port={port} />;
}

// A file or link dropped where nothing takes it would open in place of the app; text dragged into a field still lands there.
for (const kind of ["dragover", "drop"] as const) {
  window.addEventListener(kind, (e) => {
    if (e.defaultPrevented) return;
    const field = e.target instanceof Element && e.target.closest("input, textarea") !== null;
    if (field && !e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
  });
}

if (label === "draw") {
  // The window of `postbell --draw`: never shown, it draws one job's pages and ends.
  const [{ runDraw }, { drawTauriPort }] = await Promise.all([import("./draw-app.ts"), import("./port/draw-tauri.ts")]);
  await runDraw(drawTauriPort);
} else {
  const root = document.getElementById("root");
  if (!root) throw new Error("UI_ROOT_MISSING");
  createRoot(root).render(<StrictMode>{await app()}</StrictMode>);
}
