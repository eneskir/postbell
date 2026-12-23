import { useEffect, useState } from "react";
import { cropCandidates, NO_CROPS, type Crop, type PageCrops, type Rect } from "../core/crop.ts";
import type { Content } from "../core/manifest.ts";
import type { FileStamp } from "../core/packages.ts";
import type { Port, PortResult } from "../core/port.ts";

// The package in the panel: its brand folder, its folder in it, the content its manifest describes, and its files as last
// scanned, null for one that is not there.
export type CropPackage = { readonly folder: string; readonly dir: string; readonly content: Content; readonly stampOf: (path: string) => FileStamp | null };

export type PageCropsState = {
  // The crops of the package's Instagram pages of another shape, by page path.
  readonly crops: PageCrops;
  // False until the shell has answered for this package: a page's shape warning waits, or it would flash before its crop.
  readonly known: boolean;
  readonly save: (path: string, rect: Rect, bytes: Uint8Array) => Promise<PortResult<Crop>>;
  readonly remove: (crop: Crop) => Promise<PortResult<void>>;
};

// Asks the shell for the package's crops, again whenever `read` changes (each reading of the packages), since a page's
// crop follows the file's bytes. A page whose file changed has no crop until the shell answers: its old crop would show a
// picture the decision no longer covers.
export function usePageCrops(port: Port, pkg: CropPackage | null, read: unknown): PageCropsState {
  const paths = pkg ? cropCandidates(pkg.content.entries) : [];
  const key = pkg && paths.length > 0 ? JSON.stringify([pkg.folder, pkg.dir, paths, paths.map(pkg.stampOf)]) : null;
  const [found, setFound] = useState<{ readonly key: string | null; readonly crops: PageCrops }>({ key: null, crops: NO_CROPS });
  useEffect(() => {
    if (key === null) return;
    const [folder, dir, asked] = JSON.parse(key) as [string, string, string[]];
    let live = true;
    void port.crops.find(folder, dir, asked).then((r) => {
      if (live) setFound({ key, crops: r.ok ? new Map(asked.flatMap((p, i) => (r.value[i] ? [[p, r.value[i]] as const] : []))) : NO_CROPS });
    });
    return () => {
      live = false;
    };
  }, [port, key, read]);
  const known = key === null || found.key === key;
  return {
    crops: key !== null && known ? found.crops : NO_CROPS,
    known,
    save: async (path, rect, bytes) => {
      if (!pkg || key === null) return { ok: false, error: { code: "crop-image", detail: "no package" } };
      const r = await port.crops.put({ folder: pkg.folder, dir: pkg.dir, path, stamp: pkg.stampOf(path), ...rect }, bytes);
      // Read again meanwhile, another answer holds the crops, this one among them.
      if (r.ok) setFound((f) => (f.key === key ? { key, crops: new Map([...f.crops, [path, r.value]]) } : f));
      return r;
    },
    remove: async (crop) => {
      const r = await port.crops.remove(crop.source);
      // One crop per source: every page with those bytes loses it.
      if (r.ok) setFound((f) => ({ key: f.key, crops: new Map([...f.crops].filter(([, c]) => c.source !== crop.source)) }));
      return r;
    },
  };
}
