import { test } from "node:test";
import assert from "node:assert/strict";
import { backLarge, largeGrid, openLarge, step } from "./large-grid.ts";

const WINDOW = { width: 1212, height: 1000 };

test("six tall pages all fit a full HD window at phone size; two fill the only row; one is alone", () => {
  assert.deepEqual(largeGrid(6, 0.8, WINDOW), { columns: 3, width: 364 });
  assert.deepEqual(largeGrid(2, 0.8, WINDOW), { columns: 2, width: 570 });
  assert.equal(largeGrid(1, 0.8, WINDOW).columns, 1);
});

test("two whole rows stay in the window however many images there are", () => {
  for (const count of [4, 6, 10, 20]) {
    const { columns, width } = largeGrid(count, 0.8, WINDOW);
    assert.equal(columns, 3);
    assert.ok(2 * (width / 0.8) + 3 * 24 <= WINDOW.height, `${count} images`);
    assert.ok(columns * (width + 24) + (columns - 1) * 24 <= WINDOW.width, `${count} images`);
  }
});

test("an image is never narrower than a phone, except in a column that is", () => {
  assert.equal(largeGrid(10, 0.56, { width: 800, height: 500 }).width, 320);
  assert.deepEqual(largeGrid(10, 0.8, { width: 300, height: 500 }), { columns: 1, width: 276 });
});

test("arrow keys walk the rows and stop at the ends", () => {
  assert.deepEqual(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "a"].map((k) => step(1, k, 6, 3)), [0, 2, null, 4, 0, 5, null]);
  assert.deepEqual([step(5, "ArrowRight", 6, 3), step(5, "ArrowDown", 6, 3), step(0, "ArrowLeft", 6, 3)], [null, null, null]);
});

test("the first press shows all images, back from one leads to all and then to the list; an only image has one step", () => {
  assert.deepEqual(openLarge("page-3", 6), { at: "page-3", alone: false });
  assert.deepEqual(backLarge({ at: "page-3", alone: true }, 6), { at: "page-3", alone: false });
  assert.equal(backLarge({ at: "page-3", alone: false }, 6), null);
  assert.deepEqual(openLarge("cover", 1), { at: "cover", alone: true });
  assert.equal(backLarge({ at: "cover", alone: true }, 1), null);
});
