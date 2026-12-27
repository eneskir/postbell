import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { acceptProposal, declineProposal, PICTURE_SOURCES, RULE_FIELDS, RULE_TEXT_MAX, rulesOf, setRules, stepBack, undoRules, type RuleField, type Rules, type RuleText } from "../core/brand-rules.ts";
import type { Brand, StoreFile } from "../core/store.ts";
import { Button, Check } from "./components.tsx";
import { SettingRow, SettingsGroup } from "./settings.tsx";
import { text, type Message } from "./text.ts";

type Props = {
  readonly brand: Brand;
  readonly update: (change: (s: StoreFile) => StoreFile) => void;
  readonly say: (message: Message, action?: { readonly label: string; readonly onClick: () => void }) => void;
};

const said = (r: Rules, f: RuleField): string => (f === "sources" ? PICTURE_SOURCES.filter((s) => r.sources?.includes(s)).map((s) => text.rules.sourceNames[s]).join(", ") : (r[f] ?? ""));

// How long a proposal that took another's place, or came up while the page was open, is on screen before it takes an answer.
const SETTLE_MS = 1000;

// What a brand's posts should be like: a row for each rule, and above them a change an AI app proposed or made.
export function RulesGroup({ brand, update, say }: Props) {
  const t = text.rules;
  const rules = rulesOf(brand);
  const { set, changed, proposed } = rules;
  const [editing, setEditing] = useState<RuleText | null>(null);
  const group = useRef<HTMLDivElement>(null);
  const edits = useRef(new Map<RuleText, HTMLButtonElement>());
  // The proposal on screen. Its buttons are new ones once it changes, so a press that began on the old one answers nothing.
  const version = JSON.stringify(proposed);
  const settled = useRef({ version, at: Number.NEGATIVE_INFINITY });
  useEffect(() => {
    if (settled.current.version !== version) settled.current = { version, at: performance.now() };
  }, [version]);
  const close = () => {
    const from = editing;
    setEditing(null);
    requestAnimationFrame(() => from !== null && edits.current.get(from)?.focus());
  };
  // The button pressed goes away with its block; the keyboard stays in the group.
  const settle = (change: (s: StoreFile) => StoreFile, message: Message) => {
    const of = (s: StoreFile) => rulesOf(s.brands.find((b) => b.id === brand.id) ?? brand);
    let before = rules;
    let after = rules;
    let done = false;
    update((s) => {
      const next = change(s);
      done = next !== s;
      before = of(s);
      after = of(next);
      return next;
    });
    if (!done) return;
    say(message, { label: text.toast.undo, onClick: () => update((s) => stepBack(s, brand.id, before, after)) });
    requestAnimationFrame(() => group.current?.focus());
  };
  const answer = (change: (s: StoreFile) => StoreFile, message: Message) => {
    if (performance.now() - settled.current.at >= SETTLE_MS) settle(change, message);
  };
  return (
    <SettingsGroup label={t.group}>
      <div className="rules" ref={group} tabIndex={-1}>
        <p className="rules-lead">{t.lead}</p>
        {proposed && (
          <section className="rules-proposal" aria-label={t.proposal}>
            <div className="setting-label">
              <h3 className="rules-proposal-title">{t.proposal}</h3>
              {proposed.why && <p className="setting-description">{proposed.why}</p>}
            </div>
            <dl className="rules-changes">
              {RULE_FIELDS.filter((f) => proposed.change[f] !== undefined).map((f) => (
                <div key={f}>
                  <dt className="setting-description">{t.names[f]}</dt>
                  <dd className="rules-text">{said(proposed.change, f) || (f === "sources" ? t.askEachTime : t.removes)}</dd>
                  {said(set, f) && <dd className="rules-text rules-now">{t.now(said(set, f))}</dd>}
                </div>
              ))}
            </dl>
            <div key={version} className="account-form-actions">
              <Button variant="primary" onClick={() => answer((s) => acceptProposal(s, brand.id, proposed), t.accepted)}>
                {t.accept}
              </Button>
              <Button variant="ghost" onClick={() => answer((s) => declineProposal(s, brand.id, proposed), t.declined)}>
                {t.decline}
              </Button>
            </div>
          </section>
        )}
        {changed && (
          <SettingRow title={t.changed} description={RULE_FIELDS.filter((f) => changed[f] !== undefined).map((f) => t.names[f]).join(", ")}>
            <Button variant="tertiary" label={`${text.toast.undo}: ${t.changed}`} onClick={() => settle((s) => undoRules(s, brand.id), t.undone)}>
              {text.toast.undo}
            </Button>
          </SettingRow>
        )}
        {RULE_FIELDS.map((f) =>
          f === "sources" ? (
            <SourcesRow key={f} set={set} onChange={(sources) => update((s) => setRules(s, brand.id, { sources }))} />
          ) : editing === f ? (
            <RuleForm key={f} field={f} value={set[f] ?? ""} onSave={(value) => update((s) => setRules(s, brand.id, { [f]: value }))} onClose={close} />
          ) : (
            <div key={f} className="setting-row">
              <div className="setting-label">
                <span className="setting-title">{t.names[f]}</span>
                <span className="setting-description rules-text">{set[f] ?? t.help[f]}</span>
              </div>
              <div className="setting-control">
                <Button
                  variant="tertiary"
                  label={`${set[f] ? text.snippets.edit : text.snippets.addButton}: ${t.names[f]}`}
                  ref={(el) => {
                    if (el) edits.current.set(f, el);
                    else edits.current.delete(f);
                  }}
                  onClick={() => setEditing(f)}
                >
                  {set[f] ? text.snippets.edit : text.snippets.addButton}
                </Button>
              </div>
            </div>
          ),
        )}
      </div>
    </SettingsGroup>
  );
}

function SourcesRow({ set, onChange }: { set: Rules; onChange: (sources: NonNullable<Rules["sources"]>) => void }) {
  const t = text.rules;
  const id = useId();
  const chosen = set.sources ?? [];
  return (
    <div className="setting-row" role="group" aria-labelledby={id} aria-describedby={`${id}-note`}>
      <div className="setting-label">
        <span className="setting-title" id={id}>
          {t.names.sources}
        </span>
        <span className="setting-description" id={`${id}-note`}>
          {t.sourcesHelp}
        </span>
        <div className="rules-sources">
          {PICTURE_SOURCES.map((s) => (
            <Check key={s} checked={chosen.includes(s)} onChange={(on) => onChange(PICTURE_SOURCES.filter((x) => (x === s ? on : chosen.includes(x))))}>
              {t.sourceNames[s]}
            </Check>
          ))}
        </div>
      </div>
    </div>
  );
}

function RuleForm({ field, value, onSave, onClose }: { field: RuleText; value: string; onSave: (value: string) => void; onClose: () => void }) {
  const t = text.rules;
  const id = useId();
  const [opened] = useState(value);
  const [draft, setDraft] = useState(value);
  const save = () => {
    // Unchanged text is not written: an AI app may have changed the rule since the form opened.
    if (draft.trim() !== opened) onSave(draft.trim());
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save();
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
  };
  return (
    <form className="snippet-form" onSubmit={submit}>
      <div className="form-field">
        <label className="form-field-label" htmlFor={id}>
          {t.names[field]}
        </label>
        <textarea id={id} className="field field-block field-area rules-area" value={draft} maxLength={RULE_TEXT_MAX} autoFocus aria-describedby={`${id}-note`} onChange={(e) => setDraft(e.target.value)} onKeyDown={keys} />
        <span className="setting-description" id={`${id}-note`}>
          {t.help[field]}
        </span>
      </div>
      <div className="account-form-actions">
        <Button variant="primary" submit>
          {text.snippets.save}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          {text.snippets.cancel}
        </Button>
      </div>
    </form>
  );
}
