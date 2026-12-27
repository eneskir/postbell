import { withOutsideChanges } from "../core/brands.ts";
import type { Port, PortError, PortResult } from "../core/port.ts";
import { emptyStore, parseStoreText, STORE_VERSION, type StoreFile } from "../core/store.ts";

// The window keeps the store in memory and saves it whole; an AI app (`postbell --mcp`) may add brands and accounts
// to the same file and change a brand's rules. Each save names the text it replaces, so the shell refuses one over a file changed since: the file is
// read again, what the AI app changed is taken in (`withOutsideChanges`), and the save runs again. `check` takes in a change
// while the window saves nothing. Saves and reads run one at a time.
export type StoreSync = {
  // The window's latest store, saved. Null when there is nothing to save.
  readonly save: () => Promise<PortResult<string> | null>;
  // Reads the file again when its stamp changed, or always with `force`, and takes in what an AI app changed since; the
  // result of the save that follows, null with none.
  readonly check: (force?: boolean) => Promise<PortResult<string> | null>;
};

type Loaded = { readonly text: string | null; readonly rev: string | null };

// A store the window read but the file does not hold yet: none on first launch, or an older version brought up to date
// in memory. Postbell saves it at once, so `postbell --mcp` can add a brand while the window is open.
export function unsavedOnDisk(text: string | null): boolean {
  if (text === null) return true;
  try {
    const version: unknown = (JSON.parse(text) as { version?: unknown } | null)?.version;
    return typeof version === "number" && version < STORE_VERSION;
  } catch {
    return false;
  }
}

// `start`: the store as first read, and its `rev`. `get` gives the window's store; `set` shows one with an AI app's changes.
export function storeSync(port: Pick<Port["store"], "load" | "save" | "stamp">, start: Loaded & { readonly store: StoreFile | null }, get: () => StoreFile | null, set: (s: StoreFile) => void): StoreSync {
  let rev = start.rev;
  // The store as the file holds it at `rev`; null when the file holds none the window could read, so any store is saved.
  let base = unsavedOnDisk(start.text) ? null : start.store;
  let stamp: string | null | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  const run = <T>(job: () => Promise<T>): Promise<T> => {
    const next = queue.then(job);
    queue = next.catch(() => undefined);
    return next;
  };

  // The file as read: its changes taken into the window's store. An error when it is not a store the window can read.
  const adopt = (loaded: Loaded): PortError | null => {
    const state = parseStoreText(loaded.text);
    const local = get();
    if (!local) return { code: "store-read", detail: "no store in the window" };
    if (state.kind === "newer-version") return { code: "store-newer-version", detail: `store on disk is version ${state.version}` };
    if (state.kind === "unreadable") return { code: "store-read", detail: `store on disk is unreadable: ${state.reason}` };
    if (state.kind === "empty") {
      // The file is gone: the window's store is written again.
      rev = null;
      base = null;
      return null;
    }
    const unsaved = local !== base;
    const merged = withOutsideChanges(base ?? emptyStore(), local, state.store);
    rev = loaded.rev;
    // With no change of its own the window now holds the file's store: nothing to save back.
    base = unsaved ? state.store : merged;
    if (merged !== local) set(merged);
    return null;
  };

  const saveNow = async (): Promise<PortResult<string> | null> => {
    for (let tries = 0; tries < 3; tries++) {
      const s = get();
      if (!s || s === base) return null;
      const r = await port.save(s, rev);
      if (r.ok) {
        rev = r.value;
        base = s;
        return r;
      }
      if (r.error.code !== "store-changed") return r;
      const loaded = await port.load();
      if (!loaded.ok) return loaded;
      const error = adopt(loaded.value);
      if (error) return { ok: false, error };
    }
    return { ok: false, error: { code: "store-changed", detail: "the store kept changing while it was saved" } };
  };

  return {
    save: () => run(saveNow),
    check: (force = false) =>
      run(async () => {
        if (!get()) return null;
        const now = await port.stamp();
        if (!now.ok) return now;
        if (!force && now.value === stamp) return null;
        stamp = now.value;
        const loaded = await port.load();
        if (!loaded.ok) return loaded;
        if (loaded.value.rev === rev) return null;
        const error = adopt(loaded.value);
        return error ? { ok: false, error } : saveNow();
      }),
  };
}
