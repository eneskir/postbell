import type { Port, PortErrorCode, PortResult } from "../core/port.ts";
import type { Written } from "../core/decision-write.ts";
import type { FileStamp, PackageFile } from "../core/packages.ts";

// A part of a file per call to the shell: large enough to be fast, small enough that a long video is never held whole.
const PART = 8 * 1024 * 1024;
const ID_TRIES = 20;

export type PostFile = { readonly path: string; readonly file: File | Blob };
export type PostWrite = {
  readonly folder: string;
  readonly files: readonly PostFile[];
  // The post under edit and its manifest as last scanned, or the ids a new one may take, best first.
  readonly to: { readonly dir: string; readonly previous: FileStamp } | { readonly brand: string; readonly ids: (n: number) => string };
  readonly manifest: (id: string) => string;
  // The pages file, when its pages were corrected.
  readonly pages?: string;
};

// Writes a post: its files first and the manifest last, so a scan never reads half of one. A new post that stops halfway
// leaves nothing in the brand's folder. Answers with its folder, the manifest and the files it wrote.
export type PostWritten = Written & { readonly dir: string };
export async function writePost(port: Port["posts"], w: PostWrite, progress: (part: number) => void): Promise<PortResult<PostWritten>> {
  let dir: string;
  let id: string;
  if ("dir" in w.to) {
    dir = w.to.dir;
    id = dir.slice(dir.indexOf("/") + 1);
  } else {
    const begun = await begin(port, w.folder, w.to.brand, w.to.ids);
    if (!begun.ok) return begun;
    id = begun.value;
    dir = `posts/${id}`;
  }
  const failed = async (error: { readonly code: PortErrorCode; readonly detail: string }): Promise<PortResult<PostWritten>> => {
    if (!("dir" in w.to)) await port.discard(w.folder, dir);
    return { ok: false, error };
  };
  const total = w.files.reduce((n, f) => n + f.file.size, 0);
  let sent = 0;
  const written: PackageFile[] = [];
  progress(0);
  for (const { path, file } of w.files) {
    for (let offset = 0; offset === 0 || offset < file.size; offset += PART) {
      const end = Math.min(offset + PART, file.size);
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.slice(offset, end).arrayBuffer());
      } catch (e) {
        // The file was moved, changed or removed since it was added.
        return failed({ code: "file-missing", detail: `${path}: ${String(e)}` });
      }
      const r = await port.put({ folder: w.folder, dir, name: path, offset, last: end === file.size }, bytes);
      if (!r.ok) return failed(r.error);
      if (r.value) written.push({ path, ...r.value });
      sent += end - offset;
      progress(total === 0 ? 1 : sent / total);
    }
  }
  const manifest = w.manifest(id);
  const saved = await port.save(w.folder, dir, manifest, "dir" in w.to ? w.to.previous : null, w.pages ?? null);
  return saved.ok ? { ok: true, value: { dir, manifest, files: written } } : failed(saved.error);
}

async function begin(port: Port["posts"], folder: string, brand: string, ids: (n: number) => string): Promise<PortResult<string>> {
  for (let n = 0; ; n++) {
    const id = ids(n);
    const r = await port.begin(folder, brand, id);
    if (r.ok) return { ok: true, value: id };
    if (r.error.code !== "post-exists" || n + 1 === ID_TRIES) return r;
  }
}
