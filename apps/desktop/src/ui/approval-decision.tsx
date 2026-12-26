import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import type { TargetOption, TargetPlace } from "../core/approval-card.ts";
import { DECISION_FILE, instantOf as epochMs, NOTE_LIMITS, targetKey, type Note, type NoteTarget } from "../core/decision.ts";
import { canRetry, standingDecision, type DecidablePackage, type DecisionAction, type Progress, type WriteFailure, type WriteOutcome } from "../core/decision-write.ts";
import type { EntryPlatform } from "../core/manifest.ts";
import type { LocalDate } from "../core/time.ts";
import { localNow } from "./clock.ts";
import { Button } from "./components.tsx";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "./menu.tsx";
import { text } from "./text.ts";

type Props = {
  readonly pkg: DecidablePackage;
  readonly today: LocalDate;
  // Where a note can be tied, in the card's order; the first is the whole content.
  readonly targets: readonly TargetOption[];
  // The image shown large: an empty note is tied to it, and to the whole content once none is.
  readonly looking: NoteTarget | null;
  // The platforms an approval shares on, once one is skipped; null while none is.
  readonly shared: readonly EntryPlatform[] | null;
  // Another write to the decision file runs.
  readonly locked: boolean;
  // The pictures that changed since the card opened, and whether something else did; null when nothing changed.
  readonly changed: { readonly names: readonly TargetPlace[]; readonly more: boolean } | null;
  // Why «Onayla» is closed; null when it is open.
  readonly blocked: string | null;
  // Notes added since the last decision; they are written with the next one.
  readonly notes: readonly Note[];
  // The numbers of the pages the designer corrected; they are written with the next decision too.
  readonly corrected: readonly number[];
  // Why no decision can be taken: a corrected page is not finished. Null when all are. `wrong`: it cannot be drawn, and is
  // not just waiting to be filled in.
  readonly unfinished: { readonly why: string; readonly wrong: boolean } | null;
  readonly addNote: (note: Note) => void;
  // Writes the decision and resolves once the package is read again.
  readonly run: (action: DecisionAction, progress: Progress) => Promise<WriteOutcome>;
};

type Verb = "approved" | "revision" | "held" | "undo";

type BarState =
  | { readonly kind: "idle" }
  | { readonly kind: "busy"; readonly verb: Verb; readonly done: number; readonly total: number }
  | { readonly kind: "failed"; readonly verb: Verb; readonly code: WriteFailure };

// How long new content is on screen before «Onayla» takes a press.
const SETTLE_MS = 1000;

// The decision bar fixed under the content card: the note compose block, then Onayla, Değişsin, Beklet; while the files
// are read, their count; a write that failed, with its reason and code; a decision that stands, with its time and
// «Kararı geri al».
export function DecisionBar({ pkg, today, targets, looking, shared, locked, changed, blocked, notes, corrected, unfinished, addNote, run }: Props) {
  const [state, setState] = useState<BarState>({ kind: "idle" });
  const lookingKey = targetKey(looking ?? { kind: "content" });
  const [draft, setDraft] = useState<Draft>({ key: lookingKey, text: "" });
  const [followed, setFollowed] = useState(lookingKey);
  if (followed !== lookingKey) {
    setFollowed(lookingKey);
    if (draft.text.trim() === "") setDraft({ key: lookingKey, text: "" });
  }
  // The next note is about the image shown now, wherever the last one was tied.
  const emptied = (d: Draft): Draft => ({ key: looking ? lookingKey : d.key, text: "" });
  const bar = useRef<HTMLDivElement>(null);
  const messageId = useId();
  const readingId = useId();
  const blockedId = useId();
  const t = text.approval.decision;
  const standing = standingDecision(pkg);
  // The content on screen. «Onayla» and «Yeniden dene» are new buttons once it changes, so a press that began on the old
  // content, such as the click that brings the window back, approves nothing. Postbell's own decision file is not content.
  const version = useMemo(() => JSON.stringify([pkg.manifest, pkg.files.filter((f) => f.path !== DECISION_FILE)]), [pkg]);

  // A press right after the content changed was meant for the one before.
  const settled = useRef({ version, at: Number.NEGATIVE_INFINITY });
  useEffect(() => {
    if (settled.current.version !== version) settled.current = { version, at: performance.now() };
  }, [version]);

  // The pressed button is gone or renamed once the bar changes, so focus goes to the bar's first decision button; focus
  // the designer moved elsewhere in the meantime stays there.
  const focusBar = () =>
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && !bar.current?.contains(active)) return;
      bar.current?.querySelector<HTMLButtonElement>(".decision-actions button:enabled, .decision-decided button:enabled")?.focus();
    });
  // A retry takes the notes as they are now, with any added after the failure. A note typed but not added goes with the
  // decision, so pressing a decision button never drops it.
  const act = async (verb: Verb) => {
    if (unfinished !== null) return;
    if (verb === "approved" && performance.now() - settled.current.at < SETTLE_MS) return;
    const typed = typedNote(draft, targets, notes);
    const action: DecisionAction = verb === "undo" ? { kind: "undo" } : { kind: "decide", state: verb, notes: typed ? [...notes, typed] : notes };
    setState({ kind: "busy", verb, done: 0, total: 0 });
    let next: BarState = { kind: "idle" };
    try {
      const r = await run(action, (done, total) => setState({ kind: "busy", verb, done, total }));
      if (!r.ok) next = { kind: "failed", verb, code: r.code };
      else if (typed) setDraft(emptied);
    } finally {
      setState(next);
      focusBar();
    }
  };
  const cancel = () => {
    setState({ kind: "idle" });
    focusBar();
  };

  const busy = state.kind === "busy" ? state : null;
  const waiting = busy !== null || locked;
  // A approves, R requests changes, H holds, while no decision stands and no field, menu or dialog has the key.
  const keys = useRef({ ready: false, approve: false, act });
  useEffect(() => {
    keys.current = { ready: !standing && state.kind === "idle" && !waiting, approve: blocked === null, act };
  });
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.defaultPrevented || e.repeat) return;
      const verb = ({ a: "approved", r: "revision", h: "held" } as const)[e.key.toLowerCase()];
      const k = keys.current;
      if (!verb || !k.ready || (verb === "approved" && !k.approve)) return;
      if (document.querySelector("dialog[open], [role=menu]") !== null) return;
      if (e.target instanceof HTMLElement && e.target.matches("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      void k.act(verb);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const label = (verb: Verb, idle: string) => (busy?.verb === verb ? t.busy[verb] : idle);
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
    return (
      <div ref={bar} className="decision-bar">
        {reading}
        <div className="decision-decided">
          <p className="decision-info" id={messageId}>
            {t.decided(standing.state, localNow(new Date(epochMs(standing.at))), today)}
          </p>
          <Button variant="ghost-action" describedBy={messageId} busy={waiting} onClick={() => void act("undo")}>
            {label("undo", t.undo)}
          </Button>
        </div>
      </div>
    );
  }

  const compose = <NoteCompose targets={targets} notes={notes} addNote={addNote} draft={draft} setDraft={setDraft} emptied={emptied} disabled={busy !== null} />;

  if (state.kind === "failed") {
    const retry = canRetry(state.code);
    return (
      <div ref={bar} className="decision-bar">
        {compose}
        <div className="decision-message" id={messageId}>
          <p className="decision-error">{t.failed[state.verb]}</p>
          <p className="decision-info">{t.why(state.code)}</p>
          <p className="decision-info">{text.codeLine(state.code)}</p>
        </div>
        <div className="decision-actions">
          {retry && (
            <Button key={version} variant="primary" describedBy={messageId} busy={locked} onClick={() => void act(state.verb)}>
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

  // What a decision now carries: the platforms it shares on, the notes it writes and, once they are finished, the pages.
  const toFill = unfinished?.wrong === false;
  const saves = toFill ? [] : corrected;
  const lines = [...(shared ? [text.approval.skip.only(shared)] : []), ...(notes.length + saves.length > 0 ? [text.approval.notes.pending(notes.length, saves)] : [])];
  const counted = lines.length > 0 || changed !== null ? messageId : undefined;
  // A closed button stays focusable so that a screen reader reads why.
  const why = unfinished?.why ?? blocked;
  const others = [...(unfinished !== null ? [blockedId] : []), ...(counted ? [counted] : [])].join(" ") || undefined;
  const approveBy = [...(why !== null ? [blockedId] : []), ...(counted ? [counted] : [])].join(" ") || undefined;
  return (
    <div ref={bar} className="decision-bar">
      {compose}
      {reading ||
        ((why !== null || counted) && (
          <div className="decision-message">
            {why !== null && (
              <p className={toFill ? "decision-info" : "decision-error"} id={blockedId}>
                {why}
              </p>
            )}
            {counted && (
              <div className="decision-message" id={counted}>
                {changed && <p className="card-changed">{text.approval.changed.whileOpen(changed.names, changed.more)}</p>}
                {lines.map((l) => (
                  <p key={l} className="decision-info">
                    {l}
                  </p>
                ))}
              </div>
            )}
          </div>
        ))}
      <div className="decision-actions">
        <Button key={version} variant="primary" describedBy={approveBy} busy={waiting || why !== null} onClick={() => void act("approved")}>
          {label("approved", pkg.review.kind === "changed" && pkg.review.since === "approved" ? t.reapprove : t.approve)}
        </Button>
        <Button variant="secondary" describedBy={others} busy={waiting || unfinished !== null} onClick={() => void act("revision")}>
          {label("revision", t.revise)}
        </Button>
        <Button variant="ghost-action" describedBy={others} busy={waiting || unfinished !== null} onClick={() => void act("held")}>
          {label("held", t.hold)}
        </Button>
      </div>
    </div>
  );
}

// The target and «Notu ekle» beside it, the note field under them. The menu opens upward: the bar is the window's
// bottom. A note is added only with text, and only while the decision file takes more notes.
function NoteCompose({ targets, notes, addNote, draft, setDraft, emptied, disabled }: { targets: readonly TargetOption[]; notes: readonly Note[]; addNote: (note: Note) => void; draft: Draft; setDraft: (change: (d: Draft) => Draft) => void; emptied: (d: Draft) => Draft; disabled: boolean }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const fullId = useId();
  const n = text.approval.notes;
  const chosen = chosenTarget(draft, targets);
  const name = chosen ? n.place(chosen.place) : "";
  const full = notes.length >= NOTE_LIMITS.count;
  const add = () => {
    const note = typedNote(draft, targets, notes);
    if (!note) return;
    addNote(note);
    setDraft(emptied);
    // «Notu ekle» turns off with the empty field, so the next note is typed where the last one was.
    field.current?.focus();
  };
  return (
    <div className="note-compose">
      <div className="note-compose-line">
        <Menu>
          <MenuTrigger asChild disabled={disabled}>
            <button type="button" className="field note-target" aria-label={`${n.target}: ${name}`}>
              <span className="note-target-value">{name}</span>
              <span aria-hidden="true">▾</span>
            </button>
          </MenuTrigger>
          <MenuContent side="top" align="start" fit sideOffset={MENU_GAP} alignOffset={0}>
            <MenuRadioGroup value={chosen ? targetKey(chosen.target) : draft.key}>
              {targets.map((o) => (
                <MenuRadioItem key={targetKey(o.target)} value={targetKey(o.target)} onSelect={() => setDraft((d) => ({ ...d, key: targetKey(o.target) }))}>
                  {n.place(o.place)}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
        <Button variant="tertiary" disabled={disabled || full || draft.text.trim() === ""} describedBy={full ? fullId : undefined} onClick={add}>
          {n.add}
        </Button>
      </div>
      <textarea
        ref={field}
        className="field note-field"
        rows={1}
        value={draft.text}
        maxLength={NOTE_LIMITS.text}
        placeholder={n.placeholder}
        aria-label={n.field}
        aria-describedby={full ? fullId : undefined}
        disabled={disabled}
        onChange={(e) => {
          const value = e.target.value;
          setDraft((d) => ({ ...d, text: value }));
        }}
      />
      {full && (
        <p className="decision-info" id={fullId}>
          {n.full}
        </p>
      )}
    </div>
  );
}

// The note field's text and the target picked for it.
type Draft = { readonly key: string; readonly text: string };

const chosenTarget = (draft: Draft, targets: readonly TargetOption[]) => targets.find((o) => targetKey(o.target) === draft.key) ?? targets[0];

// The note the field holds: only with text, and only while the decision file takes more notes.
function typedNote(draft: Draft, targets: readonly TargetOption[], notes: readonly Note[]): Note | null {
  const chosen = chosenTarget(draft, targets);
  const body = draft.text.trim();
  return chosen && body !== "" && notes.length < NOTE_LIMITS.count ? { text: body, target: chosen.target } : null;
}

// The menu opens 4 px from its trigger (popover rule 26).
const MENU_GAP = 4;
