import { DECISION_FILE, serializeDecision, type Decision, type Moment } from "../../core/decision.ts";
import type { Rights } from "../../core/manifest.ts";
import type { PackageDir } from "../../core/packages.ts";
import { sha256Hex } from "../../core/sha256.ts";

type State = "approved" | "pending" | "revision" | "held";
type Spec = readonly [date: string, title: string, rights: Rights, state: State, risk?: true];

// The rows of the Figma frame `approval/V1 · week`: four weeks from 9 November, seven packages each.
const WEEKS: readonly Spec[] = [
  ["2026-11-09", "A face under the varnish", "public-domain", "approved"],
  ["2026-11-10", "The unfinished hand", "public-domain", "approved"],
  ["2026-11-11", "The dog that should not be there", "public-domain", "approved"],
  ["2026-11-11", "The self-portrait hidden in the mirror", "public-domain", "approved"],
  ["2026-11-11", "A storm painted from memory", "recent", "approved", true],
  ["2026-11-12", "The painter who signed twice", "public-domain", "approved"],
  ["2026-11-13", "A blue that cost more than gold", "public-domain", "approved"],
  ["2026-11-16", "The saint with three left feet", "public-domain", "approved"],
  ["2026-11-17", "A ceiling painted lying down", "public-domain", "approved"],
  ["2026-11-18", "The poster that was banned twice", "recent", "revision", true],
  ["2026-11-19", "Gold leaf over a mistake", "public-domain", "approved"],
  ["2026-11-20", "The model who never sat", "recent", "pending", true],
  ["2026-11-21", "A map of a city that never existed", "public-domain", "held"],
  ["2026-11-22", "The color that faded first", "public-domain", "pending"],
  ["2026-11-23", "The window bricked up later", "public-domain", "pending"],
  ["2026-11-24", "Three versions of one portrait", "public-domain", "pending"],
  ["2026-11-25", "Sketches from the night shift", "own", "pending"],
  ["2026-11-26", "The poster nobody could read", "recent", "pending", true],
  ["2026-11-27", "A winter garden with no snow", "public-domain", "pending"],
  ["2026-11-28", "The frame that outlived its painting", "public-domain", "pending"],
  ["2026-11-29", "Ink that turned brown", "public-domain", "pending"],
  ["2026-11-30", "The bridge seen from a boat", "public-domain", "pending"],
  ["2026-12-01", "A letter hidden in the canvas", "public-domain", "pending"],
  ["2026-12-02", "Blue before it had a name", "public-domain", "pending"],
  ["2026-12-03", "The painter's cat, in every room", "public-domain", "pending"],
  ["2026-12-04", "A portrait cut in half", "recent", "pending", true],
  ["2026-12-05", "The last commission", "public-domain", "pending"],
  ["2026-12-06", "Shadows that point the wrong way", "public-domain", "pending"],
];

const MODIFIED_MS = Date.UTC(2026, 10, 8, 9);
const IMAGE = "image.png";
const IMAGE_SIZE = 1000;
const DECIDED_AT = "2026-11-08T10:00:00+03:00" as Moment;

// `?packages=weeks`: version 2 packages whose image is not in the folder; a decided one matches its decision without hashing.
export function weekPackages(brand: string): PackageDir[] {
  return WEEKS.map(([date, title, rights, state, risk], i) => {
    const id = `${brand}-${date}-${String(i + 1).padStart(2, "0")}`;
    const manifest = JSON.stringify({
      schemaVersion: 2,
      id,
      brand,
      date,
      language: "en",
      title,
      rights,
      ...(risk ? { risk: "Eserin yılı kaynakta yaklaşık verilmiş." } : {}),
      files: [{ id: "image", kind: "image", role: "main", path: IMAGE, width: 1080, height: 1350, alt: title }],
      entries: [{ platform: "x", files: ["image"], text: title, aiLabel: false }],
      sources: [{ title: "Sample museum, collection page", url: "https://example.com/collection/1", license: "CC0-1.0" }],
      aiUsage: { voice: false, visuals: false, text: false },
    });
    const files = [
      { path: "manifest.json", size: manifest.length, modifiedMs: MODIFIED_MS },
      { path: IMAGE, size: IMAGE_SIZE, modifiedMs: MODIFIED_MS },
    ];
    if (state === "pending") return { dir: id, manifest, files, decision: { kind: "none" } };
    const fingerprint = { manifest: sha256Hex(manifest), files: [{ path: IMAGE, sha256: sha256Hex(id), size: IMAGE_SIZE, modifiedMs: MODIFIED_MS }] };
    const decision: Decision = state === "approved" ? { state, notes: [], fingerprint, approvedManifest: manifest } : { state, notes: [], fingerprint };
    const text = serializeDecision({ packageId: id, history: [{ ...decision, at: DECIDED_AT, undo: false }], skipped: [], day: null });
    return { dir: id, manifest, files: [...files, { path: DECISION_FILE, size: text.length, modifiedMs: MODIFIED_MS }], decision: { kind: "text", text } };
  });
}
