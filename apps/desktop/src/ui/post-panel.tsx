import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { fitOf, inLanguage, languagesOf, moveFile, networksIn, POST_FILE_TYPES, POST_TEXT_MAX, draftProblems, textOf, type DraftProblem, type PostDraft } from "../core/draft.ts";
import type { ContentFile, Platform } from "../core/manifest.ts";
import { canBePages } from "../core/page-make.ts";
import { CARD_LIMITS, PLATFORM_RULES, textLength } from "../core/platform-rules.ts";
import { accountOn, type Account, type BrandId, type Network } from "../core/shares.ts";
import type { Snippet } from "../core/store.ts";
import { addDays, monthAfter, monthWeeks, type LocalDate } from "../core/time.ts";
import { Button, Check, MessageText, Thumb } from "./components.tsx";
import { FormField, Select, TextInput } from "./form.tsx";
import type { PostForm, PostForms } from "./post-forms.ts";
import { postKey, type PostDesk } from "./posts.ts";
import { HiddenNote } from "./text-warnings.tsx";
import { text } from "./text.ts";

type Props = {
  readonly desk: PostDesk;
  readonly brand: BrandId;
  // The post's folder; null for a new post.
  readonly dir: string | null;
};

const useForm = (forms: PostForms, key: string): PostForm | null => useSyncExternalStore(forms.subscribe, () => forms.get(key));

type FieldsProps = Props & {
  readonly accounts: readonly Account[];
  readonly snippets: readonly Snippet[];
  readonly today: LocalDate;
  // The days that already have a post of the brand.
  readonly busy: ReadonlySet<LocalDate>;
  // A saved file's address.
  readonly urlOf: (f: ContentFile) => string | null;
  readonly addAccount: () => void;
  // Shows the post's pages, where they can be corrected; null while they cannot.
  readonly openPages: (() => void) | null;
};

// The designer's own post: files, text, accounts and day. `PostBar` saves it.
export function PostFields({ desk, brand, dir, accounts, snippets, today, busy, urlOf, addAccount, openPages }: FieldsProps) {
  const key = postKey(brand, dir);
  const form = useForm(desk.forms, key);
  // Ctrl+V adds a copied picture; in the text field a copy that also holds text pastes its text.
  const add = useRef((files: readonly File[]) => desk.addFiles(key, files));
  useEffect(() => {
    add.current = (files) => desk.addFiles(key, files);
  });
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      const field = e.target instanceof HTMLElement && e.target.matches("input, textarea");
      if (files.length === 0 || (field && e.clipboardData?.types.includes("text/plain"))) return;
      if (document.querySelector("dialog[open]") !== null) return;
      e.preventDefault();
      add.current(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);
  // A save with something missing goes to the first field that says so.
  const fields = useRef<HTMLFieldSetElement>(null);
  const tried = form?.tried ?? 0;
  useEffect(() => {
    const field = tried > 0 ? fields.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid] input:not(:disabled)') : null;
    field?.focus({ preventScroll: true });
    field?.closest(".form-field")?.scrollIntoView({ block: "nearest" });
  }, [tried]);
  if (!form) return null;
  const { draft: d, edit } = form;
  const t = text.post;
  if (!edit && !accounts.some((a) => a.brand === brand))
    return (
      <>
        <h2 className="panel-heading">{t.noAccountsTitle}</h2>
        <p className="post-none">{t.noAccountsBody}</p>
        <div>
          <Button variant="primary" onClick={addAccount}>
            {text.accounts.add}
          </Button>
        </div>
      </>
    );
  const change = (to: (d: PostDraft) => PostDraft) => desk.change(key, to);
  const set = (part: Partial<PostDraft>) => change((x) => ({ ...x, ...part }));
  const problems = form.tried > 0 ? draftProblems(d) : [];
  const problem = (field: DraftProblem["field"]) => {
    const p = problems.find((x) => x.field === field);
    return p ? t.problem(p) : null;
  };
  const languages = languagesOf(accounts, brand);
  const sameFiles = edit === null || edit.before.filesShared;
  // A platform of the post stays in the list when its account was removed; other accounts can join only a post whose
  // platforms share one set of files.
  const networks = [...new Set([...(sameFiles ? networksIn(accounts, brand, d.language) : []), ...(edit?.before.draft.networks ?? [])])];
  return (
    <>
      <h2 className="panel-heading">{edit ? edit.content.title : t.title}</h2>
      <fieldset ref={fields} className="post-form" disabled={form.step.kind === "saving"}>
        <Files form={form} fixed={!sameFiles} openPages={openPages} toPages={() => void desk.toPages(brand)} change={change} add={(files) => desk.addFiles(key, files)} urlOf={(f) => form.added.get(f.id)?.url ?? urlOf(f)} />
        <TextField draft={d} networks={networks} snippets={snippets} error={problem("text")} change={change} />
        <DayField value={d.date} today={today} busy={busy} change={(date) => set({ date })} />
        <Accounts draft={d} networks={networks} accounts={accounts} brand={brand} error={problem("networks")} set={set} />
        {d.networks.includes("youtube") && "format" in fitOf("youtube", d.files) && (
          <FormField id="post-title" label={t.youtubeTitle} error={problem("title")}>
            <TextInput id="post-title" value={d.title} max={CARD_LIMITS.youtubeTitle.max} invalid={problem("title") !== null} onChange={(title) => set({ title })} />
          </FormField>
        )}
        {!edit && languages.length > 1 && (
          <FormField id="post-language" label={text.accounts.fieldLanguage}>
            <Select id="post-language" value={d.language} options={languages.map((l) => [l, text.accounts.language(l)] as const)} onChange={(l) => change((x) => inLanguage(x, accounts, brand, l))} />
          </FormField>
        )}
        {d.files.length > 0 && (
          <Check checked={d.ai} onChange={(ai) => set({ ai })}>
            {t.ai}
          </Check>
        )}
      </fieldset>
    </>
  );
}

type FilesProps = { form: PostForm; fixed: boolean; openPages: (() => void) | null; toPages: () => void; change: (to: (d: PostDraft) => PostDraft) => void; add: (files: readonly File[]) => void; urlOf: (f: ContentFile) => string | null };

function Files({ form, fixed, openPages, toPages, change, add, urlOf }: FilesProps) {
  const t = text.post;
  const picker = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const label = useId();
  const files = form.draft.files;
  // Once a post is saved, its photos are out of the window's reach.
  const pages = form.edit === null && canBePages(files);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const focusAt = (i: number) => requestAnimationFrame(() => (list.current?.querySelectorAll<HTMLElement>(".post-file-main")[i] ?? picker.current?.parentElement?.querySelector<HTMLElement>("button"))?.focus());
  const move = (from: number, to: number) => {
    if (to < 0 || to >= files.length) return;
    change((d) => moveFile(d, from, to));
    focusAt(to);
  };
  // The file under the pointer gives its place to the dragged one at once, so the order on screen is always the order kept.
  const drag = (id: string) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || fixed) return;
    stop.current?.();
    const onMove = (ev: PointerEvent) => {
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-post-file]")?.dataset.postFile;
      if (over === undefined || over === id) return;
      change((d) => moveFile(d, d.files.findIndex((f) => f.id === id), d.files.findIndex((f) => f.id === over)));
    };
    const end = () => stop.current?.();
    stop.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      stop.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const nameOf = (f: ContentFile) => form.added.get(f.id)?.file.name ?? f.path.slice(f.path.lastIndexOf("/") + 1);
  return (
    <div className="form-field">
      <span className="form-field-label" id={label}>
        {t.files}
      </span>
      {files.length > 0 && (
        <ul ref={list} className="post-files" aria-labelledby={label}>
          {files.map((f, i) => (
            <li key={f.id} className="post-file" data-post-file={f.id}>
              <button
                type="button"
                className="post-file-main"
                title={nameOf(f)}
                aria-label={t.file(i + 1, files.length, nameOf(f))}
                onPointerDown={drag(f.id)}
                onKeyDown={(e) => {
                  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
                  if (step === undefined || fixed) return;
                  e.preventDefault();
                  move(i, i + step);
                }}
              >
                <Thumb file={f} url={urlOf(f)} className="post-file-thumb" />
                {files.length > 1 && (
                  <span className="post-file-n" aria-hidden="true">
                    {i + 1}
                  </span>
                )}
              </button>
              {!fixed && (
                <button
                  type="button"
                  className="post-file-remove"
                  aria-label={t.removeFile(nameOf(f))}
                  onClick={() => {
                    change((d) => ({ ...d, files: d.files.filter((x) => x.id !== f.id) }));
                    focusAt(Math.min(i, files.length - 2));
                  }}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {fixed ? (
        <span className="form-field-hint">{t.filesFixed}</span>
      ) : form.edit?.drawn ? (
        <div className="post-pages">
          <span className="form-field-hint">{t.pagesFixed}</span>
          {openPages && (
            <Button variant="tertiary" onClick={openPages}>
              {t.openPages}
            </Button>
          )}
        </div>
      ) : (
        <div className={files.length > 0 ? "post-add" : "post-drop"}>
          <input
            ref={picker}
            type="file"
            hidden
            multiple
            accept={POST_FILE_TYPES}
            onChange={(e) => {
              add([...(e.currentTarget.files ?? [])]);
              // The same file can be picked again after it was removed.
              e.currentTarget.value = "";
            }}
          />
          {files.length === 0 && <span className="post-drop-text">{t.drop}</span>}
          <Button variant="tertiary" onClick={() => picker.current?.click()}>
            {files.length > 0 ? t.addMore : t.pick}
          </Button>
          {pages && (
            <Button variant="tertiary" describedBy={`${label}-pages`} onClick={toPages}>
              {t.toPages}
            </Button>
          )}
        </div>
      )}
      {pages && (
        <span className="form-field-hint" id={`${label}-pages`}>
          {t.toPagesHint}
        </span>
      )}
      <div role="status" className="post-files-status">
        {form.reading > 0 && <span className="form-field-hint">{t.reading}</span>}
        {form.refused.length > 0 && <span className="form-field-error">{t.refused(form.refused)}</span>}
        {form.full && <span className="form-field-error">{t.full}</span>}
        {form.unmade && <span className="form-field-error">{t.unmade(form.unmade)}</span>}
      </div>
    </div>
  );
}

const ALL = "all";

type TextProps = { draft: PostDraft; networks: readonly Network[]; snippets: readonly Snippet[]; error: string | null; change: (to: (d: PostDraft) => PostDraft) => void };

// One text for every account; the choice above the field opens an account's own.
function TextField({ draft: d, networks, snippets, error, change }: TextProps) {
  const t = text.post;
  const [whose, setWhose] = useState<Network | typeof ALL>(ALL);
  const field = useRef<HTMLTextAreaElement>(null);
  const open = networks.filter((n) => d.networks.includes(n));
  const own = whose !== ALL && open.includes(whose) ? whose : null;
  const value = own ? textOf(d, own) : d.text;
  const write = (v: string) => change((x) => (own ? { ...x, own: { ...x.own, [own]: v } } : { ...x, text: v }));
  const insert = (snippet: string) => {
    const el = field.current;
    if (!el) return;
    const [from, to] = [el.selectionStart, el.selectionEnd];
    const before = value.slice(0, from);
    // A snippet at the end stands apart from what is written before it.
    const gap = to === value.length && before.trim() !== "" ? "\n".repeat(Math.max(0, 2 - (/\n*$/.exec(before)?.[0].length ?? 0))) : "";
    write(before + gap + snippet + value.slice(to));
    const at = from + gap.length + snippet.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at, at);
    });
  };
  const extra = snippets.filter((s) => !value.includes(s.text));
  return (
    <div className="form-field">
      <div className="post-text-head">
        <label className="form-field-label" htmlFor="post-text">
          {t.text}
        </label>
        {open.length > 1 && (
          <span className="post-text-whose">
            <label className="visually-hidden" htmlFor="post-text-whose">
              {t.whose}
            </label>
            <Select id="post-text-whose" value={own ?? ALL} options={[[ALL, t.everyone], ...open.map((n) => [n, t.only(n, d.own[n] !== undefined)] as const)]} onChange={setWhose} />
          </span>
        )}
      </div>
      <textarea
        id="post-text"
        ref={field}
        className="field field-block post-text"
        value={value}
        spellCheck={false}
        // Counted in characters by the save; this only keeps a pasted book out.
        maxLength={POST_TEXT_MAX * 2}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "post-text-note" : undefined}
        onChange={(e) => write(e.target.value)}
      />
      {error && (
        <span className="form-field-error" id="post-text-note" role="alert">
          {error}
        </span>
      )}
      <HiddenNote text={value} />
      {(extra.length > 0 || (own && d.own[own] !== undefined)) && (
        <div className="share-snippets" role="group" aria-label={text.snippets.group}>
          {extra.map((s) => (
            <Button key={s.id} variant="tertiary" onClick={() => insert(s.text)}>
              {t.insert(s.name)}
            </Button>
          ))}
          {own && d.own[own] !== undefined && (
            <Button
              variant="ghost"
              onClick={() => {
                change((x) => ({ ...x, own: Object.fromEntries(Object.entries(x.own).filter(([n]) => n !== own)) }));
                field.current?.focus();
              }}
            >
              {t.sameText}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

const textMax = (p: Platform): number | null => PLATFORM_RULES[p].limits.find((l) => l.measure === "text")?.max ?? null;

type AccountsProps = { draft: PostDraft; networks: readonly Network[]; accounts: readonly Account[]; brand: BrandId; error: string | null; set: (part: Partial<PostDraft>) => void };

function Accounts({ draft: d, networks, accounts, brand, error, set }: AccountsProps) {
  const t = text.post;
  const id = useId();
  const row = (n: Network) => {
    const fit = fitOf(n, d.files);
    const chosen = d.networks.includes(n);
    const note = `${id}-${n}`;
    const fits = "format" in fit;
    const max = fits ? textMax(fit.format) : null;
    const length = fits ? textLength(textOf(d, n), PLATFORM_RULES[fit.format].counting) : 0;
    return (
      <div key={n} className="post-account">
        <Check checked={chosen && fits} disabled={!fits} describedBy={note} onChange={(on) => set({ networks: on ? [...d.networks, n] : d.networks.filter((x) => x !== n) })}>
          {t.account(n, accountOn(accounts, brand, n, d.language)?.handle ?? null)}
        </Check>
        <span id={note} className={`post-account-note${fits && max !== null && length > max && chosen ? " card-over" : ""}`}>
          {fits ? (chosen ? t.count(length, max) : "") : t.needs(fit.needs)}
        </span>
      </div>
    );
  };
  return (
    <div className="form-field post-accounts" role="group" data-invalid={error ? true : undefined} aria-labelledby={`${id}-label`} aria-describedby={error ? `${id}-note` : undefined}>
      <span className="form-field-label" id={`${id}-label`}>
        {t.accounts}
      </span>
      {networks.map(row)}
      {error && (
        <span className="form-field-error" id={`${id}-note`} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

// A day before today cannot be picked, except the one the post already stands on.
function DayField({ value, today, busy, change }: { value: LocalDate; today: LocalDate; busy: ReadonlySet<LocalDate>; change: (d: LocalDate) => void }) {
  const t = text.post;
  const [at, setAt] = useState<LocalDate | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const label = useId();
  const region = useId();
  const close = () => {
    setAt(null);
    button.current?.focus();
  };
  const goTo = (day: LocalDate) => {
    const to = day < today ? today : day;
    setAt(to);
    requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-day="${to}"]`)?.focus());
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      // The panel stays open.
      e.preventDefault();
      return close();
    }
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step === undefined || at === null || !(e.target instanceof HTMLElement && e.target.dataset.day)) return;
    e.preventDefault();
    goTo(addDays(at, step));
  };
  return (
    <div className="form-field">
      <span className="form-field-label" id={label}>
        {t.day}
      </span>
      <button ref={button} type="button" className="field field-block post-day" aria-labelledby={`${label} ${label}-value`} aria-expanded={at !== null} aria-controls={region} onClick={() => (at === null ? goTo(value) : setAt(null))}>
        <span id={`${label}-value`}>{t.dayName(value, today)}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {at !== null && (
        <div id={region} ref={grid} className="post-month" role="group" aria-labelledby={label} onKeyDown={onKeyDown}>
          <div className="post-month-head">
            <span className="post-month-name">{t.month(at)}</span>
            <Button variant="ghost" label={t.previousMonth} disabled={at.slice(0, 7) <= today.slice(0, 7)} onClick={() => setAt(monthAfter(at, -1) < today ? today : monthAfter(at, -1))}>
              ‹
            </Button>
            <Button variant="ghost" label={t.nextMonth} onClick={() => setAt(monthAfter(at, 1))}>
              ›
            </Button>
          </div>
          <div className="post-month-days">
            {text.approval.move.weekdays.map((w) => (
              <span key={w} className="move-grid-weekday" aria-hidden="true">
                {w}
              </span>
            ))}
            {monthWeeks(at)
              .flat()
              .map((day) => (
                <button
                  key={day}
                  type="button"
                  className={`post-month-day${day.slice(0, 7) === at.slice(0, 7) ? "" : " post-month-day-out"}${day === value ? " post-month-day-on" : ""}`}
                  data-day={day}
                  data-busy={busy.has(day) || undefined}
                  tabIndex={day === at ? 0 : -1}
                  disabled={day < today && day !== value}
                  aria-pressed={day === value}
                  aria-label={t.dayLabel(day, today, busy.has(day))}
                  onClick={() => {
                    change(day);
                    close();
                  }}
                >
                  {Number(day.slice(8))}
                </button>
              ))}
          </div>
        </div>
      )}
      <span className="form-field-hint">{t.dayHint}</span>
    </div>
  );
}

// The panel's bottom bar: what the post still lacks, how far the save is, and the buttons.
export function PostBar({ desk, brand, dir }: Props) {
  const key = postKey(brand, dir);
  const form = useForm(desk.forms, key);
  const id = useId();
  const t = text.post;
  const save = (approve: boolean) => void desk.save(brand, dir, approve);
  // Ctrl+Enter is the main button.
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Enter" || !e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.defaultPrevented || e.repeat) return;
      if (document.querySelector("dialog[open]") !== null) return;
      e.preventDefault();
      latest.current(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!form) return null;
  const { step, edit } = form;
  const saving = step.kind === "saving";
  const waiting = saving || form.reading > 0;
  const moved = step.kind === "failed" && step.code === "post-changed" && dir !== null;
  return (
    <div className="decision-bar">
      {step.kind === "saving" && (
        <div className="decision-message">
          <p className="decision-info" id={`${id}-saving`} role="status">
            {t.saving}
          </p>
          <div className="decision-progress" role="progressbar" aria-labelledby={`${id}-saving`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(step.part * 100)}>
            <div className="decision-progress-fill" style={{ "--progress": step.part } as CSSProperties} />
          </div>
        </div>
      )}
      {step.kind === "failed" && (
        <p className="decision-error" role="alert">
          <MessageText m={t.failed(step.code)} />
        </p>
      )}
      <div className="decision-actions">
        {moved ? (
          <Button variant="primary" onClick={() => void desk.reopen(brand, dir)}>
            {t.reopen}
          </Button>
        ) : (
          <Button variant="primary" busy={waiting} onClick={() => save(true)}>
            {edit?.approved ? t.save : t.toCalendar}
          </Button>
        )}
        {!edit?.approved && !moved && (
          <Button variant="secondary" busy={waiting} onClick={() => save(false)}>
            {t.toApproval}
          </Button>
        )}
        <Button variant="ghost" busy={saving} onClick={() => desk.cancel(key)}>
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}

export type PostToolsOf = { readonly edit: () => void; readonly remove: () => void } | null;

// Under the title of a post Postbell wrote.
export function PostTools({ tools }: { tools: PostToolsOf }) {
  if (!tools) return null;
  return (
    <div className="post-tools">
      <Button variant="tertiary" onClick={tools.edit}>
        {text.post.edit}
      </Button>
      <Button variant="ghost-action" onClick={tools.remove}>
        {text.post.remove}
      </Button>
    </div>
  );
}
