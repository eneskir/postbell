import { Fragment, useId, useRef, type CSSProperties } from "react";
import type { ApprovalRow } from "../core/approval.ts";
import type { Card, CardText } from "../core/approval-card.ts";
import { targetKey, type Note, type NoteTarget } from "../core/decision.ts";
import type { ContentFile } from "../core/manifest.ts";
import { Button, CopyButton, Thumb } from "./components.tsx";
import { text } from "./text.ts";

// The notes added since the last decision, each shown under its target with «Sil».
export type CardNotes = {
  readonly list: readonly Note[];
  readonly remove: (note: Note) => void;
  // The note just added: the card scrolls to it.
  readonly added: Note | null;
};

type Props = {
  readonly row: ApprovalRow;
  readonly card: Card;
  readonly urlOf: (f: ContentFile) => string | null;
  readonly copy: (text: string) => Promise<boolean>;
  readonly notes: CardNotes;
};

// The content as the designer reads it before deciding: risk note, works and credits, each platform's texts, alt texts.
export function ApprovalCard({ row, card, urlOf, copy, notes }: Props) {
  const { content, review } = row.pkg;
  const t = text.approval.card;
  const notesOn = (target: NoteTarget) => <TargetNotes notes={notes} target={target} />;
  return (
    <>
      <div className="share-head">
        <h2 className="panel-heading">{content.title}</h2>
        <p className="card-meta">{t.meta(content.rights, review)}</p>
      </div>
      {content.risk !== null && (
        <div className="card-risk">
          <p className="card-risk-label">{text.approval.risk}</p>
          <p className="card-risk-text">{content.risk}</p>
        </div>
      )}
      {notesOn({ kind: "content" })}
      {card.works.length > 0 && (
        <>
          <hr className="share-divider" />
          <section className="card-section">
            <h3 className="card-section-title">{t.works}</h3>
            {card.works.map((w) => (
              <Fragment key={w.work.id}>
                <div className="card-credit">
                  {w.file ? <Thumb file={w.file} url={urlOf(w.file)} className="card-credit-thumb" /> : <span className="card-credit-thumb" />}
                  <div className="card-credit-text">
                    <p className="card-work">{t.work(w.n, w.work)}</p>
                    <p className="card-credit-line">{t.credit(w.work, content.rights)}</p>
                  </div>
                </div>
                {notesOn(w.target)}
              </Fragment>
            ))}
          </section>
        </>
      )}
      {card.sections.map((s) => (
        <Fragment key={s.platform}>
          <hr className="share-divider" />
          <section className="card-section">
            <h3 className="card-section-title">{t.section(s.platform)}</h3>
            {s.pages.length > 0 && (
              <div className="card-field">
                <div className="card-field-head">
                  <span className="card-field-name">{t.pages(s.platform, s.pages)}</span>
                  <span className="card-count">{t.pageCount(s.platform, s.pages)}</span>
                </div>
                <div className="card-pages">
                  {s.pages.map((f) => (
                    <Thumb key={f.id} file={f} url={urlOf(f)} className="card-page" style={{ "--page-ratio": f.width / f.height } as CSSProperties} />
                  ))}
                </div>
              </div>
            )}
            {s.title && <CopyField name={t.title} field={s.title} copy={copy} notes={notes} />}
            <CopyField name={t.post(s.platform)} field={s.text} copy={copy} notes={notes} />
            {s.replies.map((r, i) => (
              <CopyField key={i} name={t.reply(i)} field={r} copy={copy} notes={notes} />
            ))}
          </section>
        </Fragment>
      ))}
      {card.alts.length > 0 && (
        <>
          <hr className="share-divider" />
          <section className="card-section">
            <h3 className="card-section-title">{t.alts}</h3>
            {card.alts.map((a) => (
              <CopyField key={targetKey(a.field.target)} name={t.alt(a.name, a.networks)} field={a.field} copy={copy} notes={notes} />
            ))}
          </section>
        </>
      )}
    </>
  );
}

// A copied text: its name, counter and «Kopyala» above the exact text that is copied; an empty text has nothing to copy.
function CopyField({ name, field, copy, notes }: { name: string; field: CardText; copy: (text: string) => Promise<boolean>; notes: CardNotes }) {
  const nameId = useId();
  return (
    <>
      <div className="card-field">
        <div className="card-field-head">
          <span className="card-field-name" id={nameId}>
            {name}
          </span>
          <span className="card-count">{text.approval.card.count(field)}</span>
          {field.text !== "" && <CopyButton label={text.approval.card.copy} copy={() => copy(field.text)} describedBy={nameId} />}
        </div>
        <p className="share-caption">{field.text}</p>
      </div>
      <TargetNotes notes={notes} target={field.target} />
    </>
  );
}

// A target's notes in the order they were added.
function TargetNotes({ notes, target }: { notes: CardNotes; target: NoteTarget }) {
  const key = targetKey(target);
  return notes.list.filter((n) => targetKey(n.target) === key).map((n, i) => <NoteBox key={i} note={n} notes={notes} />);
}

// «Sil» moves focus to the next note's «Sil», or the previous one's, or else the note field in the bar.
function NoteBox({ note, notes }: { note: Note; notes: CardNotes }) {
  const labelId = useId();
  const box = useRef<HTMLDivElement | null>(null);
  const shown = useRef(false);
  const t = text.approval.notes;
  const remove = () => {
    const all = [...document.querySelectorAll<HTMLButtonElement>(".card-note .button")];
    const at = all.findIndex((b) => box.current?.contains(b));
    const next = all[at + 1] ?? all[at - 1] ?? document.querySelector<HTMLElement>(".note-field");
    notes.remove(note);
    requestAnimationFrame(() => next?.focus());
  };
  const mount = (el: HTMLDivElement | null) => {
    box.current = el;
    if (!el || shown.current || note !== notes.added) return;
    shown.current = true;
    el.scrollIntoView({ block: "nearest" });
  };
  return (
    <div className="card-note" ref={mount}>
      <div className="card-note-head">
        <span className="card-note-label" id={labelId}>
          {t.label}
        </span>
        <Button variant="danger" describedBy={labelId} onClick={remove}>
          {t.remove}
        </Button>
      </div>
      <p className="card-note-text">{note.text}</p>
    </div>
  );
}
