import { test } from "node:test";
import assert from "node:assert/strict";
import { fitText, type Measure } from "./page-text.ts";

// Every character is half as wide as the text is high, so a line of 20 characters at 40 px is 400 px wide.
const measure: Measure = (text, size) => (text.length * size) / 2;
const nbsp = String.fromCharCode(0xa0);
// The lines of a text that stays at 40 px, in a box as wide as `characters`.
const lines = (text: string, characters: number) => fitText(text, { width: characters * 20, height: 4000 }, { max: 40, min: 40, lead: 1 }, measure).lines;

test("lines come out even, not full with a short last one", () => {
  assert.deepEqual(lines("Ships pass under it at the towers", 28), ["Ships pass under", "it at the towers"]);
  assert.deepEqual(lines("one two three four", 14), ["one two", "three four"]);
});

test("a short word stays with the next one, but not after a comma or in a long row", () => {
  assert.deepEqual(lines("Ships go to the towers", 11), ["Ships", "go to the", "towers"]);
  assert.deepEqual(lines("Arches of ab, stone", 13), ["Arches", "of ab, stone"]);
  const row = lines("a b c d e f g h i j k l m n", 15);
  assert.ok(row.length === 2 && row.every((l) => l.length <= 15), row.join(" / "));
});

test("words tied with a no-break space stay on one line", () => {
  const name = `Lake${nbsp}Maracaibo`;
  assert.deepEqual(lines(`The bridge over ${name}`, 16), ["The bridge over", name]);
  assert.deepEqual(lines("The bridge over Lake Maracaibo", 16), ["The bridge over", "Lake Maracaibo"]);
  assert.deepEqual(lines(`Towers 235${nbsp}m apart`, 11), ["Towers", `235${nbsp}m apart`]);
  assert.deepEqual(lines("Towers 235 m apart", 11), ["Towers 235", "m apart"]);
});

test("Turkish and German words are never cut", () => {
  assert.deepEqual(lines("İstanbul’un ışıkları gölgede ağır ağır söner", 21), ["İstanbul’un", "ışıkları gölgede", "ağır ağır söner"]);
  assert.deepEqual(lines("Die Donaudampfschifffahrt begann", 22), ["Die", "Donaudampfschifffahrt", "begann"]);
});

test("a text takes the largest size that fits its box", () => {
  const sizes = { max: 60, min: 20, lead: 1.2 };
  const box = { width: 600, height: 150 };
  const short = fitText("Under the bridge", box, sizes, measure);
  assert.deepEqual([short.size, short.fits, short.lines, short.height], [60, true, ["Under the bridge"], 72]);
  const long = fitText("Under the bridge run a highway and a freight railway", box, sizes, measure);
  assert.ok(long.fits && long.size < 60 && long.height <= 150);
  const larger = { max: long.size + 2, min: long.size + 2, lead: 1.2 };
  assert.equal(fitText("Under the bridge run a highway and a freight railway", box, larger, measure).fits, false);
});

test("a text too large for its box says so at the smallest size", () => {
  const box = { width: 200, height: 100 };
  const sizes = { max: 60, min: 40, lead: 1 };
  const word = fitText("Donaudampfschifffahrt", box, sizes, measure);
  assert.deepEqual([word.size, word.fits, word.lines], [40, false, ["Donaudampfschifffahrt"]]);
  const tall = fitText("one two three four five six", box, sizes, measure);
  assert.deepEqual([tall.size, tall.fits], [40, false]);
});

test("an empty text has no lines", () => {
  assert.deepEqual(fitText("  ", { width: 100, height: 100 }, { max: 40, min: 40, lead: 1 }, measure), { size: 40, lines: [], height: 0, fits: true });
});
