import { useEffect, useReducer, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import type { ContentFile } from "../core/manifest.ts";
import { canSchedule, nextReturnStep, panelSteps, shareFlow, type FlowStep, type StepFile, type StepPost } from "../core/panel-steps.ts";
import { checklistOf, type Todo } from "../core/platform-rules.ts";
import { LINK_MAX, postLinkOf, type LinkProblem } from "../core/post-link.ts";
import { isStale, type Share } from "../core/shares.ts";
import type { NamedProfile } from "../core/browsers.ts";
import type { ForeignAccount } from "../core/text-checks.ts";
import type { Snippet } from "../core/store.ts";
import { timeOf, type LocalMs } from "../core/time.ts";
import { Button, Check, CopyButton, Notice, Tag, Thumb, type ButtonVariant } from "./components.tsx";
import { assertNever, type Route } from "./route.ts";
import { RepeatWarning, type ShownRepeat } from "./repeat-warning.tsx";
import { ForeignWarning, HiddenNote, PostText } from "./text-warnings.tsx";
import { text } from "./text.ts";

export type ShareActions = {
  // `failed`: the toast when the clipboard refuses; the caption's by default.
  readonly copy: (value: string, failed?: string) => Promise<boolean>;
  // All files of the text's own post: Explorer shows them in one folder.
  readonly reveal: (files: readonly ContentFile[]) => void;
  readonly open: () => void;
  // Gives the files to another program: by dragging them out of the window, or through the clipboard.
  readonly drag: (files: readonly ContentFile[]) => void;
  readonly copyFiles: (files: readonly ContentFile[]) => Promise<boolean>;
  readonly restore: (file: ContentFile) => void;
  // `link`: a checked post link, or none.
  readonly mark: (link?: string) => void;
  // Scheduled on the platform; for a post changed since, that the platform's copy was changed too.
  readonly schedule: () => void;
  readonly skip: () => void;
  readonly undo: () => void;
  readonly addAccount: () => void;
};

type Props = {
  readonly share: Share;
  readonly now: LocalMs;
  // A file's bytes, undefined when the package folder lacks it.
  readonly sizeOf: (f: ContentFile) => number | undefined;
  readonly urlOf: (f: ContentFile) => string | null;
  // An Instagram page cropped in Postbell: its picture, and the button that shows its file in Postbell's data folder.
  readonly cropOf: (f: ContentFile) => Cropped | null;
  readonly snippets: readonly Snippet[];
  // The shared post this one repeats.
  readonly repeat: ShownRepeat | null;
  // Other brands' accounts its texts name.
  readonly foreign: readonly ForeignAccount[];
  // The browser profile the share page opens in; null for the default browser, and until the profiles are read.
  readonly opensIn: NamedProfile | null;
  readonly go: (r: Route) => void;
  readonly actions: ShareActions;
  // «Düzenle» and «Kaldır» of a post Postbell wrote.
  readonly tools: ReactNode;
  // In the weekly session the bar under the panel marks the post, and its files go to the browser beside it.
  readonly session?: boolean;
};

export type Cropped = { readonly url: string; readonly reveal: () => void };

export function SharePanel({ share: s, now, sizeOf, urlOf, cropOf, snippets, repeat, foreign, opensIn, go, actions, tools, session = false }: Props) {
  const flow = shareFlow(s.entry);
  const missing = s.blockers.includes("file-missing");
  const missingLabels = flow.files.flatMap((f) => (sizeOf(f.file) === undefined ? [f.label] : []));
  // Null for a text-only post, which has no file to show.
  const file = s.entry.files[0] ?? null;
  const tag = headTag(s);
  const steps = panelSteps(s);
  const present = s.entry.files.filter((f) => sizeOf(f) !== undefined);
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
  const [link, setLink] = useState("");
  const [problem, setProblem] = useState<LinkProblem | null>(null);
  const linkField = useRef<HTMLInputElement>(null);
  // A wrong link holds the mark: it shows why and keeps the field focused.
  const markShared = () => {
    const l = postLinkOf(s.platform, link);
    if (l.kind === "wrong") {
      setProblem(l.problem);
      linkField.current?.focus();
      return false;
    }
    actions.mark(l.kind === "link" ? l.url : undefined);
    return true;
  };
  const answer = (shared: boolean) => {
    if (shared && !markShared()) return;
    focusMark.current = true;
    move("answered");
  };
  const schedulable = canSchedule(s, now);
  const schedule = () => {
    focusMark.current = true;
    if (asking) move("answered");
    actions.schedule();
  };
  const shareButton = useRef<HTMLButtonElement>(null);
  const focusShare = useRef(false);
  useEffect(() => {
    if (!focusShare.current || missing) return;
    focusShare.current = false;
    shareButton.current?.focus();
  }, [missing]);
  const restore = (f: ContentFile) => {
    focusShare.current = true;
    actions.restore(f);
  };
  // Ctrl+C with nothing selected copies the first caption, Ctrl+O opens the share page, Ctrl+Enter marks the post shared.
  const canOpen = steps.share.kind === "ready" && !!s.account;
  const canMark = session || (!finished && !asking);
  const markNow = session ? actions.schedule : markShared;
  // Read by the key handler: the latest render's actions without re-adding the listener on every render.
  const keys = useRef({ canOpen, canMark, open, markNow });
  useEffect(() => {
    keys.current = { canOpen, canMark, open, markNow };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      const k = keys.current;
      const key = e.key.toLowerCase();
      const inField = e.target instanceof HTMLElement && e.target.matches("input, textarea, [contenteditable]");
      // A dialog over the panel, or a field outside it (History's search, a form), owns these keys.
      const elsewhere = document.querySelector("dialog[open]") !== null || (inField && !(e.target as HTMLElement).closest("aside.panel"));
      if (elsewhere) return;
      // The first post's copy button, so the key shows the same tick as a click.
      const copy = document.querySelector<HTMLButtonElement>(".share-caption + .share-actions > button");
      if (key === "c" && copy && !inField && (window.getSelection()?.toString() ?? "") === "") copy.click();
      else if (key === "o" && k.canOpen) k.open();
      else if (key === "enter" && k.canMark) k.markNow();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const toSettings = () => go({ kind: "brand-settings", brand: s.brand });
  const post = (p: StepPost, title: string, hint: string | null) => (
    <PostStep key={`${s.id}-${p.reply ?? "post"}`} share={s} post={p} title={title} hint={hint} listed={flow.listed} snippets={p.reply === null ? snippets : []} sizeOf={sizeOf} urlOf={urlOf} cropOf={cropOf} actions={actions} restore={restore} session={session} />
  );
  const step = (st: FlowStep): ReactNode => {
    switch (st.kind) {
      case "prepare":
        return post(st.post, text.share.steps.prepare(st.at), null);
      case "post":
        return post(st.post, text.share.steps.post(st.at, st.n), st.n === 1 ? null : text.share.threadHint(st.n, st.of));
      case "reply":
        return post(st.post, text.share.steps.reply(st.at, st.n), text.share.replyHint(st.n));
      case "share":
        return (
          <section key="share" className="share-step">
            <h3 className="share-step-title">{text.share.steps.share(st.at)}</h3>
            {shareStep(s, sizeOf, steps.share, opensIn, open, session || asking || finished ? "secondary" : "primary", actions.addAccount, shareButton)}
          </section>
        );
      case "mark":
        return session ? null : (
          <section key="mark" className="share-step">
            <h3 className="share-step-title">{text.share.steps.mark(st.at)}</h3>
            {/* Always mounted so that screen readers announce the question when it appears. */}
            <p className={asking ? "share-question" : "visually-hidden"} role="status">
              {asking ? text.share.returned(s.platform) : ""}
            </p>
            {!finished && (
              <div className="form-field">
                <input
                  ref={linkField}
                  className="field field-block"
                  type="text"
                  inputMode="url"
                  value={link}
                  maxLength={LINK_MAX * 2}
                  placeholder={text.share.link}
                  aria-label={text.share.link}
                  spellCheck={false}
                  autoComplete="off"
                  aria-invalid={problem ? true : undefined}
                  aria-describedby={problem ? `${s.id}-link-note` : undefined}
                  onChange={(e) => {
                    setLink(e.target.value);
                    setProblem(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    // Ctrl+Enter here must not mark a second time through the panel's own shortcut.
                    e.preventDefault();
                    if (asking) return answer(true);
                    focusMark.current = markShared();
                  }}
                />
                {problem && (
                  <span className="form-field-error" id={`${s.id}-link-note`} role="alert">
                    {text.share.linkProblem(s.platform, problem)}
                  </span>
                )}
              </div>
            )}
            {asking ? (
              <div className="share-actions">
                <Button variant="primary" onClick={() => answer(true)}>
                  {text.share.shared}
                </Button>
                {schedulable && (
                  <Button variant="tertiary" onClick={schedule}>
                    {text.share.scheduledIt}
                  </Button>
                )}
                <Button variant="ghost" onClick={() => answer(false)}>
                  {text.share.notYet}
                </Button>
              </div>
            ) : (
              <>
                <Button variant="secondary" ref={markButton} onClick={finished ? actions.undo : markShared}>
                  {finished ? text.share.undo : text.share.mark}
                </Button>
                {schedulable && (
                  <Button variant="secondary" onClick={schedule}>
                    {text.share.markScheduled}
                  </Button>
                )}
              </>
            )}
          </section>
        );
      default:
        return assertNever(st);
    }
  };
  return (
    <>
      <div className="share-head">
        {tag}
        <h2 className="panel-heading">{s.content.title}</h2>
        {tools}
      </div>
      {s.status.kind === "scheduled" && isStale(s) && (
        <Notice tone="neutral" stacked action={session ? undefined : { label: text.share.changedThere, onClick: schedule }}>
          {[s.status.moved ? text.share.moved(s.platform, s.status.there, s.plannedAt) : null, s.status.edited ? text.share.edited(s.platform) : null]
            .flatMap((x) => x?.split("\n") ?? [])
            .map((x) => (
              <span key={x} className="notice-line">
                {x}
              </span>
            ))}
        </Notice>
      )}
      {!finished && <ForeignWarning accounts={foreign} />}
      {!finished && repeat && <RepeatWarning repeats={[repeat]} />}
      {s.account && s.plannedAt.kind === "unscheduled" && s.status.kind === "upcoming" && (
        <Notice tone="neutral" action={{ label: text.share.addTime, onClick: toSettings }}>
          {text.share.noTimeNotice(s.platform)}
        </Notice>
      )}
      {flow.listed ? (
        missingLabels.length > 0 && <p className="share-missing-text">{text.share.missingFiles(missingLabels)}</p>
      ) : (
        file && (
          <>
            <DragOut files={present} drag={actions.drag}>
              <Preview file={file} url={missing ? null : urlOf(file)} />
            </DragOut>
            <p className={`share-file${missing ? " share-file-missing" : ""}`}>{text.share.fileLine(file, missing ? null : (sizeOf(file) ?? null))}</p>
            {missing && (
              <div className="share-missing">
                <p className="share-missing-text">{text.share.missingNotice}</p>
                <Button variant="primary" onClick={() => restore(file)}>
                  {text.share.restore}
                </Button>
              </div>
            )}
          </>
        )
      )}
      <hr className="share-divider" />
      {flow.steps.map(step)}
      {steps.skip && !session && (
        <>
          <hr className="share-divider" />
          <div className="share-defer">
            <Button variant="ghost-action" onClick={skip}>
              {text.share.skip}
            </Button>
            <p className="share-note">{text.share.skipNote}</p>
          </div>
        </>
      )}
    </>
  );
}

type PostProps = {
  readonly share: Share;
  readonly post: StepPost;
  readonly title: string;
  readonly hint: string | null;
  readonly listed: boolean;
  readonly snippets: readonly Snippet[];
  readonly sizeOf: Props["sizeOf"];
  readonly urlOf: (f: ContentFile) => string | null;
  readonly cropOf: Props["cropOf"];
  readonly actions: ShareActions;
  readonly restore: (f: ContentFile) => void;
  readonly session: boolean;
};

// A picture that can be dragged into the browser's upload area, with all of its post's files at once.
function DragOut({ files, drag, children }: { files: readonly ContentFile[]; drag: ShareActions["drag"]; children: ReactNode }) {
  if (files.length === 0) return children;
  return (
    <div
      className="drag-out"
      draggable
      title={text.share.dragOut(files.length)}
      onDragStart={(e) => {
        // Windows takes the drag over from the page, which cannot hand files to another program.
        e.preventDefault();
        drag(files);
      }}
    >
      {children}
    </div>
  );
}

// A text to post, the button that copies it, its files' folder and, when the files are listed, each file with its alt text.
function PostStep({ share: s, post: p, title, hint, listed, snippets, sizeOf, urlOf, cropOf, actions, restore, session }: PostProps) {
  // A snippet the text already holds is left out, so it is not pasted twice.
  const extra = snippets.filter((x) => !p.text.includes(x.text));
  const present = p.files.filter((f) => sizeOf(f.file) !== undefined).map((f) => f.file);
  return (
    <section className="share-step">
      <h3 className="share-step-title">{title}</h3>
      {hint !== null && <p className="share-hint share-hint-muted">{hint}</p>}
      <p className="share-caption">
        <PostText text={p.text} />
      </p>
      <div className="share-actions">
        <CopyButton label={text.share.copy} copy={() => actions.copy(p.text)} />
        {present.length > 0 &&
          (session ? (
            <CopyButton label={text.share.copyFiles(present.length)} copied={text.toast.filesCopied} copy={() => actions.copyFiles(present)} />
          ) : (
            <Button variant="tertiary" onClick={() => actions.reveal(present)}>
              {p.files.length > 1 ? text.share.revealMany : text.share.reveal}
            </Button>
          ))}
      </div>
      {session && present.length > 0 && <p className="share-hint share-hint-muted">{text.share.dragHint(present.length)}</p>}
      <HiddenNote text={p.text} />
      {extra.length > 0 && (
        <div className="share-snippets" role="group" aria-label={text.snippets.group}>
          <span className="share-hint share-hint-muted">{text.snippets.group}</span>
          {extra.map((x) => (
            <CopyButton key={x.id} icon label={x.name} copy={() => actions.copy(x.text)} />
          ))}
        </div>
      )}
      {listed && p.files.map((f) => <FileRow key={f.file.id} item={f} size={sizeOf(f.file)} url={urlOf(f.file)} cropped={cropOf(f.file)} actions={actions} restore={restore} post={present} />)}
    </section>
  );
}

type RowProps = { item: StepFile; size: number | undefined; url: string | null; cropped: Cropped | null; actions: ShareActions; restore: (f: ContentFile) => void; post: readonly ContentFile[] };

// A file without an alt text shows its name and size instead; a missing one says so and offers to choose it. A cropped
// page shows its crop, which lives in Postbell's data folder, with a button that shows it there.
function FileRow({ item: { file, label }, size, url, cropped, actions, restore, post }: RowProps) {
  const missing = size === undefined;
  const crop = missing ? null : cropped;
  return (
    <div className="share-item">
      <DragOut files={missing ? [] : post} drag={actions.drag}>
        <Thumb file={file} url={missing ? null : (crop?.url ?? url)} className="share-item-thumb" />
      </DragOut>
      <div className="share-item-text">
        <p className="share-item-name">{text.share.item(label)}</p>
        {file.alt !== undefined && <p className="share-item-alt">{file.alt}</p>}
        {(missing || file.alt === undefined) && <p className={`share-file${missing ? " share-file-missing" : ""}`}>{text.share.fileLine(file, size ?? null)}</p>}
        {crop && (
          <>
            <p className="share-item-cropped">{text.share.cropped}</p>
            <Button variant="tertiary" onClick={crop.reveal}>
              {text.share.reveal}
            </Button>
          </>
        )}
      </div>
      {missing ? (
        <Button variant="tertiary" onClick={() => restore(file)}>
          {text.share.restore}
        </Button>
      ) : (
        file.alt !== undefined && <CopyButton label={text.share.copyAlt} copied={text.toast.altCopied} copy={() => actions.copy(file.alt ?? "", text.toast.altCopyFailed)} />
      )}
    </div>
  );
}

function shareStep(s: Share, sizeOf: Props["sizeOf"], state: ReturnType<typeof panelSteps>["share"], opensIn: NamedProfile | null, open: () => void, openVariant: ButtonVariant, toAccounts: () => void, ref: Ref<HTMLButtonElement>): ReactNode {
  if (state.kind === "blocked" && state.reason === "media-missing") return <p className="share-hint share-hint-muted">{text.share.mediaNeeded(s.platform)}</p>;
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
  const page = s.platform === "facebook";
  return (
    <>
      <Checklist share={s} sizeOf={sizeOf} />
      <Button variant={openVariant} ref={ref} onClick={open}>
        {page ? text.share.openPage(s.account.name ?? s.account.handle) : text.share.open(s.account.handle, s.platform)}
      </Button>
      {opensIn && <p className="share-hint share-hint-muted">{text.share.opensIn(opensIn)}</p>}
    </>
  );
}

function todoText(s: Share, t: Todo): string {
  const account = s.account;
  switch (t.todo) {
    case "account":
      return text.share.accountCheck(account?.handle ?? "", s.platform);
    case "page":
      return text.share.checks.page(account?.name ?? account?.handle ?? "");
    case "ai-label":
      return text.share.checks.aiLabel(t.aiSwitch);
    case "page-switches":
      return text.share.checks.pageSwitches(t.aiLabel);
    case "no-crosspost":
      return text.share.checks.noCrosspost(s.platform);
    case "link-preview":
      return text.share.checks.linkPreview;
    case "uploaded":
      return text.share.checks.uploaded(t.video);
    case "language":
      return text.share.checks.language(s.content.language, t.replies);
    default:
      return assertNever(t);
  }
}

// The to-dos block nothing and are kept only while the panel stays on this share (it remounts per share).
function Checklist({ share: s, sizeOf }: { share: Share; sizeOf: Props["sizeOf"] }) {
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
            {todoText(s, t)}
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
    case "scheduled":
      return isStale(s) ? <Tag tone="warning">{text.today.stale}</Tag> : <Tag tone="success">{text.today.scheduled}</Tag>;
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
      <img key={url} className="share-preview-media" style={style} src={url} alt="" onError={() => setFailed(url)} />
    ) : (
      <video key={url} className="share-preview-media" style={style} src={`${url}#t=0.1`} muted playsInline preload="metadata" onError={() => setFailed(url)} />
    );
  return (
    <div className="share-preview" aria-hidden="true">
      {media}
    </div>
  );
}
