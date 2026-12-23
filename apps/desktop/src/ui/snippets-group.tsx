import { useId, useRef, useState, type FormEvent } from "react";
import { NAME_MAX } from "../core/names.ts";
import { canAddSnippet, removeSnippet, restoreSnippet, saveSnippet, snippetProblems } from "../core/snippets.ts";
import { SNIPPET_TEXT_MAX, type Brand, type Snippet, type StoreFile } from "../core/store.ts";
import { Button, Check } from "./components.tsx";
import { SettingRow, SettingsGroup } from "./settings.tsx";
import { text, type Message } from "./text.ts";

type Props = {
  readonly brand: Brand;
  readonly update: (change: (s: StoreFile) => StoreFile) => void;
  readonly say: (message: Message, action?: { readonly label: string; readonly onClick: () => void }) => void;
};

// A brand's snippets, one row each; the row being edited, or a new one, becomes a form in its place.
export function SnippetsGroup({ brand, update, say }: Props) {
  const t = text.snippets;
  const all = brand.snippets ?? [];
  const [editing, setEditing] = useState<string | "new" | null>(null);
  // The form's buttons go away with it; focus returns to the row's own button, or to «Add» when the row is new or gone.
  const edits = useRef(new Map<string, HTMLButtonElement>());
  const add = useRef<HTMLButtonElement>(null);
  const close = () => {
    const from = editing;
    setEditing(null);
    requestAnimationFrame(() => ((from !== null && edits.current.get(from)) || add.current)?.focus());
  };
  const remove = (x: Snippet, at: number) => {
    update((s) => removeSnippet(s, brand.id, x.id));
    close();
    say(t.removed(x.name), { label: text.toast.undo, onClick: () => update((s) => restoreSnippet(s, brand.id, x, at)) });
  };
  return (
    <SettingsGroup label={t.group}>
      {all.map((x, i) =>
        editing === x.id ? (
          <SnippetForm key={x.id} brand={brand} self={x} update={update} onClose={close} onRemove={() => remove(x, i)} />
        ) : (
          <SettingRow key={x.id} title={x.name} description={x.text}>
            <Button
              variant="tertiary"
              label={`${t.edit}: ${x.name}`}
              ref={(el) => {
                if (el) edits.current.set(x.id, el);
                else edits.current.delete(x.id);
              }}
              onClick={() => setEditing(x.id)}
            >
              {t.edit}
            </Button>
          </SettingRow>
        ),
      )}
      {editing === "new" ? (
        <SnippetForm brand={brand} update={update} onClose={close} />
      ) : (
        canAddSnippet(brand) && (
          <SettingRow title={t.add} description={t.help}>
            <Button variant="tertiary" ref={add} onClick={() => setEditing("new")}>
              {t.addButton}
            </Button>
          </SettingRow>
        )
      )}
    </SettingsGroup>
  );
}

function SnippetForm({ brand, self, update, onClose, onRemove }: { brand: Brand; self?: Snippet; update: Props["update"]; onClose: () => void; onRemove?: () => void }) {
  const t = text.snippets;
  const id = { name: useId(), text: useId() };
  const [draft, setDraft] = useState({ name: self?.name ?? "", text: self?.text ?? "", always: self?.always ?? false });
  const [tried, setTried] = useState(false);
  const problems = snippetProblems(brand, draft, self?.id);
  const nameError = problems.includes("name-taken") ? t.nameTaken : tried && problems.includes("name-empty") ? t.nameEmpty : null;
  const textError = tried && problems.includes("text-empty") ? t.textEmpty : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problems.length) return;
    update((s) => saveSnippet(s, brand.id, draft, self?.id));
    onClose();
  };
  return (
    <form className="snippet-form" onSubmit={submit} noValidate>
      <div className="form-field">
        <label className="form-field-label" htmlFor={id.name}>
          {t.name}
        </label>
        <input id={id.name} className="field field-block" type="text" value={draft.name} maxLength={NAME_MAX} autoFocus autoComplete="off" placeholder={t.namePlaceholder} aria-invalid={nameError ? true : undefined} aria-describedby={nameError ? `${id.name}-note` : undefined} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        {nameError && (
          <span className="form-field-error" id={`${id.name}-note`} role="alert">
            {nameError}
          </span>
        )}
      </div>
      <div className="form-field">
        <label className="form-field-label" htmlFor={id.text}>
          {t.text}
        </label>
        <textarea id={id.text} className="field field-block field-area" value={draft.text} maxLength={SNIPPET_TEXT_MAX} aria-invalid={textError ? true : undefined} aria-describedby={textError ? `${id.text}-note` : undefined} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
        {textError && (
          <span className="form-field-error" id={`${id.text}-note`} role="alert">
            {textError}
          </span>
        )}
      </div>
      <Check checked={draft.always} onChange={(always) => setDraft({ ...draft, always })}>
        {t.always}
      </Check>
      <div className="account-form-actions">
        <Button variant="primary" submit>
          {t.save}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          {t.cancel}
        </Button>
        {onRemove && (
          <span className="account-form-end">
            <Button variant="danger" onClick={onRemove}>
              {t.remove}
            </Button>
          </span>
        )}
      </div>
    </form>
  );
}
