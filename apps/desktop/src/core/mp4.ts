// The size and length of an MP4 or MOV video, read from its header: the browser engine measures only a video it can play,
// and a phone's HEVC video often is not one. Null when the header has neither.
export type VideoSize = { readonly width: number; readonly height: number; readonly durationSec: number };

type Read = (start: number, end: number) => Promise<Uint8Array>;
type Box = { readonly type: string; readonly start: number; readonly end: number };

// The header of a two-hour video is a few MB; a larger one is not read.
const MOOV_MAX = 64 * 1024 * 1024;
const TOP_BOXES = 1000;

const name = (v: DataView, at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

// A box's own bytes start after its header: 8 bytes, or 16 when a 64-bit size follows the type; size 0 runs to the end.
function boxAt(v: DataView, at: number, base: number, end: number): Box | null {
  if (at + 8 > v.byteLength) return null;
  const type = name(v, at + 4);
  let size = v.getUint32(at);
  let head = 8;
  if (size === 1) {
    if (at + 16 > v.byteLength) return null;
    size = Number(v.getBigUint64(at + 8));
    head = 16;
  } else if (size === 0) size = end - base - at;
  if (size < head || base + at + size > end) return null;
  return { type, start: base + at + head, end: base + at + size };
}

function inside(v: DataView, start: number, end: number): Box[] {
  const out: Box[] = [];
  for (let at = start; at < end; ) {
    const b = boxAt(v, at, 0, end);
    if (!b) break;
    out.push(b);
    at = b.end;
  }
  return out;
}

// `mvhd`: the time scale and the length, 32-bit in version 0 and 64-bit in version 1.
function lengthOf(v: DataView, b: Box): number | null {
  const long = v.getUint8(b.start) === 1;
  if (b.start + (long ? 32 : 20) > b.end) return null;
  const scale = v.getUint32(b.start + (long ? 20 : 12));
  const units = long ? Number(v.getBigUint64(b.start + 24)) : v.getUint32(b.start + 16);
  return scale > 0 ? units / scale : null;
}

// `tkhd` ends with the display matrix (nine 32-bit numbers) and the size as 16.16 fixed point; a sound track has no size.
// A matrix that turns the picture a quarter swaps the two.
function sizeOf(v: DataView, b: Box): { width: number; height: number } | null {
  const matrix = b.end - 44;
  if (matrix < b.start) return null;
  const width = Math.round(v.getUint32(b.end - 8) / 65536);
  const height = Math.round(v.getUint32(b.end - 4) / 65536);
  if (width < 1 || height < 1) return null;
  const turned = v.getInt32(matrix) === 0 && v.getInt32(matrix + 4) !== 0;
  return turned ? { width: height, height: width } : { width, height };
}

export async function mp4Size(read: Read, size: number): Promise<VideoSize | null> {
  for (let at = 0, n = 0; at < size && n < TOP_BOXES; n++) {
    const head = await read(at, Math.min(at + 16, size));
    const b = boxAt(new DataView(head.buffer, head.byteOffset, head.byteLength), 0, at, size);
    if (!b) return null;
    if (b.type !== "moov") {
      at = b.end;
      continue;
    }
    if (b.end - b.start > MOOV_MAX) return null;
    const bytes = await read(b.start, b.end);
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const boxes = inside(v, 0, v.byteLength);
    const movie = boxes.find((x) => x.type === "mvhd");
    const durationSec = movie ? lengthOf(v, movie) : null;
    const frame = boxes
      .filter((x) => x.type === "trak")
      .flatMap((t) => inside(v, t.start, t.end).filter((x) => x.type === "tkhd"))
      .map((x) => sizeOf(v, x))
      .find((x) => x !== null);
    return frame && durationSec !== null ? { ...frame, durationSec } : null;
  }
  return null;
}
