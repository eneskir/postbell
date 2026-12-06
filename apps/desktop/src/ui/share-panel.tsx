import { useEffect, useReducer, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import type { ContentFile } from "../core/manifest.ts";
import { nextReturnStep, panelSteps } from "../core/panel-steps.ts";
import { checklistOf, type Todo } from "../core/platform-rules.ts";
import type { Share } from "../core/shares.ts";
import { timeOf } from "../core/time.ts";
import { Button, Check, Icon, Notice, Tag, type ButtonVariant } from "./components.tsx";
import { assertNever, type Route } from "./route.ts";
import { text } from "./text.ts";

const COPIED_MS = 1500;

export type ShareActions = {
  readonly copy: () => Promise<boolean>;
  readonly reveal: () => void;
  readonly open: () => void;
  readonly restore: () => void;
  readonly mark: () => void;
  readonly skip: () => void;
  readonly undo: () => void;
  readonly addAccount: () => void;
};

type Props = {
  readonly share: Share;
  readonly sizeOf: (f: ContentFile) => number | undefined;
  readonly url: string | null;
  readonly go: (r: Route) => void;
  readonly actions: ShareActions;
};

export function SharePanel({ share: s, sizeOf, url, go, actions }: Props) {
  const missing = s.blockers.includes("file-missing");
  const file = s.entry.files[0];
  const tag = headTag(s);
  const steps = panelSteps(s);
  const [returnStep, move] = useReducer(nextReturnStep, "idle");
  const asking = returnStep === "asking" && steps.mark.kind === "ready";
  const finished = steps.mark.kind === "done";
  const markButton = useRef<HTMLButtonElement>(null);
  // Set when the pressed button goes away (skip, an answer to the question): focus moves to the mark button.
  const focusMark = useRef(false);
  useEffect(() => {
    if (!focusMark.current || asking) return;
    focusMark.current = false;
    markButton.current?.focus();
  }, [finished, asking]);
  const skip = () => {
    focusMark.current = true;
    actions.skip();
  };
  useEffect(() => {
    const focused = () => move("focused");
    window.addEventListener("focus", focused);
    return () => window.removeEventListener("focus", focused);
  }, []);
  const open = () => {
    actions.open();
    move("opened");
  };
  const answer = (shared: boolean) => {
    focusMark.current = true;
    if (shared) actions.mark();
    move("answered");
  };
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(0), COPIED_MS);
    return () => clearTimeout(t);
  }, [copied]);
  useEffect(() => setCopied(0), [s.id]);
  const copy = () => void actions.copy().then((ok) => ok && setCopied(Date.now()));
  const shareButton = useRef<HTMLButtonElement>(null);
  const focusShare = useRef(false);
  useEffect(() => {
    if (!focusShare.current || missing) return;
    focusShare.current = false;
    shareButton.current?.focus();
  }, [missing]);
  const restore = () => {
    focusShare.current = true;
    actions.restore();
  };
  const toSettings = () => go({ kind: "brand-settings", brand: s.brand });
  return (
    <>
      <div className="share-head">
        {tag}
        <h2 className="panel-heading">{s.content.title}</h2>
      </div>
      {s.account && s.plannedAt.kind === "unscheduled" && s.status.kind === "upcoming" && (
        <Notice tone="neutral" action={{ label: text.share.addTime, onClick: toSettings }}>
          {text.share.noTimeNotice(s.platform)}
        </Notice>
      )}
      <Preview file={file} url={missing ? null : url} />
      <p className={`share-file${missing ? " share-file-missing" : ""}`}>{text.share.fileLine(file, missing ? null : (sizeOf(file) ?? null))}</p>
      {missing && (
        <div className="share-missing">
          <p className="share-missing-text">{text.share.missingNotice}</p>
          <Button variant="primary" onClick={restore}>
            {text.share.restore}
          </Button>
        </div>
      )}
      <hr className="share-divider" />
      <section className="share-step">
        <h3 className="share-step-title">{text.share.steps.prepare}</h3>
        <p className="share-caption">{s.entry.text}</p>
        <div className="share-actions">
          <Button variant="tertiary" onClick={copy}>
            <span className="copy-label">
              {text.share.copy}
              <span className={copied ? "copy-tick copy-tick-on" : "copy-tick"}>
                <Icon name="tick" />
              </span>
            </span>
          </Button>
          <span className="visually-hidden" role="status">
            {copied ? text.toast.copied : ""}
          </span>
          {steps.reveal && (
            <Button variant="tertiary" onClick={actions.reveal}>
              {text.share.reveal}
            </Button>
          )}
        </div>
      </section>
      <section className="share-step">
        <h3 className="share-step-title">{text.share.steps.share}</h3>
        {shareStep(s, sizeOf, steps.share, open, asking ? "secondary" : "primary", actions.addAccount, shareButton)}
      </section>
      <section className="share-step">
        <h3 className="share-step-title">{text.share.steps.mark}</h3>
        {/* Always mounted so that screen readers announce the question when it appears. */}
        <p className={asking ? "share-question" : "visually-hidden"} role="status">
          {asking ? text.share.returned(s.platform) : ""}
        </p>
        {asking ? (
          <div className="share-actions">
            <Button variant="primary" onClick={() => answer(true)}>
              {text.share.shared}
            </Button>
            <Button variant="ghost" onClick={() => answer(false)}>
              {text.share.notYet}
            </Button>
          </div>
        ) : (
          <Button variant="secondary" ref={markButton} onClick={finished ? actions.undo : actions.mark}>
            {finished ? text.share.undo : text.share.mark}
          </Button>
        )}
      </section>
      {steps.skip && (
        <>
          <hr className="share-divider" />
          <div className="share-defer">
            <Button variant="ghost" onClick={skip}>
              {text.share.skip}
            </Button>
            <p className="share-note">{text.share.skipNote}</p>
          </div>
        </>
      )}
    </>
  );
}

function shareStep(s: Share, sizeOf: Props["sizeOf"], state: ReturnType<typeof panelSteps>["share"], open: () => void, openVariant: ButtonVariant, toAccounts: () => void, ref: Ref<HTMLButtonElement>): ReactNode {
  if (state.kind === "blocked" && state.reason === "file-missing") return <p className="share-hint share-hint-muted">{text.share.fileWait}</p>;
  if (state.kind === "blocked" || !s.account)
    return (
      <>
        <Button variant="primary" onClick={toAccounts}>
          {text.share.addAccount(s.platform)}
        </Button>
        <p className="share-hint">{text.share.noAccount(s.platform)}</p>
      </>
    );
  return (
    <>
      <Checklist share={s} handle={s.account.handle} sizeOf={sizeOf} />
      <Button variant={openVariant} ref={ref} onClick={open}>
        {text.share.open(s.account.handle, s.platform)}
      </Button>
    </>
  );
}

// The to-dos block nothing and are kept only while the panel stays on this share (it remounts per share).
function Checklist({ share: s, handle, sizeOf }: { share: Share; handle: string; sizeOf: Props["sizeOf"] }) {
  const list = checklistOf(s.entry, sizeOf);
  const [done, setDone] = useState<ReadonlySet<Todo["todo"]>>(new Set());
  const tick = (todo: Todo["todo"], on: boolean) =>
    setDone((d) => {
      const next = new Set(d);
      if (on) next.add(todo);
      else next.delete(todo);
      return next;
    });
  return (
    <ul className="checks">
      {list.todos.map((t) => (
        <li key={t.todo}>
          <Check checked={done.has(t.todo)} onChange={(on) => tick(t.todo, on)}>
            {t.todo === "account" ? text.share.accountCheck(handle, s.platform) : text.share.checks.aiLabel(t.aiSwitch)}
          </Check>
        </li>
      ))}
      {list.failed.map((f, i) => (
        <li key={`${f.measure}-${i}`} className="check-result check-failed">
          <span className="check-mark" aria-hidden="true">
            !
          </span>
          {text.share.checks.failed(f)}
        </li>
      ))}
      {list.passed.length > 0 && (
        <li className="check-result check-passed">
          <span className="check-mark" aria-hidden="true">
            ✓
          </span>
          {text.share.checks.passed(list.passed)}
        </li>
      )}
    </ul>
  );
}

function headTag(s: Share): ReactNode {
  const st = s.status;
  switch (st.kind) {
    case "late":
      return <Tag tone="danger">{text.share.late(st.lateByMin)}</Tag>;
    case "due":
      return <Tag tone="warning">{text.today.due}</Tag>;
    case "done":
      return <Tag tone="success">{text.share.done(timeOf(st.at))}</Tag>;
    case "skipped":
      return <Tag tone="neutral">{text.share.skipped(timeOf(st.at))}</Tag>;
    case "upcoming":
      return s.plannedAt.kind === "unscheduled" ? <Tag tone="neutral">{text.share.noTime}</Tag> : null;
    default:
      return assertNever(st);
  }
}

export function Preview({ file, url }: { file: ContentFile; url: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  const style = { "--preview-ratio": file.width / file.height } as CSSProperties;
  const media =
    url === null || failed === url ? (
      <span className="share-preview-media share-preview-empty" style={style} />
    ) : file.kind === "image" ? (
      <img className="share-preview-media" style={style} src={url} alt="" onError={() => setFailed(url)} />
    ) : (
      <video className="share-preview-media" style={style} src={`${url}#t=0.1`} muted playsInline preload="metadata" onError={() => setFailed(url)} />
    );
  return (
    <div className="share-preview" aria-hidden="true">
      {media}
    </div>
  );
}
