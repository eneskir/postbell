import { test } from "node:test";
import assert from "node:assert/strict";
import { isExamplesJob, readDrawJob, withDrawn } from "./draw-job.ts";
import { lookOf } from "./page-look.ts";
import { parsePagesText, serializePages } from "./pages.ts";

const picture = { id: "bridge", path: "postbell-picture-0123456789abcdef.jpg", keep: { left: 0.2, top: 0.1, right: 0.8, bottom: 0.9 }, credit: "Firstname Lastname" };
const job = {
  folder: "C:/job",
  look: { start: "poster", font: "Georgia" },
  pictures: [picture],
  pages: [
    { kind: "cover", text: "Under the bridge", picture: "bridge" },
    { kind: "number", number: "235 m", text: "between the towers" },
  ],
};

test("a job is read with the brand's look", () => {
  const r = readDrawJob(job);
  assert.ok(r.ok);
  assert.deepEqual(r.job.set.look, lookOf({ start: "poster", font: "Georgia" }));
  assert.deepEqual(r.job.set.pages.map((p) => p.kind), ["cover", "number"]);
});

test("a brand without a look, or with a damaged one, draws with the default one", () => {
  for (const look of [null, undefined, { start: "neon" }, "poster"]) {
    const r = readDrawJob({ ...job, look });
    assert.ok(r.ok);
    assert.deepEqual(r.job.set.look, lookOf({ start: "photo" }));
  }
});

test("a page the pages file could not hold is refused with its place", () => {
  const refused = (change: object) => {
    const r = readDrawJob({ ...job, ...change });
    return r.ok ? null : `${r.error.path} ${r.error.rule}`;
  };
  assert.equal(refused({ pages: [{ kind: "number", text: "between the towers" }] }), "pages[0].number required");
  assert.equal(refused({ pages: [{ kind: "cover", text: "A", picture: "tower" }] }), "pages[0].picture reference");
  assert.ok(refused({ pages: [{ kind: "text", text: "A", color: "red" }] })?.startsWith("pages[0]"));
  for (const pages of [undefined, [], "text", [null], [["text"]], Array(21).fill({ kind: "text", text: "A" })]) assert.notEqual(refused({ pages }), null);
});

test("pages read from an earlier drawing can be sent back: their files and checks are made anew", () => {
  const r = readDrawJob({ ...job, pages: job.pages.map((p) => ({ ...p, file: "../../old.jpg", checks: [{ code: "credit" }] })) });
  assert.ok(r.ok);
  assert.deepEqual(r.job.set.pages.map((p) => [p.file, p.checks]), [["page-1.jpg", []], ["page-2.jpg", []]]);
  const drawn = withDrawn(r.job.set, [{ file: "page-1-aa.jpg", checks: [{ code: "soft", value: 1.4 }] }, { file: "page-2-bb.jpg", checks: [] }]);
  const read = parsePagesText(serializePages(drawn));
  assert.ok(read.ok);
  assert.deepEqual(read.set, drawn);
});

test("a job of examples is told from a job of pages", () => {
  assert.equal(isExamplesJob({ folder: "C:/job", examples: ["example-1.png"] }), true);
  for (const raw of [job, null, "examples", []]) assert.equal(isExamplesJob(raw), false);
});
