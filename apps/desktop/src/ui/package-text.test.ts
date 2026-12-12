import { test } from "node:test";
import assert from "node:assert/strict";
import type { RejectedPackage } from "../core/packages.ts";
import type { BrandId } from "../core/shares.ts";
import type { BrandProblem } from "../core/today.ts";
import { setLanguage, text } from "./text.ts";

setLanguage("tr");

const brand = "unseeninart" as BrandId;
const rejected: RejectedPackage[] = [
  { brand, dir: "2026-11-15/a", why: { code: "manifest-unreadable" } },
  { brand, dir: "2026-11-15/b", why: { code: "manifest", error: { code: "invalid-json" } } },
  { brand, dir: "2026-11-15/f", why: { code: "manifest", error: { code: "invalid-shape", path: "title", rule: "required" } } },
  { brand, dir: "2026-11-16/c", why: { code: "brand-mismatch", brand: "gecedosyasi" } },
  { brand, dir: "2026-11-16/d", why: { code: "duplicate-id", id: "unseeninart-0142" } },
  { brand, dir: "2026-11-17/e", why: { code: "newer-version", version: 2 } },
];

test("package notice: summary in singular and plural, one line per package with its reason", () => {
  assert.equal(text.folder.rejected(1), "Bir paket alınmadı.");
  assert.equal(text.folder.rejected(5), "5 paket alınmadı.");
  assert.deepEqual(
    rejected.map((r) => text.folder.rejectedItem(r.dir, r.why)),
    [
      "2026-11-15/a: paket bilgisi okunamadı",
      "2026-11-15/b: paket bilgisi geçerli JSON değil",
      "2026-11-15/f: paket bilgisinde sorun var: title",
      "2026-11-16/c: başka markanın paketi: gecedosyasi",
      "2026-11-16/d: aynı içerik iki kez: unseeninart-0142",
      "2026-11-17/e: paket yeni bir Postbell sürümü istiyor",
    ],
  );
});

test("Home notice: one brand is named in the summary; details list packages, and folder problems only beside other brands", () => {
  const packages: BrandProblem = { brand, kind: "rejected", packages: rejected.slice(0, 2) };
  const missing: BrandProblem = { brand: "gecedosyasi" as BrandId, kind: "missing" };
  assert.equal(text.home.problems([["Unseen in Art", packages]]), "Unseen in Art: 2 paket alınmadı.");
  assert.deepEqual(text.home.problemsDetail([["Unseen in Art", packages]]), [
    "Unseen in Art · 2026-11-15/a: paket bilgisi okunamadı",
    "Unseen in Art · 2026-11-15/b: paket bilgisi geçerli JSON değil",
  ]);
  assert.equal(text.home.problems([["Gece Dosyası", missing]]), "Gece Dosyası: klasör bulunamadı.");
  assert.deepEqual(text.home.problemsDetail([["Gece Dosyası", missing]]), []);
  const both = [["Unseen in Art", packages], ["Gece Dosyası", missing]] as const;
  assert.equal(text.home.problems(both), "Unseen in Art: 2 paket alınmadı. Gece Dosyası: klasör bulunamadı.");
  assert.deepEqual(text.home.problemsDetail(both), [
    "Unseen in Art · 2026-11-15/a: paket bilgisi okunamadı",
    "Unseen in Art · 2026-11-15/b: paket bilgisi geçerli JSON değil",
    "Gece Dosyası: klasör bulunamadı",
  ]);
});
