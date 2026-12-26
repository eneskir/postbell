import type { AppInfo, ParseResult } from "./app-info.ts";
import type { BackupAccount, BackupSaved, Restored } from "./backup.ts";
import type { BoardName, BoardText, StoredImage } from "./board.ts";
import type { BrowserProfile, FoundProfile } from "./browsers.ts";
import type { Crop, CropTarget } from "./crop.ts";
import type { HashedFile } from "./fingerprint.ts";
import type { Platform } from "./manifest.ts";
import type { FileStamp, PackageDir } from "./packages.ts";
import type { AccountId, BrandId, ShareId } from "./shares.ts";
import type { StoreFile } from "./store.ts";
import type { Sha256 } from "./sha256.ts";
import type { LocalDate } from "./time.ts";
import type { VaultChange, VaultStatus } from "./vault.ts";

// The app and the setup windows share it.
export interface ReadyPort {
  // The first frame is drawn; the shell shows the window. `rendered` is recorded only in self-test mode.
  ready(rendered: string): Promise<void>;
}

export interface Port extends ReadyPort {
  appInfo(): Promise<ParseResult<AppInfo>>;
  // Self-test mode (real shell only): the UI adds a test record and the shell keeps the window hidden.
  selfTest(): Promise<{ readonly active: boolean; readonly addRecord: boolean }>;
  readonly packages: {
    // Reads only a registered brand folder; any other path gives `folder-not-registered`.
    read(folder: string): Promise<PortResult<readonly PackageDir[]>>;
    // Hashes files of the package at `dir` as `read` gives it, one answer per path in order; a path leading out of the package,
    // also through a link, refuses the whole call with `folder-not-registered`.
    hash(folder: string, dir: string, paths: readonly string[]): Promise<PortResult<readonly HashedFile[]>>;
  };
  readonly decisions: {
    // Replaces `postbell-decision.json` of the package at `dir` by a temp file and one rename, with the containment of `packages.hash`;
    // returns the written file's stamp, the `previous` of the next write.
    write(folder: string, dir: string, change: DecisionWrite): Promise<PortResult<FileStamp>>;
  };
  // Posts written in Postbell, each a package in the brand folder's `posts` (`src-tauri/src/posts.rs`). Only a folder with
  // Postbell's marker is written, and only with the file names of a package; `dir` is as `packages.read` gives it.
  readonly posts: {
    // Makes the empty folder of a new post; one that is there gives `post-exists`.
    begin(folder: string, brand: string, id: string): Promise<PortResult<void>>;
    // Adds a part to a file of the post, in order from offset 0; a finished file is never written over. The last part
    // answers with the file's stamp, the others with null.
    put(part: PostPart, bytes: Uint8Array): Promise<PortResult<FileStamp | null>>;
    // Writes the manifest, after which the scan finds the post. `previous`: the manifest's stamp as last scanned, null for a
    // new post; a file on disk that differs gives `post-changed`. `pages`: the pages file of a post whose pages were
    // corrected, null to leave it as it is.
    save(folder: string, dir: string, manifest: string, previous: FileStamp | null, pages: string | null): Promise<PortResult<void>>;
    // Removes a new post that has no manifest yet.
    discard(folder: string, dir: string): Promise<PortResult<void>>;
    // Moves the post to the Recycle Bin.
    remove(folder: string, dir: string): Promise<PortResult<void>>;
  };
  // The logo on a brand's pages, one file in the brand's folder (`src-tauri/src/logo.rs`).
  readonly logos: {
    // Replaces the brand's logo and answers with the file's name; no picture or more than 5 MB gives `logo-invalid`.
    save(folder: string, extension: LogoExtension, bytes: Uint8Array): Promise<PortResult<string>>;
  };
  // The names of the fonts on this computer, in order; the window tries each before it offers it.
  readonly fonts: { list(): Promise<PortResult<readonly string[]>> };
  // `path` is relative to the brand folder, with "/"; the shell serves only registered brand folders.
  readonly files: {
    // `stamp`: the file as last scanned. It is part of the address, so a file replaced under the same name is loaded again and
    // a picture on screen is always the one a decision covers.
    url(folder: string, path: string, stamp: FileStamp): string;
    // Opens Explorer with the first file selected; a missing file gives `file-missing`, a path outside the folder is refused.
    // `files` are all that are picked there, each with its `stamp`, null when the scan did not find it: when one is not the
    // file last scanned, the answer is `file-changed` and nothing opens.
    reveal(folder: string, files: readonly { readonly path: string; readonly stamp: FileStamp | null }[]): Promise<PortResult<void>>;
    // Gives the files to another program: `drag` takes over the drag the pointer has begun and answers whether a program
    // took them, `copy` puts them on the clipboard. Checked as in `reveal`.
    drag(folder: string, files: readonly HandedFile[]): Promise<PortResult<boolean>>;
    copy(folder: string, files: readonly HandedFile[]): Promise<PortResult<void>>;
    // Copies a file picked in the Windows file dialog into the package under its manifest name, never overwriting.
    // The picked path never reaches the UI; another extension gives `file-type`.
    restore(folder: string, path: string): Promise<PortResult<RestoreResult>>;
  };
  // Opens the platform's share page in the default browser (URLs in `src-tauri/src/open.rs`); only X, Threads and Bluesky take the text. `text-dropped`: the text did not fit the URL.
  // `page`: a Facebook Page's handle, whose own page opens, as Facebook has no share page that takes text.
  // `opensIn`: the browser profile the page opens in; `profile-missing` when it is gone, and then nothing opens.
  readonly links: {
    openSharePage(platform: Platform, text: string, to: { readonly page?: string; readonly opensIn?: BrowserProfile }): Promise<PortResult<ShareOpenResult>>;
    // The profiles of the browsers on this computer: their folders and names, nothing else in them is read.
    profiles(): Promise<PortResult<readonly FoundProfile[]>>;
    // A post link from the store; the shell opens it only on the platform's own site (`post_url` in `src-tauri/src/open.rs`).
    openPost(platform: Platform, url: string): Promise<PortResult<void>>;
  };
  // The OS folder picker; null when cancelled. The picked folder stays unreadable until it is in the store (`packages.read` allow list).
  readonly dialogs: {
    pickFolder(): Promise<PortResult<string | null>>;
  };
  // Dragging, double-click maximize and snapping come from `data-tauri-drag-region`, not from the port.
  readonly window: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<void>;
    close(): Promise<void>;
    // The weekly session's small window, above the others; false brings the window back to where it was.
    session(on: boolean): Promise<void>;
  };
  // `set` takes the whole list on every change. A notification click focuses the window and reports its target, null for a grouped one (Home).
  readonly alarms: {
    set(plan: AlarmPlan): Promise<PortResult<void>>;
    onOpen(open: (target: AlarmTarget | null) => void): () => void;
  };
  // The first call creates the tray icon, later calls update it. While it exists and `hideOnClose` is on («Kapatınca bildirim alanına küçült»),
  // closing hides the window and the app keeps running; off, closing quits (`src-tauri/src/tray.rs`).
  readonly tray: {
    set(texts: TrayTexts, hideOnClose: boolean): Promise<PortResult<void>>;
  };
  // «Bilgisayar açılınca başlat»: starts the app at sign-in, hidden in the tray (`src-tauri/src/autostart.rs`). In a Store package
  // `autostart-blocked` means the user or a policy turned Postbell off under Windows startup apps.
  readonly autostart: {
    set(on: boolean): Promise<PortResult<void>>;
  };
  // «Veriler»: the store as a JSON file, or History as a CSV file, through a Windows dialog (`src-tauri/src/data.rs`). `save` returns the file's name and
  // `open` its text, both null when the dialog is cancelled; `keep` copies the store file before an import replaces it.
  // Boards (plan 12): one file per board in the data folder (`src-tauri/src/board.rs`), also written by an AI app through
  // `postbell --mcp`. `write` replaces the board only while it is still the text `previous` names, and returns the new name.
  readonly boards: {
    read(board: BoardName): Promise<PortResult<BoardText>>;
    write(board: BoardName, text: string, previous: string | null): Promise<PortResult<string>>;
    // Deletes the board; a board that does not exist is no error.
    remove(board: BoardName): Promise<PortResult<void>>;
    // Keeps an image's bytes (PNG, JPEG, WebP or GIF, at most 40 MiB) under the name a board item gives as `file`.
    putImage(bytes: Uint8Array): Promise<PortResult<StoredImage>>;
    imageUrl(file: string): string;
  };
  // Instagram page crops, kept in the data folder's `crops` (`src-tauri/src/crop.rs`); the package is never written.
  readonly crops: {
    // Each path's crop in the package at `dir`, found by the file's bytes; null for a file without one. Paths are checked
    // like `packages.hash`.
    find(folder: string, dir: string, paths: readonly string[]): Promise<PortResult<readonly (Crop | null)[]>>;
    // Keeps the cropped image (PNG or JPEG of exactly the crop's size, at most 40 MiB) as the page's crop, replacing that
    // file's earlier one.
    put(target: CropTarget, bytes: Uint8Array): Promise<PortResult<Crop>>;
    // Forgets the crop of the file whose sha256 is `source`; none is no error.
    remove(source: Sha256): Promise<PortResult<void>>;
    url(file: string): string;
    // Opens Explorer with the stored crop selected.
    reveal(file: string): Promise<PortResult<void>>;
  };
  readonly data: {
    save(name: string, text: string): Promise<PortResult<string | null>>;
    open(): Promise<PortResult<string | null>>;
    keep(): Promise<PortResult<void>>;
    // Deletes the passwords and every data file, then the shell quits; only offered in a Store package.
    removeAll(): Promise<PortResult<void>>;
  };
  // Passwords and backup codes in the Windows Credential Manager, one entry per account (`src-tauri/src/vault.rs`).
  // The UI never gets a backup code, and gets a password only from `password`; `copy` keeps it in the shell.
  readonly vault: {
    status(accounts: readonly AccountId[]): Promise<PortResult<readonly VaultStatus[]>>;
    write(account: AccountId, change: VaultChange): Promise<PortResult<void>>;
    password(account: AccountId): Promise<PortResult<string>>;
    // The clipboard copy is left out of Windows' clipboard history and cleared after 30 seconds if still there.
    copy(account: AccountId): Promise<PortResult<void>>;
    // An account without an entry is not an error.
    remove(account: AccountId): Promise<PortResult<void>>;
  };
  // A passphrase-encrypted file of the vault entries in the age format (`src-tauri/src/backup.rs`); the UI never sees a path.
  readonly backup: {
    // Asks where to save under a dated name, then writes the entries of `accounts`; null when the dialog is cancelled.
    save(accounts: readonly BackupAccount[], passphrase: string, today: LocalDate): Promise<PortResult<BackupSaved | null>>;
    // Asks for a backup file and keeps it in the shell; its path to show, or null when cancelled. Restore reads the kept one.
    pick(): Promise<PortResult<string | null>>;
    // Writes the picked file's entries for `accounts` only, and nothing unless the whole file opens with the passphrase.
    restore(passphrase: string, accounts: readonly AccountId[]): Promise<PortResult<Restored>>;
  };
  readonly store: {
    // The file path and raw text; `text` is null when the file does not exist. `rev` names the text for the next save,
    // null with no file.
    load(): Promise<PortResult<{ readonly path: string; readonly text: string | null; readonly rev: string | null }>>;
    // The file's size and time, null with no file: when it is unchanged, `load` would read the same text.
    stamp(): Promise<PortResult<string | null>>;
    // Writes a temporary file and renames it, and returns the new `rev`. The shell refuses when the file on disk is a newer
    // version, and with `store-changed` when it is no longer the text `previous` names: an AI app wrote it meanwhile.
    save(store: StoreFile, previous: string | null): Promise<PortResult<string>>;
    // Copies an unreadable file next to itself and returns the copy's path.
    backup(): Promise<PortResult<string>>;
  };
}

// Mirrors `src-tauri/src/decision.rs` `Change`. `previous`: the decision file's stamp as the scan listed it, null when it listed none;
// a file on disk that differs gives `decision-changed`. `setAside`: the file on disk is first renamed to
// `postbell-decision-broken-<YYYYMMDDTHHMMSSZ>.json`, never over an existing one.
export type DecisionWrite = { readonly text: string; readonly previous: FileStamp | null; readonly setAside: boolean };

// Mirrors `src-tauri/src/posts.rs` `Part`; `last` finishes the file.
export type PostPart = { readonly folder: string; readonly dir: string; readonly name: string; readonly offset: number; readonly last: boolean };

// Sent to the shell's alarm service (`src-tauri/src/alarms.rs` `Plan`); `at` is Unix milliseconds.
export type AlarmTarget = { readonly brand: BrandId; readonly share: ShareId };
export type WireAlarm = {
  readonly id: string;
  readonly at: number;
  readonly title: string;
  readonly body: string;
  readonly brand: string;
  readonly label: string;
  readonly target: AlarmTarget;
};
// The morning notice of a day; it opens Home and has no buttons.
export type WireDigest = {
  readonly id: string;
  readonly at: number;
  readonly title: string;
  readonly body: string;
};
export type AlarmPlan = {
  readonly alarms: readonly WireAlarm[];
  readonly digests: readonly WireDigest[];
  readonly texts: { readonly open: string; readonly openHome: string; readonly many: string; readonly snooze: string };
};

// Mirrors `src-tauri/src/tray.rs` `Texts`.
export type TrayTexts = {
  readonly open: string;
  readonly quit: string;
  readonly tooltip: string;
  // The menu's first line, «2 late · Next: 2:15 PM, TikTok»; choosing it opens the window.
  readonly status: string;
  readonly hiddenTitle: string;
  readonly hiddenBody: string;
};

export function parseAlarmTarget(raw: unknown): AlarmTarget | null {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as { brand?: unknown; share?: unknown };
  return typeof r.brand === "string" && typeof r.share === "string" ? { brand: r.brand as BrandId, share: r.share as ShareId } : null;
}

export type RestoreResult = "copied" | "present" | "cancelled";
export const RESTORE_RESULTS: readonly RestoreResult[] = ["copied", "present", "cancelled"];

export type ShareOpenResult = "opened" | "text-dropped";
export const SHARE_OPEN_RESULTS: readonly ShareOpenResult[] = ["opened", "text-dropped"];

// A package's file with its `stamp`, or the crop that stands in for an Instagram page.
export type HandedFile = { readonly path: string; readonly stamp: FileStamp | null } | { readonly crop: string };

export type PortErrorCode =
  | "store-read"
  | "store-write"
  | "store-newer-version"
  | "store-changed"
  | "store-backup"
  | "folder-not-registered"
  | "folder-missing"
  | "folder-read"
  | "decision-read-only"
  | "decision-disk-full"
  | "decision-changed"
  | "decision-write"
  | "dialog-failed"
  | "file-missing"
  | "file-changed"
  | "file-type"
  | "file-write"
  | "open-failed"
  | "profile-missing"
  | "vault-unavailable"
  | "vault-too-large"
  | "vault-not-found"
  | "clipboard-failed"
  | "backup-passphrase-short"
  | "backup-empty"
  | "backup-unreadable"
  | "backup-not-picked"
  | "backup-write"
  | "backup-failed"
  | "backup-partial"
  | "autostart-failed"
  | "autostart-blocked"
  | "data-write"
  | "data-read"
  | "data-too-large"
  | "board-changed"
  | "board-read"
  | "board-write"
  | "board-invalid"
  | "board-image"
  | "crop-image"
  | "crop-write"
  | "post-exists"
  | "post-changed"
  | "post-read-only"
  | "post-disk-full"
  | "post-invalid"
  | "post-write"
  | "logo-invalid"
  | "shell-unavailable";

export type LogoExtension = "png" | "jpg" | "webp";

export type PortError = { readonly code: PortErrorCode; readonly detail: string };

export type PortResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: PortError };

const CODES: readonly PortErrorCode[] = ["store-read", "store-write", "store-newer-version", "store-changed", "store-backup", "folder-not-registered", "folder-missing", "folder-read", "decision-read-only", "decision-disk-full", "decision-changed", "decision-write", "dialog-failed", "file-missing", "file-changed", "file-type", "file-write", "open-failed", "profile-missing", "vault-unavailable", "vault-too-large", "vault-not-found", "clipboard-failed", "backup-passphrase-short", "backup-empty", "backup-unreadable", "backup-not-picked", "backup-write", "backup-failed", "backup-partial", "autostart-failed", "autostart-blocked", "data-write", "data-read", "data-too-large", "board-changed", "board-read", "board-write", "board-invalid", "board-image", "crop-image", "crop-write", "post-exists", "post-changed", "post-read-only", "post-disk-full", "post-invalid", "post-write", "logo-invalid", "shell-unavailable"];

export function parsePortError(raw: unknown): PortError {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as { code?: unknown; detail?: unknown };
  const code = typeof r.code === "string" ? r.code.toLowerCase().replaceAll("_", "-") : "";
  const detail = typeof r.detail === "string" ? r.detail : typeof raw === "string" ? raw : JSON.stringify(raw);
  return { code: (CODES as readonly string[]).includes(code) ? (code as PortErrorCode) : "shell-unavailable", detail };
}
