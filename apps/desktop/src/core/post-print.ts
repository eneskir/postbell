import { filesOf, type ContentFile, type PlatformEntry } from "./manifest.ts";
import { sha256Hex } from "./sha256.ts";

export type PostPrint = string & { readonly __brand: "PostPrint" };
export const PRINT_PATTERN = "^[0-9a-f]{16}$";

// Tells whether a post changed since it was scheduled on its platform: its texts and its files' paths, sizes and
// descriptions, in posting order. Null while a file is missing, since a file taken away changes nothing there.
export function printOf(e: PlatformEntry, sizeOf: (f: ContentFile) => number | undefined): PostPrint | null {
  const sizes = filesOf(e).map(sizeOf);
  if (sizes.includes(undefined)) return null;
  const files = (list: readonly ContentFile[]) => list.map((f) => [f.path, sizeOf(f), f.alt ?? ""]);
  const post = [e.title ?? "", e.text, files(e.files), e.replies.map((r) => [r.text, files(r.files)])];
  return sha256Hex(JSON.stringify(post)).slice(0, 16) as PostPrint;
}
