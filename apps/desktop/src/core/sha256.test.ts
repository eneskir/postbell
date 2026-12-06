import { test } from "node:test";
import assert from "node:assert/strict";
import { sha256Hex } from "./sha256.ts";

test("the NIST example messages give their published digests", () => {
  assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(
    sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
    "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
  );
  assert.equal(
    sha256Hex("abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu"),
    "cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1",
  );
  assert.equal(sha256Hex("a".repeat(1_000_000)), "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
});

test("non-ASCII text is hashed as its UTF-8 bytes", () => {
  // Python's hashlib over the 12 UTF-8 bytes of the same string.
  assert.equal(sha256Hex("çğış🙂"), "674950b9ce31312b500a2dc80747858ad013a2ba23ab6aa00b03c4a5f9ab5e25");
});

// A fixed seed, so a failure names the same strings on every run.
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("matches the platform's SHA-256 on every length around the block and padding edges, with multi-byte characters", async () => {
  const random = mulberry32(20261206);
  const alphabet = ["a", "Z", "0", " ", "\n", "ç", "ğ", "ı", "ş", "€", "🙂", "𝄞"];
  const texts = Array.from({ length: 200 }, (_, n) => "x".repeat(n));
  for (let i = 0; i < 300; i++) {
    const length = Math.floor(random() * 300);
    texts.push(Array.from({ length }, () => alphabet[Math.floor(random() * alphabet.length)]).join(""));
  }
  for (const text of texts) {
    // Web Crypto, the reference: the layer rule keeps `node:crypto` out of src/core, tests included.
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
    const expected = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
    assert.equal(sha256Hex(text), expected, JSON.stringify(text));
  }
});
