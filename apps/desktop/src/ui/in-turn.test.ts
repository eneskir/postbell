import { test } from "node:test";
import assert from "node:assert/strict";
import { inTurn } from "./in-turn.ts";

function loads() {
  const open: ((v: number) => void)[] = [];
  const applied: number[] = [];
  let running = 0;
  let most = 0;
  const request = inTurn(
    async () => {
      most = Math.max(most, ++running);
      const v = await new Promise<number>((done) => open.push(done));
      running--;
      return v;
    },
    (v) => applied.push(v),
  );
  const settle = async (n: number) => {
    open.shift()?.(n);
    await new Promise((r) => setTimeout(r, 0));
  };
  return { request, settle, applied, most: () => most, waiting: () => open.length };
}

test("many requests during a read bring one more read, never two at once", async () => {
  const l = loads();
  const first = l.request();
  const later = [l.request(), l.request(), l.request()];
  assert.equal(l.waiting(), 1);
  await l.settle(1);
  assert.deepEqual([l.applied, l.waiting()], [[], 1], "the old result is not shown while a newer read runs");
  await l.settle(2);
  await Promise.all([first, ...later]);
  assert.deepEqual([l.applied, l.most(), l.waiting()], [[2], 1, 0]);
});

test("a request after a read ends reads again, and a failed read does not stop the next", async () => {
  const applied: number[] = [];
  let n = 0;
  const request = inTurn(
    async () => {
      if (++n === 2) throw new Error("read failed");
      return n;
    },
    (v) => applied.push(v),
  );
  await request();
  const failed = request();
  const after = request();
  await assert.rejects(failed);
  await after;
  assert.deepEqual(applied, [1, 3]);
});
