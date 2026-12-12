import { test } from "node:test";
import assert from "node:assert/strict";
import { LINK_MAX, postLinkOf } from "./post-link.ts";

const link = (url: string) => ({ kind: "link", url });
const wrong = (problem: string) => ({ kind: "wrong", problem });

test("an empty field is no link; spaces around a link are dropped", () => {
  assert.deepEqual(postLinkOf("x", ""), { kind: "none" });
  assert.deepEqual(postLinkOf("x", "   "), { kind: "none" });
  assert.deepEqual(postLinkOf("x", "  https://x.com/initech/status/1  "), link("https://x.com/initech/status/1"));
});

test("each platform takes links on its own sites and their subdomains", () => {
  const ok: [Parameters<typeof postLinkOf>[0], string][] = [
    ["x", "https://x.com/initech/status/1"],
    ["x", "https://twitter.com/initech/status/1"],
    ["x", "https://mobile.twitter.com/initech/status/1"],
    ["instagram-post", "https://www.instagram.com/p/ABC123/"],
    ["instagram-reels", "https://www.instagram.com/reel/ABC123/"],
    ["threads", "https://www.threads.com/@initech/post/ABC"],
    ["threads", "https://www.threads.net/@initech/post/ABC"],
    ["facebook", "https://www.facebook.com/initech/posts/1"],
    ["facebook", "https://m.facebook.com/story.php?id=1"],
    ["bluesky", "https://bsky.app/profile/initech.bsky.social/post/3k"],
    ["tiktok", "https://www.tiktok.com/@initech/video/1"],
    ["youtube-shorts", "https://youtube.com/shorts/abc"],
    ["youtube-shorts", "https://youtu.be/abc"],
    ["pinterest", "https://www.pinterest.com/pin/1/"],
    ["pinterest", "https://pin.it/abc"],
  ];
  for (const [p, url] of ok) assert.deepEqual(postLinkOf(p, url), link(url), `${p} ${url}`);
});

test("another site, a look-alike host or a link that is not plain https is refused", () => {
  assert.deepEqual(postLinkOf("x", "https://www.instagram.com/p/ABC123/"), wrong("other-site"));
  assert.deepEqual(postLinkOf("threads", "https://www.instagram.com/p/ABC123/"), wrong("other-site"));
  assert.deepEqual(postLinkOf("x", "https://evilx.com/a"), wrong("other-site"));
  assert.deepEqual(postLinkOf("x", "https://x.com.example.com/a"), wrong("other-site"));
  assert.deepEqual(postLinkOf("x", "http://x.com/initech/status/1"), wrong("not-link"));
  assert.deepEqual(postLinkOf("x", "x.com/initech/status/1"), wrong("not-link"));
  assert.deepEqual(postLinkOf("x", "https://name:@x.com/a"), wrong("not-link"));
  assert.deepEqual(postLinkOf("x", "https://x.com:8443/a"), wrong("not-link"));
  assert.deepEqual(postLinkOf("x", "https://x.com/a b"), wrong("not-link"));
  assert.deepEqual(postLinkOf("x", "javascript:alert(1)"), wrong("not-link"));
  // `new URL` keeps these raw in a query; the shell would refuse to open them.
  assert.deepEqual(postLinkOf("x", "https://x.com/a?q={1}"), wrong("not-link"));
  assert.deepEqual(postLinkOf("x", "https://x.com/a?b=\\c"), wrong("not-link"));
  assert.deepEqual(postLinkOf("x", "https://x.com/a?b=`c"), wrong("not-link"));
});

test("a link longer than the limit is refused; one at the limit is kept", () => {
  const at = `https://x.com/${"a".repeat(LINK_MAX - "https://x.com/".length)}`;
  assert.deepEqual(postLinkOf("x", at), link(at));
  assert.deepEqual(postLinkOf("x", `${at}a`), wrong("too-long"));
});
