import { matches } from "./fingerprint.ts";
import type { DecisionFile, Fingerprint, Moment, Note } from "./decision.ts";

// One row of the card's «Karar geçmişi». `version` is the package's state the decision was given on, counted from 1
// in the order states first appear; an undo has none.
export type HistoryLine =
  | { readonly kind: "approved" | "revision" | "held"; readonly at: Moment; readonly version: number; readonly notes: readonly Note[] }
  | { readonly kind: "undo"; readonly at: Moment };

// Newest first. A pending row only ever comes from an undo.
export function historyOf(file: DecisionFile): readonly HistoryLine[] {
  const states: Fingerprint[] = [];
  const versionOf = (f: Fingerprint) => {
    const at = states.findIndex((s) => matches(s, f));
    if (at >= 0) return at + 1;
    states.push(f);
    return states.length;
  };
  return file.history
    .map((r): HistoryLine => (r.undo || r.state === "pending" ? { kind: "undo", at: r.at } : { kind: r.state, at: r.at, version: versionOf(r.fingerprint), notes: r.notes }))
    .reverse();
}
