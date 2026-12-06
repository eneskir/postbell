import { Fragment, useId, type CSSProperties } from "react";
import type { ApprovalRow } from "../core/approval.ts";
import type { Card, CardText } from "../core/approval-card.ts";
import type { ContentFile } from "../core/manifest.ts";
import { CopyButton, Thumb } from "./components.tsx";
import { text } from "./text.ts";

type Props = {
  readonly row: ApprovalRow;
  readonly card: Card;
  readonly urlOf: (f: ContentFile) => string | null;
  readonly copy: (text: string) => Promise<boolean>;
};

// The content as the designer reads it before deciding: risk note, works and credits, each platform's texts, alt texts.
export function ApprovalCard({ row, card, urlOf, copy }: Props) {
  const { content, review } = row.pkg;
  const t = text.approval.card;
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
      {card.works.length > 0 && (
        <>
          <hr className="share-divider" />
          <section className="card-section">
            <h3 className="card-section-title">{t.works}</h3>
            {card.works.map((w) => (
              <div key={w.work.id} className="card-credit">
                {w.file ? <Thumb file={w.file} url={urlOf(w.file)} className="card-credit-thumb" /> : <span className="card-credit-thumb" />}
                <div className="card-credit-text">
                  <p className="card-work">{t.work(w.n, w.work)}</p>
                  <p className="card-credit-line">{t.credit(w.work, content.rights)}</p>
                </div>
              </div>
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
            {s.title && <CopyField name={t.title} field={s.title} copy={copy} />}
            <CopyField name={t.post(s.platform)} field={s.text} copy={copy} />
            {s.replies.map((r, i) => (
              <CopyField key={i} name={t.reply(i)} field={r} copy={copy} />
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
              <CopyField key={JSON.stringify(a.field.target)} name={t.alt(a.name, a.networks)} field={a.field} copy={copy} />
            ))}
          </section>
        </>
      )}
    </>
  );
}

// A copied text: its name, counter and «Kopyala» above the exact text that is copied; an empty text has nothing to copy.
function CopyField({ name, field, copy }: { name: string; field: CardText; copy: (text: string) => Promise<boolean> }) {
  const nameId = useId();
  return (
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
  );
}
