import assert from "node:assert/strict";
import { test } from "node:test";
import { mp4Size } from "./mp4.ts";

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const box = (type: string, ...body: number[]) => [...u32(body.length + 8), ...[...type].map((c) => c.charCodeAt(0)), ...body];
const zeros = (n: number) => new Array<number>(n).fill(0);
const ONE = u32(0x10000);
const upright = [...ONE, ...zeros(12), ...ONE, ...zeros(12), ...u32(0x40000000)];
const quarterTurn = [...zeros(4), ...ONE, ...zeros(4), ...u32(0xffff0000), ...zeros(16), ...u32(0x40000000)];
const tkhd = (w: number, h: number, matrix: number[]) => box("tkhd", ...zeros(40), ...matrix, ...u32(w * 65536), ...u32(h * 65536));
const mvhd = (scale: number, units: number) => box("mvhd", ...zeros(12), ...u32(scale), ...u32(units), ...zeros(80));
const mvhdLong = (scale: number, units: number) => box("mvhd", 1, ...zeros(19), ...u32(scale), ...zeros(4), ...u32(units), ...zeros(80));
const sound = box("trak", ...tkhd(0, 0, upright));

const sizeOf = (bytes: number[]) => mp4Size(async (a, b) => new Uint8Array(bytes.slice(a, b)), bytes.length);

test("a video's size and length come from its header, also when the header is last", async () => {
  const moov = box("moov", ...mvhd(1000, 12500), ...sound, ...box("trak", ...tkhd(1080, 1920, upright)));
  assert.deepEqual(await sizeOf([...box("ftyp", ...zeros(8)), ...moov, ...box("mdat", ...zeros(50))]), { width: 1080, height: 1920, durationSec: 12.5 });
  assert.deepEqual(await sizeOf([...box("mdat", ...zeros(50)), ...moov]), { width: 1080, height: 1920, durationSec: 12.5 });
});

test("a phone's turned video is measured as it is seen", async () => {
  assert.deepEqual(await sizeOf(box("moov", ...mvhdLong(600, 1200), ...box("trak", ...tkhd(1920, 1080, quarterTurn)))), { width: 1080, height: 1920, durationSec: 2 });
});

test("a file that is no video, is cut or has no picture has no size", async () => {
  assert.equal(await sizeOf([1, 2, 3]), null);
  assert.equal(await sizeOf(zeros(64)), null);
  assert.equal(await sizeOf(box("moov", ...mvhd(1000, 1000), ...sound)), null);
  assert.equal(await sizeOf(box("moov", ...mvhd(0, 1000), ...box("trak", ...tkhd(10, 10, upright)))), null);
  const cut = box("moov", ...mvhd(1000, 1000));
  assert.equal(await sizeOf(cut.slice(0, 40)), null);
  assert.equal(await sizeOf(box("moov", ...box("trak", ...box("tkhd", 0)))), null);
});
