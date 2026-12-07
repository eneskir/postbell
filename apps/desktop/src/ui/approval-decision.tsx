import { useId, useRef, useState, type CSSProperties } from "react";
import { instantOf as epochMs } from "../core/decision.ts";
import { canRetry, standingDecision, type DecidablePackage, type DecisionAction, type Progress, type WriteFailure, type WriteOutcome } from "../core/decision-write.ts";
import type { LocalDate } from "../core/time.ts";
import { localNow } from "./clock.ts";
import { Button } from "./components.tsx";
import { text } from "./text.ts";

type Props = {
  readonly pkg: DecidablePackage;
  readonly today: LocalDate;
  // Writes the decision and resolves once the package is read again.
  readonly run: (action: DecisionAction, progress: Progress) => Promise<WriteOutcome>;
};

type BarState =
  | { readonly kind: "idle" }
  | { readonly kind: "busy"; readonly action: DecisionAction; readonly done: number; readonly total: number }
  | { readonly kind: "failed"; readonly action: DecisionAction; readonly code: WriteFailure };

const labelOf = (a: DecisionAction) => (a.kind === "undo" ? "undo" : a.state);

// The decision bar fixed under the content card: Onayla, Değişsin, Beklet; while the files are read, their count;
// a write that failed, with its reason and code; a decision that stands, with its time and «Kararı geri al».
export function DecisionBar({ pkg, today, run }: Props) {
  const [state, setState] = useState<BarState>({ kind: "idle" });
  const bar = useRef<HTMLDivElement>(null);
  const messageId = useId();
  const readingId = useId();
  const t = text.approval.decision;
  const standing = standingDecision(pkg);

  // The pressed button is gone or renamed once the bar changes, so focus goes to the bar's first button; focus the
  // designer moved elsewhere in the meantime stays there.
  const focusBar = () =>
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && !bar.current?.contains(active)) return;
      bar.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
    });
  const act = async (action: DecisionAction) => {
    setState({ kind: "busy", action, done: 0, total: 0 });
    const r = await run(action, (done, total) => setState({ kind: "busy", action, done, total }));
    setState(r.ok ? { kind: "idle" } : { kind: "failed", action, code: r.code });
    focusBar();
  };
  const cancel = () => {
    setState({ kind: "idle" });
    focusBar();
  };

  if (state.kind === "failed") {
    const retry = canRetry(state.code);
    return (
      <div ref={bar} className="decision-bar">
        <div className="decision-message" id={messageId}>
          <p className="decision-error">{t.failed[labelOf(state.action)]}</p>
          <p className="decision-info">{t.why(state.code)}</p>
          <p className="decision-info">{text.codeLine(state.code)}</p>
        </div>
        <div className="decision-actions">
          {retry && (
            <Button variant="primary" describedBy={messageId} onClick={() => void act(state.action)}>
              {t.retry}
            </Button>
          )}
          <Button variant="ghost" describedBy={retry ? undefined : messageId} onClick={cancel}>
            {t.cancel}
          </Button>
        </div>
      </div>
    );
  }

  const busy = state.kind === "busy" ? state : null;
  const label = (a: DecisionAction, idle: string) => (busy && labelOf(busy.action) === labelOf(a) ? t.busy[labelOf(a)] : idle);
  const reading = busy && busy.total > 0 && (
    <div className="decision-message">
      <p className="decision-info" id={readingId}>
        {t.reading(busy.done, busy.total)}
      </p>
      <div className="decision-progress" role="progressbar" aria-labelledby={readingId} aria-valuemin={0} aria-valuemax={busy.total} aria-valuenow={busy.done}>
        <div className="decision-progress-fill" style={{ "--progress": busy.done / busy.total } as CSSProperties} />
      </div>
    </div>
  );

  if (standing) {
    const undo: DecisionAction = { kind: "undo" };
    return (
      <div ref={bar} className="decision-bar">
        {reading}
        <div className="decision-decided">
          <p className="decision-info" id={messageId}>
            {t.decided(standing.state, localNow(new Date(epochMs(standing.at))), today)}
          </p>
          <Button variant="ghost-action" describedBy={messageId} busy={busy !== null} onClick={() => void act(undo)}>
            {label(undo, t.undo)}
          </Button>
        </div>
      </div>
    );
  }

  const decide = (s: "approved" | "revision" | "held"): DecisionAction => ({ kind: "decide", state: s, notes: [] });
  return (
    <div ref={bar} className="decision-bar">
      {reading}
      <div className="decision-actions">
        <Button variant="primary" busy={busy !== null} onClick={() => void act(decide("approved"))}>
          {label(decide("approved"), t.approve)}
        </Button>
        <Button variant="secondary" busy={busy !== null} onClick={() => void act(decide("revision"))}>
          {label(decide("revision"), t.revise)}
        </Button>
        <Button variant="ghost-action" busy={busy !== null} onClick={() => void act(decide("held"))}>
          {label(decide("held"), t.hold)}
        </Button>
      </div>
    </div>
  );
}
