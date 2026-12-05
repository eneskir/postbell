import { recordOf, type Share, type ShareBlocker, type ShareRecord } from "./shares.ts";
import type { LocalMs } from "./time.ts";

export type StepState = { readonly kind: "ready" } | { readonly kind: "blocked"; readonly reason: ShareBlocker } | { readonly kind: "done" };

// A share may have gone out from elsewhere (a phone), so a missing file or account never blocks marking.
export type MarkState = { readonly kind: "ready" } | { readonly kind: "done" };

export type PanelSteps = {
  readonly reveal: boolean;
  readonly share: StepState;
  readonly mark: MarkState;
  readonly skip: boolean;
};

const finished = (s: Share) => s.status.kind === "done" || s.status.kind === "skipped";

function firstBlocker(s: Share): ShareBlocker | null {
  if (s.blockers.includes("account-missing")) return "account-missing";
  if (s.blockers.includes("file-missing")) return "file-missing";
  return null;
}

export function panelSteps(s: Share): PanelSteps {
  const blocker = firstBlocker(s);
  const blocked = (reason: ShareBlocker): StepState => ({ kind: "blocked", reason });
  return {
    reveal: !s.blockers.includes("file-missing"),
    share: blocker ? blocked(blocker) : { kind: "ready" },
    mark: finished(s) ? { kind: "done" } : { kind: "ready" },
    skip: !finished(s),
  };
}

// Opening the share page and coming back to the window asks whether the share went out.
export type ReturnStep = "idle" | "opened" | "asking";
export type ReturnEvent = "opened" | "focused" | "answered";

const RETURN_STEPS = {
  idle: { opened: "opened", focused: "idle", answered: "idle" },
  opened: { opened: "opened", focused: "asking", answered: "opened" },
  asking: { opened: "opened", focused: "asking", answered: "idle" },
} as const satisfies Record<ReturnStep, Record<ReturnEvent, ReturnStep>>;

export const nextReturnStep = (step: ReturnStep, event: ReturnEvent): ReturnStep => RETURN_STEPS[step][event];

export type MarkResult = { readonly ok: true; readonly record: ShareRecord } | { readonly ok: false; readonly why: "finished" };

export function markShare(s: Share, status: ShareRecord["status"], at: LocalMs): MarkResult {
  if (finished(s)) return { ok: false, why: "finished" };
  return { ok: true, record: recordOf(s, status, at) };
}
