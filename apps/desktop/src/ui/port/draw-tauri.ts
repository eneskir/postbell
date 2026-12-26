import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { DrawPort } from "../draw-app.ts";

export const drawTauriPort: DrawPort = {
  job: () => invoke("draw_job"),
  url: (folder, name) => convertFileSrc(`${folder}/${name}`, "postbell-file"),
  page: (n, bytes) => invoke("draw_page", bytes, { headers: { "postbell-page": String(n) } }),
  done: (answer) => invoke("draw_done", { answer }),
};
