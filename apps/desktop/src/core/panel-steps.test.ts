import { test } from "node:test";
import assert from "node:assert/strict";
import { markShare, nextReturnStep, panelSteps, type ReturnEvent, type ReturnStep } from "./panel-steps.ts";
import { deriveShares, fileKeyOf, shareIdOf, type Account, type AccountId, type BrandId, type ContentId, type Share } from "./shares.ts";
import { testContent } from "./test-content.ts";
import { at, parseDate, parseTime, type LocalDate, type TimeOfDay } from "./time.ts";

const day = parseDate("2026-11-11") as LocalDate;
const T = (s: string) => parseTime(s) as TimeOfDay;
const NOW = at(day, T("14:20"));
const B = "initech" as BrandId;

const content = testContent({ id: "dog", platforms: ["x", "tiktok"], video: true });
const accounts: Account[] = [{ id: "initech-x" as AccountId, brand: B, network: "x", handle: "@initech", language: "en", times: { x: T("09:00") } }];

function share(platform: "x" | "tiktok", opts: { missing?: boolean; status?: "done" | "skipped" } = {}): Share {
  const id = shareIdOf(B, "dog" as ContentId, platform);
  const all = deriveShares({
    contents: [content],
    accounts,
    records: opts.status ? [{ share: id, status: opts.status, at: NOW }] : [],
    missingFiles: new Set(opts.missing ? [fileKeyOf(B, "dog" as ContentId, "main.mp4")] : []),
    now: NOW,
  });
  const s = all.find((x) => x.id === id);
  if (!s) throw new Error(id);
  return s;
}

test("unblocked share: every step ready, marking works", () => {
  const s = share("x");
  assert.deepEqual(panelSteps(s), { reveal: true, share: { kind: "ready" }, mark: { kind: "ready" }, skip: true });
  assert.deepEqual(markShare(s, "done", NOW), { ok: true, record: { share: s.id, status: "done", at: NOW, title: s.content.title, planned: s.plannedAt } });
});

test("missing file: no reveal, share blocked; marking and skipping still write the same record", () => {
  const s = share("x", { missing: true });
  assert.deepEqual(panelSteps(s), { reveal: false, share: { kind: "blocked", reason: "file-missing" }, mark: { kind: "ready" }, skip: true });
  assert.deepEqual(markShare(s, "done", NOW), { ok: true, record: { share: s.id, status: "done", at: NOW, title: s.content.title, planned: s.plannedAt } });
  assert.equal(markShare(s, "skipped", NOW).ok, true);
});

test("missing account: the share blocker is the account (it comes first when the file is missing too); marking works", () => {
  const s = share("tiktok", { missing: true });
  assert.deepEqual(panelSteps(s), { reveal: false, share: { kind: "blocked", reason: "account-missing" }, mark: { kind: "ready" }, skip: true });
  assert.deepEqual(markShare(s, "done", NOW), { ok: true, record: { share: s.id, status: "done", at: NOW, title: s.content.title, planned: s.plannedAt } });
  assert.equal(panelSteps(share("tiktok")).reveal, true);
});

test("account without a time: the share is unscheduled, marking works and records the planned day", () => {
  const tiktok: Account = { id: "initech-tt" as AccountId, brand: B, network: "tiktok", handle: "@initech", language: "en", times: {} };
  const s = deriveShares({ contents: [content], accounts: [...accounts, tiktok], records: [], missingFiles: new Set(), now: NOW }).find((x) => x.platform === "tiktok");
  assert.ok(s);
  assert.equal(s.plannedAt.kind, "unscheduled");
  assert.deepEqual(panelSteps(s).mark, { kind: "ready" });
  assert.deepEqual(markShare(s, "done", NOW), { ok: true, record: { share: s.id, status: "done", at: NOW, title: s.content.title, planned: s.plannedAt } });
});

test("finished share: mark step done, no skip, no second mark", () => {
  for (const status of ["done", "skipped"] as const) {
    const s = share("x", { status });
    assert.deepEqual([panelSteps(s).mark, panelSteps(s).skip], [{ kind: "done" }, false], status);
    assert.deepEqual(markShare(s, "skipped", NOW), { ok: false, why: "finished" });
  }
});

const after = (events: readonly ReturnEvent[]) => events.reduce<ReturnStep>(nextReturnStep, "idle");

test("return question: asked after opening and coming back, never on focus alone", () => {
  assert.equal(after(["opened"]), "opened");
  assert.equal(after(["opened", "focused"]), "asking");
  assert.equal(after(["opened", "focused", "focused"]), "asking");
  assert.equal(after(["focused"]), "idle");
  assert.equal(after(["focused", "focused"]), "idle");
});

test("return question: an answer closes it; opening again hides it until the next return", () => {
  assert.equal(after(["opened", "focused", "answered"]), "idle");
  assert.equal(after(["opened", "focused", "answered", "focused"]), "idle");
  assert.equal(after(["opened", "focused", "opened"]), "opened");
  assert.equal(after(["opened", "focused", "opened", "focused"]), "asking");
  assert.equal(after(["answered"]), "idle");
  assert.equal(after(["opened", "answered"]), "opened");
});
