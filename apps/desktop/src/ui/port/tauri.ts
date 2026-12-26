import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { parseAppInfo } from "../../core/app-info.ts";
import { parseBackupSaved, parseRestored } from "../../core/backup.ts";
import { parseBoardText, parseStoredImage } from "../../core/board.ts";
import { parseCrop, parseFoundCrops } from "../../core/crop.ts";
import { parseHashedFiles } from "../../core/fingerprint.ts";
import { parseFileStamp, parsePackageDirs } from "../../core/packages.ts";
import { parseProfiles } from "../../core/browsers.ts";
import { parseAlarmTarget, parsePortError, RESTORE_RESULTS, SHARE_OPEN_RESULTS, type Port, type PortResult } from "../../core/port.ts";
import { serializeStore } from "../../core/store.ts";
import { parseVaultStatus } from "../../core/vault.ts";
import { subscribe } from "./listen.ts";

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<PortResult<T>> {
  try {
    return { ok: true, value: await invoke<T>(cmd, args) };
  } catch (e) {
    return { ok: false, error: parsePortError(e) };
  }
}

// Sends a file: its bytes go as the raw request body, what it is as percent-encoded JSON in a header (`sent_file` in lib.rs).
async function send<T>(cmd: string, header: string, what: object, bytes: Uint8Array): Promise<PortResult<T>> {
  try {
    return { ok: true, value: await invoke<T>(cmd, bytes, { headers: { [header]: encodeURIComponent(JSON.stringify(what)) } }) };
  } catch (e) {
    return { ok: false, error: parsePortError(e) };
  }
}

export const tauriPort: Port = {
  async appInfo() {
    try {
      return parseAppInfo(await invoke<unknown>("app_info"));
    } catch {
      return { ok: false, code: "APP_INFO_UNAVAILABLE" };
    }
  },
  async ready(rendered) {
    await invoke("ready", { rendered });
  },
  async selfTest() {
    const r = await call<{ active?: unknown; add_record?: unknown }>("self_test_options");
    return r.ok ? { active: r.value.active === true, addRecord: r.value.add_record === true } : { active: false, addRecord: false };
  },
  packages: {
    async read(folder) {
      const r = await call<unknown>("packages_read", { folder });
      if (!r.ok) return r;
      const list = parsePackageDirs(r.value);
      return list ? { ok: true, value: list } : { ok: false, error: { code: "shell-unavailable", detail: "PACKAGES_SHAPE" } };
    },
    async hash(folder, dir, paths) {
      const r = await call<unknown>("packages_hash", { folder, dir, paths });
      if (!r.ok) return r;
      const hashed = parseHashedFiles(r.value, paths);
      return hashed ? { ok: true, value: hashed } : { ok: false, error: { code: "shell-unavailable", detail: "PACKAGES_HASH_SHAPE" } };
    },
  },
  decisions: {
    async write(folder, dir, change) {
      const r = await call<unknown>("decision_write", { folder, dir, change });
      if (!r.ok) return r;
      const stamp = parseFileStamp(r.value);
      return stamp ? { ok: true, value: stamp } : { ok: false, error: { code: "shell-unavailable", detail: "DECISION_WRITE_SHAPE" } };
    },
  },
  posts: {
    begin: (folder, brand, id) => call<void>("post_begin", { folder, brand, id }),
    async put({ folder, dir, name, offset, last }, bytes) {
      const r = await send<unknown>("post_put", "postbell-post", { folder, dir, name, offset, last }, bytes);
      if (!r.ok || !last) return r.ok ? { ok: true, value: null } : r;
      const stamp = parseFileStamp(r.value);
      return stamp ? { ok: true, value: stamp } : { ok: false, error: { code: "shell-unavailable", detail: "POST_PUT_SHAPE" } };
    },
    save: (folder, dir, manifest, previous, pages) => call<void>("post_save", { folder, dir, manifest, previous, pages }),
    discard: (folder, dir) => call<void>("post_discard", { folder, dir }),
    remove: (folder, dir) => call<void>("post_remove", { folder, dir }),
  },
  logos: {
    save: (folder, extension, bytes) => send<string>("logo_save", "postbell-logo", { folder, extension }, bytes),
  },
  fonts: {
    async list() {
      const r = await call<unknown>("fonts_list");
      if (!r.ok) return r;
      return Array.isArray(r.value) && r.value.every((n) => typeof n === "string") ? { ok: true, value: r.value } : { ok: false, error: { code: "shell-unavailable", detail: "FONTS_SHAPE" } };
    },
  },
  files: {
    // The shell reads only the path; the query makes a changed file another address (`files.url` in `port.ts`).
    url: (folder, path, { size, modifiedMs }) => `${convertFileSrc(`${folder.replace(/[\\/]+$/, "")}/${path}`, "postbell-file")}?v=${size}-${modifiedMs}`,
    reveal: (folder, files) => call<void>("file_reveal", { folder, files }),
    async drag(folder, files) {
      const r = await call<unknown>("files_drag", { folder, files });
      return r.ok ? { ok: true, value: r.value === true } : r;
    },
    copy: (folder, files) => call<void>("files_copy", { folder, files }),
    async restore(folder, path) {
      const r = await call<unknown>("file_restore", { folder, path });
      if (!r.ok) return r;
      const v = RESTORE_RESULTS.find((x) => x === r.value);
      return v ? { ok: true, value: v } : { ok: false, error: { code: "shell-unavailable", detail: `file_restore: ${JSON.stringify(r.value)}` } };
    },
  },
  links: {
    async openSharePage(platform, text, { page, opensIn }) {
      const r = await call<unknown>("share_page_open", { platform, text, page: page ?? null, opensIn: opensIn ?? null });
      if (!r.ok) return r;
      const v = SHARE_OPEN_RESULTS.find((x) => x === r.value);
      return v ? { ok: true, value: v } : { ok: false, error: { code: "shell-unavailable", detail: `share_page_open: ${JSON.stringify(r.value)}` } };
    },
    async profiles() {
      const r = await call<unknown>("browser_profiles");
      return r.ok ? { ok: true, value: parseProfiles(r.value) } : r;
    },
    openPost: (platform, url) => call<void>("post_open", { platform, url }),
  },
  dialogs: {
    async pickFolder() {
      const r = await call<unknown>("dialog_pick_folder");
      if (!r.ok) return r;
      return r.value === null || typeof r.value === "string" ? { ok: true, value: r.value } : { ok: false, error: { code: "shell-unavailable", detail: "DIALOG_SHAPE" } };
    },
  },
  window: {
    minimize: () => getCurrentWindow().minimize(),
    toggleMaximize: () => getCurrentWindow().toggleMaximize(),
    close: () => getCurrentWindow().close(),
    session: async (on) => void (await call<void>("session_window", { on })),
  },
  alarms: {
    // Sent as JSON text so the shell parses it and logs a bad plan instead of failing the call.
    set: (plan) => call<void>("alarms_set", { plan: JSON.stringify(plan) }),
    onOpen: (open) => subscribe("alarm-open", (payload) => open(parseAlarmTarget(payload))),
  },
  tray: {
    set: (texts, hideOnClose) => call<void>("tray_set", { texts: JSON.stringify(texts), hideOnClose }),
  },
  autostart: {
    set: (on) => call<void>("autostart_set", { on }),
  },
  boards: {
    async read(board) {
      const r = await call<unknown>("board_read", { board });
      if (!r.ok) return r;
      const t = parseBoardText(r.value);
      return t ? { ok: true, value: t } : { ok: false, error: { code: "shell-unavailable", detail: "BOARD_READ_SHAPE" } };
    },
    write: (board, text, previous) => call<string>("board_write", { board, text, previous }),
    remove: (board) => call<void>("board_remove", { board }),
    // The bytes go as the raw request body (`board_image_put` in lib.rs).
    async putImage(bytes) {
      try {
        const s = parseStoredImage(await invoke<unknown>("board_image_put", bytes));
        return s ? { ok: true, value: s } : { ok: false, error: { code: "shell-unavailable", detail: "BOARD_IMAGE_SHAPE" } };
      } catch (e) {
        return { ok: false, error: parsePortError(e) };
      }
    },
    imageUrl: (file) => convertFileSrc(`board-image/${file}`, "postbell-file"),
  },
  crops: {
    async find(folder, dir, paths) {
      const r = await call<unknown>("crops_find", { folder, dir, paths });
      if (!r.ok) return r;
      const list = parseFoundCrops(r.value, paths.length);
      return list ? { ok: true, value: list } : { ok: false, error: { code: "shell-unavailable", detail: "CROPS_FIND_SHAPE" } };
    },
    // The bytes go as the raw request body, the page as percent-encoded JSON in a header (`crop_put` in lib.rs).
    async put({ folder, dir, path, stamp, x, y, w, h }, bytes) {
      try {
        const target = encodeURIComponent(JSON.stringify({ folder, dir, path, stamp, x, y, w, h }));
        const c = parseCrop(await invoke<unknown>("crop_put", bytes, { headers: { "postbell-crop": target } }));
        return c ? { ok: true, value: c } : { ok: false, error: { code: "shell-unavailable", detail: "CROP_PUT_SHAPE" } };
      } catch (e) {
        return { ok: false, error: parsePortError(e) };
      }
    },
    remove: (source) => call<void>("crop_remove", { source }),
    url: (file) => convertFileSrc(`crop/${file}`, "postbell-file"),
    reveal: (file) => call<void>("crop_reveal", { file }),
  },
  data: {
    save: (name, text) => call<string | null>("data_save", { name, text }),
    open: () => call<string | null>("data_open"),
    keep: () => call<void>("data_keep"),
    removeAll: () => call<void>("data_remove_all"),
  },
  vault: {
    async status(accounts) {
      const r = await call<unknown>("vault_status", { accounts });
      if (!r.ok) return r;
      const list = parseVaultStatus(r.value);
      return list ? { ok: true, value: list } : { ok: false, error: { code: "shell-unavailable", detail: "VAULT_STATUS_SHAPE" } };
    },
    write: (account, { password, codes, replace }) => call<void>("vault_write", { account, password, codes, replace }),
    async password(account) {
      const r = await call<unknown>("vault_password", { account });
      if (!r.ok) return r;
      return typeof r.value === "string" ? { ok: true, value: r.value } : { ok: false, error: { code: "shell-unavailable", detail: "VAULT_PASSWORD_SHAPE" } };
    },
    copy: (account) => call<void>("vault_copy", { account }),
    remove: (account) => call<void>("vault_delete", { account }),
  },
  backup: {
    async save(accounts, passphrase, today) {
      const r = await call<unknown>("vault_backup", { accounts, passphrase, today });
      if (!r.ok || r.value === null) return r as PortResult<null>;
      const saved = parseBackupSaved(r.value);
      return saved ? { ok: true, value: saved } : { ok: false, error: { code: "shell-unavailable", detail: "BACKUP_SAVED_SHAPE" } };
    },
    async pick() {
      const r = await call<unknown>("backup_pick");
      if (!r.ok) return r;
      return r.value === null || typeof r.value === "string" ? { ok: true, value: r.value } : { ok: false, error: { code: "shell-unavailable", detail: "BACKUP_PICK_SHAPE" } };
    },
    async restore(passphrase, accounts) {
      const r = await call<unknown>("vault_restore", { passphrase, accounts });
      if (!r.ok) return r;
      const done = parseRestored(r.value);
      return done ? { ok: true, value: done } : { ok: false, error: { code: "shell-unavailable", detail: "RESTORED_SHAPE" } };
    },
  },
  store: {
    async load() {
      const r = await call<{ path?: unknown; text?: unknown; rev?: unknown }>("store_load");
      if (!r.ok) return r;
      const { path, text, rev } = r.value;
      if (typeof path !== "string" || !(text === null || typeof text === "string") || !(rev === null || typeof rev === "string") || (text === null) !== (rev === null)) {
        return { ok: false, error: { code: "shell-unavailable", detail: "STORE_LOAD_SHAPE" } };
      }
      return { ok: true, value: { path, text, rev } };
    },
    stamp: async () => {
      const r = await call<unknown>("store_stamp");
      return !r.ok || r.value === null || typeof r.value === "string" ? (r as PortResult<string | null>) : { ok: false, error: { code: "shell-unavailable", detail: "STORE_STAMP_SHAPE" } };
    },
    save: async (store, previous) => {
      const r = await call<unknown>("store_save", { text: serializeStore(store), previous });
      return !r.ok || typeof r.value === "string" ? (r as PortResult<string>) : { ok: false, error: { code: "shell-unavailable", detail: "STORE_SAVE_SHAPE" } };
    },
    backup: () => call<string>("store_backup"),
  },
};
