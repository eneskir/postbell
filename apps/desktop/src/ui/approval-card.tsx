import { Fragment, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { ApprovalRow } from "../core/approval.ts";
import { canSkip, noteTargets, type Card, type CardPicture, type CardSection, type CardText } from "../core/approval-card.ts";
import { cardChanges, type CardChanges, type Change, type Split, type TextChange } from "../core/card-changes.ts";
import type { Crop, Rect } from "../core/crop.ts";
import { historyOf } from "../core/decision-history.ts";
import { instantOf, targetKey, type DecisionFile, type Note, type NoteTarget } from "../core/decision.ts";
import type { WriteFailure, WriteOutcome } from "../core/decision-write.ts";
import type { ContentFile, EntryPlatform } from "../core/manifest.ts";
import type { Preview } from "../core/preview.ts";
import type { PortResult } from "../core/port.ts";
import type { ForeignAccount } from "../core/text-checks.ts";
import type { LocalDate } from "../core/time.ts";
import { localNow } from "./clock.ts";
import { Button, CopyButton, Thumb } from "./components.tsx";
import { CropDialog } from "./crop-dialog.tsx";
import { assertNever } from "./route.ts";
import { RepeatWarning, type ShownRepeat } from "./repeat-warning.tsx";
import { ForeignWarning, HiddenNote, PostText } from "./text-warnings.tsx";
import { text } from "./text.ts";

// The notes added since the last decision, each shown under its target with «Sil».
export type CardNotes = {
  readonly list: readonly Note[];
  readonly remove: (note: Note) => void;
  // The note just added: the card scrolls to it.
  readonly added: Note | null;
  // A decision write runs and takes the notes with it: «Sil» waits.
  readonly busy: boolean;
};

// The platforms skipped in the decision file, and the write that skips one or shares it again.
export type CardSkips = {
  readonly skipped: readonly EntryPlatform[];
  // Another write to the decision file runs.
  readonly busy: boolean;
  // False while a decision stands: like notes, a skip waits until it is undone.
  readonly open: boolean;
  // The decision file as last read: a failed write's error stays only while it is unchanged.
  readonly read: string;
  readonly run: (platform: EntryPlatform, skip: boolean) => Promise<WriteOutcome>;
};

// Instagram pages of another shape cropped in Postbell (the card's `cropped`): the stored image's address, and the
// writes the crop window makes.
export type CardCrops = {
  // False while the shell looks the crops up: the shape warning and the crop buttons wait.
  readonly known: boolean;
  readonly url: (c: Crop) => string;
  readonly save: (page: ContentFile, rect: Rect, bytes: Uint8Array) => Promise<PortResult<Crop>>;
  readonly remove: (crop: Crop) => Promise<PortResult<void>>;
};

type Props = {
  readonly row: ApprovalRow;
  readonly card: Card;
  readonly urlOf: (f: ContentFile) => string | null;
  // Shows the card's images large, from this one.
  readonly openLarge: (f: ContentFile) => void;
  readonly crops: CardCrops;
  readonly copy: (text: string) => Promise<boolean>;
  readonly notes: CardNotes;
  // Null for a package whose decision Postbell does not write.
  readonly skips: CardSkips | null;
  // The decision file the scan read, for «Karar geçmişi».
  readonly decisions: DecisionFile | null;
  readonly today: LocalDate;
  // The shared posts its texts repeat; none once it is decided.
  readonly repeats: readonly ShownRepeat[];
  // Other brands' accounts its texts name; none once it is decided.
  readonly foreign: readonly ForeignAccount[];
  // What changed since the card opened, while no decision stands.
  readonly opened: Change | null;
  // «Düzenle» and «Kaldır» of a post Postbell wrote.
  readonly tools: ReactNode;
};

// The content as the designer reads it before deciding: risk note, works and credits, each platform's texts, alt texts.
export function ApprovalCard({ row, card, urlOf, openLarge, crops, copy, notes, skips, decisions, today, repeats, foreign, opened, tools }: Props) {
  const { content, review } = row.pkg;
  const t = text.approval.card;
  const notesOn = (target: NoteTarget) => <TargetNotes notes={notes} target={target} />;
  const sinceOpened = opened && cardChanges(content, card, opened);
  // The change since a decision outranks the one since the card opened, which it holds.
  const changes = review.kind === "changed" ? cardChanges(content, card, review) : sinceOpened;
  const field = (name: string, f: CardText) => <CopyField name={name} field={f} copy={copy} notes={notes} change={changes?.texts.get(targetKey(f.target))} since={changes?.since} />;
  // Notes on a part the card no longer shows, as when the producer removed a picture: still written with the decision.
  const onCard = new Set(noteTargets(card, []).map((o) => targetKey(o.target)));
  const gone = notes.list.filter((n) => !onCard.has(targetKey(n.target)));
  // A picture the card shows only among a platform's pages has no row for its notes; they stand at the top by its name.
  const rows = new Set([...card.works, ...card.pages].map((r) => targetKey(r.target)));
  const loose = card.pictures.filter((p) => !rows.has(targetKey(p.target)));
  const picture = (f: ContentFile, thumb: ReactNode) => <PictureButton picture={card.pictures.find((p) => p.file === f)} open={openLarge}>{thumb}</PictureButton>;
  return (
    <>
      <div className="share-head">
        <h2 className="panel-heading">{content.title}</h2>
        <p className="card-meta">{t.meta(content.rights, review)}</p>
        {tools}
      </div>
      <div className="card-live" role="status">{sinceOpened && <ChangedBlock changes={sinceOpened} />}</div>
      {changes && changes !== sinceOpened && <ChangedBlock changes={changes} />}
      {content.risk !== null && (
        <div className="card-warning">
          <p className="card-warning-label">{text.approval.risk}</p>
          <p className="card-warning-text">{content.risk}</p>
        </div>
      )}
      <ForeignWarning accounts={foreign} />
      <RepeatWarning repeats={repeats} />
      {notesOn({ kind: "content" })}
      {gone.map((n, i) => (
        <NoteBox key={i} note={n} notes={notes} label={text.approval.history.gone} />
      ))}
      {loose.map((p) => (
        <TargetNotes key={p.n} notes={notes} target={p.target} label={text.approval.notes.place(p.place)} />
      ))}
      {card.pages.length > 0 && (
        <>
          <hr className="share-divider" />
          <section className="card-section">
            <h3 className="card-section-title">{text.approval.large.pages}</h3>
            {card.pages.map((p) => (
              <Fragment key={p.file.id}>
                <div className="card-credit">
                  {picture(p.file, <Thumb file={p.file} url={urlOf(p.file)} className="card-page card-page-drawn" style={ratioOf(p.file)} />)}
                  <div className="card-credit-text">
                    <p className="card-work">{t.page(p.n, p.title)}</p>
                    {p.credit !== null && <p className="card-credit-line">{p.credit}</p>}
                  </div>
                </div>
                {notesOn(p.target)}
              </Fragment>
            ))}
          </section>
        </>
      )}
      {card.works.length > 0 && (
        <>
          <hr className="share-divider" />
          <section className="card-section">
            <h3 className="card-section-title">{t.works}</h3>
            {card.works.map((w) => (
              <Fragment key={w.work.id}>
                <div className="card-credit">
                  {w.file ? picture(w.file, <Thumb file={w.file} url={urlOf(w.file)} className="card-credit-thumb" />) : <span className="card-credit-thumb" />}
                  <div className="card-credit-text">
                    <p className="card-work">{t.work(w.n, w.work)}</p>
                    <p className="card-credit-line">{t.credit(w.work, content.rights)}</p>
                    {w.missing.length > 0 && <p className="card-limit">{t.missing(w.missing)}</p>}
                    {changes?.works.has(w.work.id) && <p className="card-changed">{text.approval.changed.file}</p>}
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
          <PlatformSection card={card} section={s} skips={skips} notes={notes}>
            {s.pages.length > 0 && (
              <div className="card-field">
                <div className="card-field-head">
                  <span className="card-field-name">{t.pages(s.platform, s.pages)}</span>
                  <span className="card-count">
                    {t.pageCount(s.platform, s.pages)}
                  </span>
                </div>
                <div className="card-pages">
                  {s.pages.map((f, i) => {
                    // With a shape warning or a crop, the pages carry the numbers they name, the pages the warning names are
                    // outlined, and a cropped page shows its crop.
                    const crop = s.cropped.get(i + 1);
                    return (
                      <Fragment key={f.id}>
                        {picture(
                          f,
                          s.odd.length > 0 || s.cropped.size > 0 ? (
                            <span className="card-page card-page-numbered" data-odd={(crops.known && s.odd.includes(i + 1)) || undefined} style={{ "--page-ratio": crop ? crop.w / crop.h : f.width / f.height } as CSSProperties}>
                              <Thumb file={f} url={crop ? crops.url(crop) : urlOf(f)} className="card-preview-media" />
                              <span className="card-preview-number">{i + 1}</span>
                            </span>
                          ) : (
                            <Thumb file={f} url={urlOf(f)} className="card-page" style={ratioOf(f)} />
                          ),
                        )}
                      </Fragment>
                    );
                  })}
                </div>
                {crops.known && s.odd.length > 0 && <p className="card-limit">{t.odd(s.odd)}</p>}
                {s.cropped.size > 0 && <p className="card-cropped">{t.crop.cropped([...s.cropped.keys()])}</p>}
                {crops.known && <PageCrops section={s} urlOf={urlOf} crops={crops} />}
                {changes?.pages.has(s.platform) && <p className="card-changed">{text.approval.changed.pages(changes.pages.get(s.platform) ?? [])}</p>}
              </div>
            )}
            {s.pages.length === 0 && changes?.pages.has(s.platform) && <p className="card-changed">{text.approval.changed.pages(changes.pages.get(s.platform) ?? [])}</p>}
            {s.preview?.kind === "profile" && <PreviewBox preview={s.preview} urlOf={urlOf} openLarge={openLarge} />}
            {s.title && field(t.title, s.title)}
            {field(t.post(s.platform), s.text)}
            {s.preview && s.preview.kind !== "profile" && <PreviewBox preview={s.preview} urlOf={urlOf} openLarge={openLarge} />}
            {s.replies.map((r, i) => (
              <Fragment key={i}>{field(t.reply(s.platform, i), r)}</Fragment>
            ))}
          </PlatformSection>
        </Fragment>
      ))}
      {card.alts.length > 0 && (
        <>
          <hr className="share-divider" />
          <section className="card-section">
            <h3 className="card-section-title">{t.alts}</h3>
            {card.alts.map((a) => (
              <Fragment key={targetKey(a.field.target)}>{field(t.alt(a.name, a.networks, a.others), a.field)}</Fragment>
            ))}
          </section>
        </>
      )}
      {decisions && decisions.history.length > 0 && <DecisionHistory card={card} file={decisions} today={today} />}
    </>
  );
}

const ratioOf = (f: ContentFile) => ({ "--page-ratio": f.width / f.height }) as CSSProperties;

// A picture of the card opens large; a video, and a file that is not posted, does not.
function PictureButton({ picture: p, open, children }: { picture: CardPicture | undefined; open: (f: ContentFile) => void; children: ReactNode }) {
  if (!p) return children;
  return (
    <button type="button" className="card-picture" data-picture={p.file.id} aria-label={text.approval.large.open(text.approval.notes.place(p.place))} onClick={() => open(p.file)}>
      {children}
    </button>
  );
}

// The panel while one image shows large: whose image it is and the notes on it. The decision under it is the post's.
export function PicturePanel({ title, picture: p, total, notes, children }: { title: string; picture: CardPicture; total: number; notes: CardNotes; children?: ReactNode }) {
  return (
    <>
      <div className="share-head">
        <h2 className="panel-heading">{title}</h2>
        <p className="card-meta">{total === 1 ? text.approval.notes.place(p.place) : text.approval.large.of(p, text.approval.notes.place(p.place), total)}</p>
      </div>
      {children}
      <TargetNotes notes={notes} target={p.target} />
    </>
  );
}

// «2. sayfayı kırp» for each Instagram image page of another shape, cropped or not, and the crop window it opens.
function PageCrops({ section: s, urlOf, crops }: { section: CardSection; urlOf: (f: ContentFile) => string | null; crops: CardCrops }) {
  const [open, setOpen] = useState<number | null>(null);
  const lead = s.pages[0];
  const pages = s.pages.flatMap((f, i) => ((s.odd.includes(i + 1) && f.kind === "image") || s.cropped.has(i + 1) ? [{ n: i + 1, file: f, crop: s.cropped.get(i + 1) ?? null }] : []));
  const shown = pages.find((p) => p.n === open);
  const saved = shown?.crop;
  if (!lead || pages.length === 0) return null;
  return (
    <div className="card-page-actions">
      {pages.map((p) => (
        <Button key={p.n} variant="tertiary" onClick={() => setOpen(p.n)}>
          {text.approval.card.crop.button(p.n)}
        </Button>
      ))}
      {shown && (
        <CropDialog
          n={shown.n}
          url={urlOf(shown.file)}
          png={shown.file.path.toLowerCase().endsWith(".png")}
          ratio={lead.width / lead.height}
          crop={shown.crop}
          save={(rect, bytes) => crops.save(shown.file, rect, bytes)}
          remove={saved ? () => crops.remove(saved) : null}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

// The yellow block under the title: what the producer changed and what that means for sharing.
function ChangedBlock({ changes }: { changes: CardChanges }) {
  const t = text.approval.changed;
  return (
    <div className="card-warning">
      <p className="card-warning-label">{t.title(changes.since)}</p>
      <p className="card-warning-text">{t.body(changes)}</p>
    </div>
  );
}

// The changed words in yellow.
function Marked({ split: [head, changed, tail] }: { split: Split }) {
  const whole = head + changed + tail;
  const end = head.length + changed.length;
  return (
    <>
      <PostText text={whole} to={head.length} />
      {changed && (
        <mark className="card-change">
          <PostText text={whole} from={head.length} to={end} />
        </mark>
      )}
      <PostText text={whole} from={end} />
    </>
  );
}

// Each decision with its time and the package state it was given on, and the notes it wrote, named as the target
// menu names them.
function DecisionHistory({ card, file, today }: { card: Card; file: DecisionFile; today: LocalDate }) {
  const t = text.approval.history;
  const places = new Map(noteTargets(card, []).map((o) => [targetKey(o.target), text.approval.notes.place(o.place)]));
  return (
    <>
      <hr className="share-divider" />
      <section className="card-section">
        <h3 className="card-section-title">{t.title}</h3>
        <ol className="card-history">
          {historyOf(file).map((l, i) => (
            <li key={i}>
              <p className="card-history-line">{t.line(l.kind)}</p>
              <p className="card-history-meta">{t.meta(localNow(new Date(instantOf(l.at))), today, l.kind === "undo" ? null : l.version)}</p>
              {l.kind !== "undo" && l.notes.length > 0 && (
                <div className="card-history-notes">
                  {l.notes.map((n, j) => (
                    <p key={j}>{t.note(places.get(targetKey(n.target)) ?? t.gone, n.text)}</p>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

// A file in the preview shows itself with its number, so the order can be read; Facebook's last cell shows the count of
// the files it hides instead.
function PreviewFile({ file, label, url, more, open, className, style }: { file: ContentFile; label: string; url: string | null; more: number | null; open: (f: ContentFile) => void; className: string; style?: CSSProperties }) {
  return (
    <div className={className} style={style} data-opens={file.kind === "image" || undefined} onClick={file.kind === "image" ? () => open(file) : undefined}>
      <Thumb file={file} url={url} className="card-preview-media" />
      <span className="card-preview-number">{more !== null ? `+${more}` : label}</span>
    </div>
  );
}

// Hidden from screen readers and the keyboard, which have the same pictures above; the mouse opens these too.
function PreviewBox({ preview: p, urlOf, openLarge }: { preview: Preview; urlOf: (f: ContentFile) => string | null; openLarge: (f: ContentFile) => void }) {
  const t = text.approval.card;
  const body = (() => {
    switch (p.kind) {
      case "grid":
        return (
          <div
            className="card-preview-grid"
            style={{ "--preview-ratio": p.ratio, gridTemplateColumns: `repeat(${p.columns}, 1fr)`, gridTemplateRows: p.rows.map((r) => `${r}fr`).join(" ") } as CSSProperties}
          >
            {p.cells.map((c) => (
              <PreviewFile
                key={c.file.id}
                file={c.file}
                label={String(c.n)}
                url={urlOf(c.file)}
                more={c.more}
                open={openLarge}
                className="card-preview-cell"
                style={{ gridColumn: `${c.col} / span ${c.cols}`, gridRow: `${c.row} / span ${c.rowSpan}` }}
              />
            ))}
          </div>
        );
      case "row":
        return (
          <div className="card-preview-row">
            {p.files.map((f, i) => (
              <PreviewFile key={f.id} file={f} label={String(i + 1)} url={urlOf(f)} more={null} open={openLarge} className="card-preview-page" style={{ "--page-ratio": f.width / f.height } as CSSProperties} />
            ))}
          </div>
        );
      case "profile":
        return (
          <div className="card-preview-profile">
            <PreviewFile file={p.first} label="1" url={urlOf(p.first)} more={null} open={openLarge} className="card-preview-post" />
            <span className="card-preview-post card-preview-earlier" />
            <span className="card-preview-post card-preview-earlier" />
          </div>
        );
      default:
        return assertNever(p);
    }
  })();
  return (
    <div className="card-field" aria-hidden="true">
      <span className="card-field-name">{t.preview}</span>
      {body}
      <p className="card-preview-hint">{t.previewHint(p)}</p>
    </div>
  );
}

// A platform's section. Before a decision, its header offers «X'i atla» while shared, unless it is the last shared one,
// and «Geri al» while skipped; skipped, it is one line, and the notes added on its texts before the skip. A write that
// failed shows under the header while the same button, which tries again, is there.
function PlatformSection({ card, section, skips, notes, children }: { card: Card; section: CardSection; skips: CardSkips | null; notes: CardNotes; children: ReactNode }) {
  const [failed, setFailed] = useState<{ readonly skip: boolean; readonly code: WriteFailure; readonly read: string } | null>(null);
  const lineId = useId();
  const errorId = useId();
  const t = text.approval.skip;
  const p = section.platform;
  const skipped = skips?.skipped.includes(p) ?? false;
  const press = async () => {
    if (!skips) return;
    setFailed(null);
    const r = await skips.run(p, !skipped);
    if (!r.ok) setFailed({ skip: !skipped, code: r.code, read: skips.read });
  };
  const open = skips?.open === true;
  const error = open && failed?.skip === !skipped && failed.read === skips?.read ? failed : null;
  const described = [error && errorId, skipped && lineId].filter(Boolean).join(" ") || undefined;
  return (
    <section className="card-section">
      <div className="card-section-head">
        <h3 className="card-section-title">{text.approval.card.section(p)}</h3>
        {skips && open && (skipped || canSkip(card, skips.skipped, p)) && (
          <Button variant="ghost-action" busy={skips.busy} describedBy={described} onClick={() => void press()}>
            {skipped ? t.undo : t.skip(p)}
          </Button>
        )}
      </div>
      {error && (
        <div className="decision-message" id={errorId} role="alert">
          <p className="decision-error">{t.failed(p, error.skip)}</p>
          <p className="decision-info">{text.approval.decision.why(error.code)}</p>
          <p className="decision-info">{text.codeLine(error.code)}</p>
        </div>
      )}
      {skipped ? (
        <>
          <p className="card-skipped" id={lineId}>
            {t.line(p)}
          </p>
          {[section.title, section.text, ...section.replies].map((f) => f && <TargetNotes key={targetKey(f.target)} notes={notes} target={f.target} />)}
        </>
      ) : (
        children
      )}
    </section>
  );
}

// The counter line with its counts over their limit in red.
function counted(line: string, over: readonly string[]): ReactNode {
  const part = over.find((o) => line.includes(o));
  if (part === undefined) return line;
  const at = line.indexOf(part);
  return (
    <>
      {line.slice(0, at)}
      <span className="card-over">{part}</span>
      {counted(line.slice(at + part.length), over)}
    </>
  );
}

// A copied text: its name, counter and «Kopyala» above the exact text that is copied; an empty text has nothing to copy.
// A text changed since the decision shows its changed words, then the text as it was decided on.
type FieldProps = { name: string; field: CardText; copy: (text: string) => Promise<boolean>; notes: CardNotes; change: TextChange | undefined; since: CardChanges["since"] | undefined };
function CopyField({ name, field, copy, notes, change, since }: FieldProps) {
  const nameId = useId();
  return (
    <>
      <div className="card-field">
        <div className="card-field-head">
          <span className="card-field-name" id={nameId}>
            {name}
          </span>
          <span className="card-count">{counted(text.approval.card.count(field), text.approval.card.over(field))}</span>
          {field.text !== "" && <CopyButton label={text.approval.card.copy} copy={() => copy(field.text)} describedBy={nameId} />}
        </div>
        <p className="share-caption">
          {change ? (
            <Marked split={change.after} />
          ) : field.cut === null ? (
            <PostText text={field.text} />
          ) : (
            <>
              <PostText text={field.text} to={field.cut} />
              <span className="card-over">
                <PostText text={field.text} from={field.cut} />
              </span>
            </>
          )}
        </p>
        {field.warning && field.hashtags && <p className="card-limit">{text.approval.card.oneTopic(field.hashtags)}</p>}
        <HiddenNote text={field.text} />
      </div>
      {change?.before && since && (
        <div className="card-field">
          <p className="card-field-name card-before-name">{text.approval.changed.before(since)}</p>
          <p className="share-caption card-before">
            <Marked split={change.before} />
          </p>
        </div>
      )}
      <TargetNotes notes={notes} target={field.target} />
    </>
  );
}

// A target's notes in the order they were added; `label` names the target where the note does not stand under it.
function TargetNotes({ notes, target, label }: { notes: CardNotes; target: NoteTarget; label?: string }) {
  const key = targetKey(target);
  return notes.list.filter((n) => targetKey(n.target) === key).map((n, i) => <NoteBox key={i} note={n} notes={notes} label={label} />);
}

// «Sil» moves focus to the next note's «Sil», or the previous one's, or else the note field in the bar. `label` names
// the part of a note that does not stand under it.
function NoteBox({ note, notes, label }: { note: Note; notes: CardNotes; label?: string }) {
  const labelId = useId();
  const box = useRef<HTMLDivElement | null>(null);
  const shown = useRef(false);
  const t = text.approval.notes;
  const remove = () => {
    // The card behind a large image holds the same notes, out of sight.
    const all = [...document.querySelectorAll<HTMLButtonElement>(".card-note .button")].filter((b) => !b.closest("[hidden]"));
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
          {label ?? t.label}
        </span>
        <Button variant="danger" describedBy={labelId} busy={notes.busy} onClick={remove}>
          {t.remove}
        </Button>
      </div>
      <p className="card-note-text">{note.text}</p>
    </div>
  );
}
