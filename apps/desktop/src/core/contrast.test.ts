import { test } from "node:test";
import assert from "node:assert/strict";
import { contrastRatio, darkReadsBetter, readHex } from "./contrast.ts";

test("black on white is 21:1, a color on itself 1:1, order does not matter", () => {
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(contrastRatio("#7a7a7a", "#7a7a7a"), 1);
  assert.equal(contrastRatio("#ffffff", "#000000"), contrastRatio("#000000", "#ffffff"));
});

test("status pairs: success 9.21, warning 9.01, danger 8.14", () => {
  assert.equal(contrastRatio("#86e3ad", "#16301f").toFixed(2), "9.21");
  assert.equal(contrastRatio("#f7cb6b", "#382b10").toFixed(2), "9.01");
  assert.equal(contrastRatio("#ffa59c", "#3b1c19").toFixed(2), "8.14");
});

test("danger button text and border on the page, surface and dialog: 9.30, 8.62, 7.39", () => {
  assert.equal(contrastRatio("#ffa59c", "#191919").toFixed(2), "9.30");
  assert.equal(contrastRatio("#ffa59c", "#202020").toFixed(2), "8.62");
  assert.equal(contrastRatio("#ffa59c", "#2c2c2c").toFixed(2), "7.39");
});

test("a typed color is read with or without its sign, short or long; anything else is no color", () => {
  assert.deepEqual(["#2B2F2E", " 2b2f2e ", "#abc", "ABC"].map(readHex), ["#2b2f2e", "#2b2f2e", "#aabbcc", "#aabbcc"]);
  assert.deepEqual(["", "#", "#12", "#1234", "#12345", "#1234567", "green", "#gggggg"].map(readHex), Array(8).fill(null));
});

test("darker words read better on a light ground, lighter ones on a dark ground", () => {
  assert.equal(darkReadsBetter("#c7bdab"), true);
  assert.equal(darkReadsBetter("#2b2f2e"), false);
});

test("an invalid color throws", () => {
  assert.throws(() => contrastRatio("#fff", "#000000"), /CONTRAST_HEX_INVALID/);
});
