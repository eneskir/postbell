import { withOutsideAdds } from "../core/brands.ts";
import type { Port, PortResult } from "../core/port.ts";
import { emptyStore, parseStoreText, type StoreFile } from "../core/store.ts";

// The window keeps the store in memory and saves it whole; an AI app (`postbell --mcp`) may add brands and accounts to
// the same file. Each save names the text it replaces, so the shell refuses one over a file changed since: the file is
// read again, what the AI app added is taken in (`withOutsideAdds`), and the save runs again. `check` takes in a change
// while the window saves nothing. Saves and reads run one at a time.
export type StoreSync = {
  // The window's latest store, saved. Null when there is nothing to save.
  readonly save: () => Promise<PortResult<string> | null>;
  // Reads the file and takes in what an AI app added since.
  readonly check: () => Promise<void>;
};

type Loaded = { readonly text: string | null; readonly rev: string | null };

// `start`: the store as first read, and its `rev`. `get` gives the window's store; `set` shows one with an AI app's additions.
export function storeSync(port: Pick<Port["store"], "load" | "save">, start: Loaded & { readonly store: StoreFile | null }, get: () => StoreFile | null, set: (s: StoreFile) => void): StoreSync {
  let rev = start.rev;
  // The store as the file holds it at `rev`; null when the file was not a readable store.
  let base = start.store;
  let queue: Promise<unknown> = Promise.resolve();
  const run = <T>(job: () => Promise<T>): Promise<T> => {
    const next = queue.then(job);
    queue = next.catch(() => undefined);
    return next;
  };

  // The file as read: its additions taken into the window's store. False when it is not a store the window can read.
  const adopt = (loaded: Loaded): boolean => {
    const state = parseStoreText(loaded.text);
    const local = get();
    if (state.kind !== "ready" || !local) return false;
    const unsaved = local !== base;
    const merged = withOutsideAdds(base ?? emptyStore(), local, state.store);
    rev = loaded.rev;
    // With no change of its own the window now holds the file's store: nothing to save back.
    base = unsaved ? state.store : merged;
    if (merged !== local) set(merged);
    return true;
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
      if (!adopt(loaded.value)) return r;
    }
    return { ok: false, error: { code: "store-changed", detail: "the store kept changing while it was saved" } };
  };

  return {
    save: () => run(saveNow),
    check: () =>
      run(async () => {
        if (!get()) return;
        const loaded = await port.load();
        if (!loaded.ok || loaded.value.rev === rev || !adopt(loaded.value)) return;
        await saveNow();
      }),
  };
}
