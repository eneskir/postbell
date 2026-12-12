import type { Platform } from "./manifest.ts";
import { networkOf, type Network } from "./shares.ts";

export const LINK_MAX = 500;

// The sites each network's posts live on; a subdomain such as www. or m. counts. `src-tauri/src/open.rs` keeps the same
// list, as the shell opens only these.
const HOSTS: Readonly<Record<Network, readonly string[]>> = {
  x: ["x.com", "twitter.com"],
  instagram: ["instagram.com"],
  threads: ["threads.com", "threads.net"],
  facebook: ["facebook.com"],
  bluesky: ["bsky.app"],
  tiktok: ["tiktok.com"],
  youtube: ["youtube.com", "youtu.be"],
  pinterest: ["pinterest.com", "pin.it"],
};

// The bytes `post_url` in `src-tauri/src/open.rs` lets through: printable ASCII but for these, which a parsed URL can
// still hold in its query.
const UNSAFE = /[^!-~]|["<>`{}\\]/;

export type LinkProblem = "not-link" | "other-site" | "too-long";
export type PostLink = { readonly kind: "none" } | { readonly kind: "link"; readonly url: string } | { readonly kind: "wrong"; readonly problem: LinkProblem };

// The post link typed when marking a share: optional, https, on the platform's own site.
export function postLinkOf(platform: Platform, typed: string): PostLink {
  const text = typed.trim();
  if (text === "") return { kind: "none" };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { kind: "wrong", problem: "not-link" };
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "" || /\s/.test(text)) return { kind: "wrong", problem: "not-link" };
  const host = url.hostname.toLowerCase();
  if (!HOSTS[networkOf(platform)].some((h) => host === h || host.endsWith(`.${h}`))) return { kind: "wrong", problem: "other-site" };
  if (UNSAFE.test(url.href)) return { kind: "wrong", problem: "not-link" };
  return url.href.length > LINK_MAX ? { kind: "wrong", problem: "too-long" } : { kind: "link", url: url.href };
}
