import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { kindShowsPhoto, takes, type PageDraft } from "../core/page-edit.ts";
import { ZOOM_MAX, zoomed, zoomOf } from "../core/page-place.ts";
import { PAGE_KINDS } from "../core/pages.ts";
import { Button, CopyButton } from "./components.tsx";
import { FormField, Select, TextInput } from "./form.tsx";
import type { LostWords, OpenPage } from "./page-corrections.ts";
import { PHOTO_ACCEPT } from "./page-photo.ts";
import { text } from "./text.ts";

type Props = {
  readonly page: OpenPage;
  // A decision is being written.
  readonly disabled: boolean;
  readonly change: (to: Partial<PageDraft>) => void;
  // Puts the page back as it was, and the second time as it was corrected.
  readonly undo: () => void;
  // Answers whether the file can be used.
  readonly pick: (file: File) => Promise<boolean>;
};

// As the pages file allows them.
const MAX = { text: 600, number: 20, credit: 200 };

// A text of a page is one paragraph.
const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ");
const noNewLine = (e: KeyboardEvent) => {
  if (e.key === "Enter") e.preventDefault();
};

// What a page shows, each part in its own field; the page is drawn again as they change.
export function PageFields({ page: p, disabled, change, undo, pick }: Props) {
  const t = text.approval.page;
  const input = useRef<HTMLInputElement>(null);
  const [refused, setRefused] = useState(false);
  // A page opened without its text is there to be written on, and nothing is wrong with it yet.
  const words = useRef<HTMLTextAreaElement>(null);
  const [blank, setBlank] = useState(p.missing === "text");
  const opened = useRef(blank);
  useEffect(() => {
    if (opened.current) words.current?.focus({ preventScroll: true });
  }, []);
  const { draft: d } = p;
  const photo = kindShowsPhoto(d.kind);
  const spot = (p.missing !== "photo" && p.page?.spot) || null;
  const soft = p.page?.checks.flatMap((c) => (c.code === "soft" ? [c] : []))[0];
  const toWrite = blank && p.missing === "text" && photo;
  const missing = (field: OpenPage["missing"]) => (p.missing === field && !toWrite ? t.missing[p.missing!] : null);
  const photoError = refused ? t.photoInvalid : (missing("photo") ?? (p.trouble === "photo" ? t.trouble.photo : null));
  const back = (p.corrected || p.undone) && !toWrite && (
    <div className="page-revert">
      <Button variant="ghost-action" onClick={undo}>
        {p.corrected ? t.revert : t.restore}
      </Button>
    </div>
  );
  // The fields would change a page that cannot be drawn; one corrected before can still be put back.
  if (p.trouble === "font" || p.trouble === "logo")
    return (
      <fieldset className="page-fields" disabled={disabled}>
        <p className="page-trouble">{t.trouble[p.trouble]}</p>
        {back}
      </fieldset>
    );
  return (
    <fieldset className="page-fields" disabled={disabled}>
      {d.kind === "number" && (
        <FormField id="page-number" label={t.number} error={missing("number")}>
          <TextInput id="page-number" value={d.number} max={MAX.number} invalid={p.missing === "number"} onChange={(number) => change({ number })} />
        </FormField>
      )}
      <FormField id="page-text" label={t.text} error={missing("text")}>
        <textarea
          id="page-text"
          ref={words}
          className="field field-block page-text"
          value={d.text}
          maxLength={MAX.text}
          spellCheck={false}
          aria-invalid={missing("text") !== null || undefined}
          aria-describedby={p.missing === "text" ? "page-text-note" : undefined}
          onKeyDown={noNewLine}
          onChange={(e) => {
            setBlank(false);
            change({ text: oneLine(e.target.value) });
          }}
        />
        {toWrite && (
          <span className="form-field-hint" id="page-text-note">
            {t.write(text.look.kinds["whole-photo"])}
          </span>
        )}
      </FormField>
      {photo && (
        <FormField id="page-credit" label={t.credit}>
          <textarea id="page-credit" className="field field-block page-text" value={d.credit} maxLength={MAX.credit} spellCheck={false} onKeyDown={noNewLine} onChange={(e) => change({ credit: oneLine(e.target.value) })} />
        </FormField>
      )}
      <FormField id="page-kind" label={t.kind}>
        <Select id="page-kind" value={d.kind} options={PAGE_KINDS.map((k) => [k, text.look.kinds[k]] as const)} onChange={(kind) => change({ kind })} />
      </FormField>
      {photo && (
        <div className="form-field">
          <span className="form-field-label" id="page-photo">
            {t.photo}
          </span>
          {soft && (
            <p className="page-soft">
              {text.approval.large.check(soft)}
              {spot && ` ${t.larger(neededWidth(spot.photo.width * soft.value))}`}
            </p>
          )}
          {d.photo && takes(d.kind, "move") && (
            <>
              <label className="form-field-hint" htmlFor="page-zoom">
                {t.zoom}
              </label>
              <input
                id="page-zoom"
                type="range"
                className="page-zoom"
                min={1}
                max={ZOOM_MAX}
                step={0.01}
                value={spot ? zoomOf(spot, d.move ?? undefined) : (d.move?.zoom ?? 1)}
                disabled={!spot}
                onChange={(e) => spot && change({ move: zoomed(spot, d.move ?? undefined, Number(e.target.value)) })}
              />
              <span className="form-field-hint">{t.dragHint}</span>
            </>
          )}
          {photoError && (
            <span className="form-field-error" role="alert">
              {photoError}
            </span>
          )}
          <div className="page-photo-actions">
            <Button variant="tertiary" onClick={() => input.current?.click()}>
              {d.photo ? t.pickOther : t.pick}
            </Button>
          </div>
          <input
            ref={input}
            type="file"
            accept={PHOTO_ACCEPT}
            hidden
            onChange={(e) => {
              const picked = e.target.files?.[0];
              // The same file can be picked again after a mistake.
              e.target.value = "";
              if (picked) void pick(picked).then((ok) => setRefused(!ok));
            }}
          />
        </div>
      )}
      {back}
    </fieldset>
  );
}

// The words a page had when the post was changed elsewhere, to copy into the page as it is now.
export function LostText({ lost: { n, words }, copy }: { lost: LostWords; copy: (value: string) => Promise<boolean> }) {
  const id = useId();
  const all = words.join("\n");
  return (
    <div className="card-field">
      <p className="page-soft" id={id}>
        {text.approval.page.lostText(n)}
      </p>
      <p className="share-caption">{all}</p>
      <div className="page-photo-actions">
        <CopyButton label={text.approval.card.copy} copy={() => copy(all)} describedBy={id} />
      </div>
    </div>
  );
}

// Said in round numbers, never less than the page needs.
const neededWidth = (px: number) => Math.ceil(px / 50) * 50;
