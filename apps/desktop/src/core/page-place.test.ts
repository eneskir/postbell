import { test } from "node:test";
import assert from "node:assert/strict";
import { photoChecks, placePhoto, pulled, shareIn, zoomed, zoomOf, type Box, type Placed, type Size, type Spot } from "./page-place.ts";
import type { Keep, Move } from "./pages.ts";

const page = { width: 1080, height: 1350 };
const all: Box = { x: 0, y: 0, ...page };
const whole: Keep = { left: 0, top: 0, right: 1, bottom: 1 };
const spot = (photo: Size, keep: Keep | null, area: Box = all, free: Box = area): Spot => ({ photo, keep, area, free });
const subjectOf = (p: Placed): Box => p.subject ?? assert.fail("no subject");
const covers = (p: Placed, area: Box) => p.x <= area.x + 0.01 && p.y <= area.y + 0.01 && p.x + p.width >= area.x + area.width - 0.01 && p.y + p.height >= area.y + area.height - 0.01;
const codes = (p: Placed, area: Box, texts: Box[] = []) => photoChecks(p, area, texts, page).map((c) => c.code);

test("a photo of any shape covers its area", () => {
  for (const photo of [{ width: 800, height: 4000 }, { width: 6000, height: 1000 }, { width: 1080, height: 1350 }, { width: 200, height: 200 }])
    for (const keep of [whole, { left: 0.8, top: 0, right: 1, bottom: 0.2 }])
      for (const move of [undefined, { x: 1, y: -1, zoom: 0.5 }, { x: -0.4, y: 0.3, zoom: 2 }])
        for (const area of [all, { x: 90, y: 200, width: 900, height: 500 }]) assert.ok(covers(placePhoto(spot(photo, keep, area), move), area), JSON.stringify([photo, keep, move]));
});

test("the main subject stands in the middle of the part without text", () => {
  const free = { x: 0, y: 0, width: 1080, height: 800 };
  const p = subjectOf(placePhoto(spot({ width: 4000, height: 6000 }, { left: 0.45, top: 0.45, right: 0.55, bottom: 0.55 }, all, free)));
  assert.equal(Math.round(p.x + p.width / 2), 540);
  assert.equal(Math.round(p.y + p.height / 2), 400);
});

test("a subject at the photo's edge stays there, as the photo has nothing beyond it", () => {
  const p = placePhoto(spot({ width: 2160, height: 1350 }, { left: 0.9, top: 0, right: 1, bottom: 1 }));
  assert.equal(Math.round(p.x + p.width), 1080);
  assert.equal(shareIn(subjectOf(p), all).toFixed(6), "1.000000");
});

test("a small subject comes closer, but only so far", () => {
  const large = { width: 4000, height: 5000 };
  const cover = placePhoto(spot(large, whole)).scale;
  assert.equal(placePhoto(spot(large, { left: 0.4, top: 0.4, right: 0.5, bottom: 0.5 })).scale / cover, 1.35);
  // A photo already as large as the page is hardly enlarged for it.
  assert.equal(placePhoto(spot(page, { left: 0.4, top: 0.4, right: 0.5, bottom: 0.5 })).scale, 1.25);
});

test("the designer's move and zoom change the place, never past the photo's edge", () => {
  const photo = { width: 4000, height: 5000 };
  const keep = { left: 0.4, top: 0.4, right: 0.6, bottom: 0.6 };
  const auto = placePhoto(spot(photo, keep));
  const moved = placePhoto(spot(photo, keep), { x: 0.1, y: 0, zoom: 1.5 });
  assert.equal(moved.scale, auto.scale * 1.5);
  assert.equal(Math.round(subjectOf(moved).x + subjectOf(moved).width / 2), 540 + 108);
  assert.equal(placePhoto(spot(photo, keep), { x: 1, y: 0, zoom: 1 }).x, 0);
});

test("each check has its limit", () => {
  const at = (change: Partial<Placed>): Placed => ({ ...all, scale: 1, subject: { x: 100, y: 100, width: 800, height: 1000 }, move: { x: 0, y: 0, zoom: 1 }, ...change });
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

test("a photo whose main subject nobody named covers its area from the middle and gets no check about one", () => {
  const p = placePhoto(spot({ width: 3000, height: 1350 }, null));
  assert.deepEqual([p.scale, p.x, p.subject], [1, -960, null]);
  assert.deepEqual(codes(p, all, [all]), []);
});

test("a photo pulled past its edge comes back with the first pull the other way", () => {
  const s = spot({ width: 2160, height: 1350 }, { left: 0.4, top: 0.4, right: 0.6, bottom: 0.6 });
  const far = pulled(s, undefined, 5000, 0);
  assert.equal(placePhoto(s, far).x, 0);
  assert.equal(Math.round(placePhoto(s, pulled(s, far, -100, 0)).x), -100);
});

test("a photo pulled by so many pixels moves by as many", () => {
  const s = spot({ width: 4000, height: 5000 }, { left: 0.2, top: 0.3, right: 0.5, bottom: 0.6 }, all, { x: 0, y: 50, width: 1080, height: 700 });
  const before = placePhoto(s);
  const after = placePhoto(s, pulled(s, undefined, -40, -25));
  assert.deepEqual([Math.round(after.x - before.x), Math.round(after.y - before.y)], [-40, -25]);
});

test("enlarging keeps what stands in the middle of the photo's area there", () => {
  const area: Box = { x: 90, y: 300, width: 900, height: 700 };
  for (const keep of [null, { left: 0.1, top: 0.1, right: 0.4, bottom: 0.3 }]) {
    const s = spot({ width: 4000, height: 3000 }, keep, area);
    const inPhoto = (m: Move | undefined) => {
      const p = placePhoto(s, m);
      return [(area.x + area.width / 2 - p.x) / p.width, (area.y + area.height / 2 - p.y) / p.height].map((v) => v.toFixed(2));
    };
    const closer = zoomed(s, undefined, 2);
    assert.equal(zoomOf(s, closer).toFixed(2), "2.00");
    assert.deepEqual(inPhoto(closer), inPhoto(undefined));
    assert.equal(zoomOf(s, zoomed(s, closer, 9)).toFixed(2), "3.00");
    assert.equal(zoomOf(s, zoomed(s, closer, 0)).toFixed(2), "1.00");
  }
});

test("a photo without any room still gives a move that can be kept", () => {
  const s = spot({ width: 1000, height: 1000 }, null, { x: 0, y: 0, width: 1080, height: 0 });
  for (const m of [pulled(s, undefined, 10, 10), zoomed(s, undefined, 2)]) assert.ok(Object.values(m).every(Number.isFinite), JSON.stringify(m));
});
