import { serializeBoard, type CardId, type FrameId, type ImageId } from "../../core/board.ts";
import type { BrandId } from "../../core/shares.ts";
import wideImage from "../../../../site/card-en.png?url";
import mainImage from "../assets/brand/camera.svg?url";

const card = (id: string, x: number, y: number, text: string, by: "user" | "ai" = "user") => ({ id: id as CardId, x, y, w: 240, text, by });
const frame = (id: string, x: number, y: number, w: number, h: number, title: string) => ({ id: id as FrameId, x, y, w, h, title });
const image = (id: string, x: number, y: number, w: number, h: number, file: string, by: "user" | "ai" = "user") => ({ id: id as ImageId, x, y, w, h, file, flip: false, by });

// Stored-file names of the sample images: the site's share card and a brand sticker.
const SAMPLE_FILES: Record<string, string> = { "00000000000000a1.png": mainImage, "00000000000000a2.png": wideImage };
export const sampleImageUrl = (file: string) => SAMPLE_FILES[file] ?? "";

// The general board of `?board=sample`: two weeks of ideas with references, some from an AI app, and loose items. Week 1
// is a post an AI app wrote (a fixture package), and one loose card waits for its post.
export const BOARD_SAMPLE = serializeBoard({
  frames: [{ ...frame("f-1", 0, 0, 784, 360, "Week 1 · Launch"), post: { state: "made", brand: "initech" as BrandId, post: "initech-2026-11-16-carousel" } }, frame("f-2", 0, 400, 784, 300, "Week 2 · Behind the scenes")],
  cards: [
    card("c-1", 16, 48, "Teaser: the bell icon drawn by hand, 3 frames"),
    card("c-2", 272, 48, "Launch post with the Store link and two screenshots"),
    card("c-3", 528, 48, "Thread: why the data stays on your computer", "ai"),
    card("c-4", 16, 188, "Short video: a day of posts in 20 seconds", "ai"),
    card("c-5", 16, 448, "Sketchbook pages of the first screens"),
    card("c-6", 272, 448, "Carousel: five things Postbell will not do", "ai"),
    { ...card("c-7", 840, 48, "Ask followers which network to add next"), post: { state: "requested" } },
  ],
  images: [image("i-1", 528, 448, 200, 200, "00000000000000a1.png"), image("i-2", 840, 160, 400, 210, "00000000000000a2.png", "ai")],
});
