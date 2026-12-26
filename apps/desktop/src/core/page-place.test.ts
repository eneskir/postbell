import { test } from "node:test";
import assert from "node:assert/strict";
import { photoChecks, placePhoto, shareIn, type Box, type Placed } from "./page-place.ts";
import type { Keep } from "./pages.ts";

const page = { width: 1080, height: 1350 };
const all: Box = { x: 0, y: 0, ...page };
const whole: Keep = { left: 0, top: 0, right: 1, bottom: 1 };
const covers = (p: Placed, area: Box) => p.x <= area.x + 0.01 && p.y <= area.y + 0.01 && p.x + p.width >= area.x + area.width - 0.01 && p.y + p.height >= area.y + area.height - 0.01;
const codes = (p: Placed, area: Box, texts: Box[] = []) => photoChecks(p, area, texts, page).map((c) => c.code);

test("a photo of any shape covers its area", () => {
  for (const photo of [{ width: 800, height: 4000 }, { width: 6000, height: 1000 }, { width: 1080, height: 1350 }, { width: 200, height: 200 }])
    for (const keep of [whole, { left: 0.8, top: 0, right: 1, bottom: 0.2 }])
      for (const move of [undefined, { x: 1, y: -1, zoom: 0.5 }, { x: -0.4, y: 0.3, zoom: 2 }])
        for (const area of [all, { x: 90, y: 200, width: 900, height: 500 }]) assert.ok(covers(placePhoto(photo, keep, area, area, move), area), JSON.stringify([photo, keep, move]));
});

test("the main subject stands in the middle of the part without text", () => {
  const free = { x: 0, y: 0, width: 1080, height: 800 };
  const p = placePhoto({ width: 4000, height: 6000 }, { left: 0.45, top: 0.45, right: 0.55, bottom: 0.55 }, all, free);
  assert.equal(Math.round(p.subject.x + p.subject.width / 2), 540);
  assert.equal(Math.round(p.subject.y + p.subject.height / 2), 400);
});

test("a subject at the photo's edge stays there, as the photo has nothing beyond it", () => {
  const p = placePhoto({ width: 2160, height: 1350 }, { left: 0.9, top: 0, right: 1, bottom: 1 }, all, all);
  assert.equal(Math.round(p.x + p.width), 1080);
  assert.equal(shareIn(p.subject, all).toFixed(6), "1.000000");
});

test("a small subject comes closer, but only so far", () => {
  const large = { width: 4000, height: 5000 };
  const cover = placePhoto(large, whole, all, all).scale;
  assert.equal(placePhoto(large, { left: 0.4, top: 0.4, right: 0.5, bottom: 0.5 }, all, all).scale / cover, 1.35);
  // A photo already as large as the page is hardly enlarged for it.
  assert.equal(placePhoto(page, { left: 0.4, top: 0.4, right: 0.5, bottom: 0.5 }, all, all).scale, 1.25);
});

test("the designer's move and zoom change the place, never past the photo's edge", () => {
  const photo = { width: 4000, height: 5000 };
  const keep = { left: 0.4, top: 0.4, right: 0.6, bottom: 0.6 };
  const auto = placePhoto(photo, keep, all, all);
  const moved = placePhoto(photo, keep, all, all, { x: 0.1, y: 0, zoom: 1.5 });
  assert.equal(moved.scale, auto.scale * 1.5);
  assert.equal(Math.round(moved.subject.x + moved.subject.width / 2), 540 + 108);
  assert.equal(placePhoto(photo, keep, all, all, { x: 1, y: 0, zoom: 1 }).x, 0);
});

test("each check has its limit", () => {
  const at = (change: Partial<Placed>): Placed => ({ ...all, scale: 1, subject: { x: 100, y: 100, width: 800, height: 1000 }, ...change });
  assert.deepEqual(photoChecks(at({}), all, [], page), []);
  assert.deepEqual(photoChecks(at({ subject: { x: 100, y: 450, width: 800, height: 1000 } }), all, [], page), [{ code: "cut", value: 10 }]);
  assert.deepEqual(codes(at({ subject: { x: 100, y: 410, width: 800, height: 1000 } }), all), []);
  assert.deepEqual(photoChecks(at({}), all, [{ x: 0, y: 900, width: 1080, height: 400 }], page), [{ code: "covered", value: 20 }]);
  assert.deepEqual(codes(at({}), all, [{ x: 0, y: 1000, width: 1080, height: 300 }]), []);
  assert.deepEqual(photoChecks(at({ scale: 1.64 }), all, [], page), [{ code: "soft", value: 1.6 }]);
  assert.deepEqual(codes(at({ scale: 1.3 }), all), []);
  const low = { x: 0, y: 0, width: 1080, height: 400 };
  assert.deepEqual(photoChecks(at({ subject: { x: 100, y: 0, width: 200, height: 300 } }), low, [], page), [{ code: "small-photo", value: 400 }]);
  const none = photoChecks(at({}), { ...low, height: -114 }, [], page).find((c) => c.code === "small-photo");
  assert.deepEqual(none, { code: "small-photo", value: 0 }, "a text that leaves no room for the photo still gives a file that can be read");
});
