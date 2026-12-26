import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import type { ContentFile } from "../core/manifest.ts";
import { emptyDrawings, navIcons, type EmptyDrawingName, type IconName } from "./assets.gen.ts";
import { text, type Message } from "./text.ts";

export type Action = { readonly label: string; readonly onClick: () => void };

// "deep" lets child elements drag the window too; buttons do not.
export const DRAG = { "data-tauri-drag-region": "deep" } as const;

// Focus goes back to where it was before a toast, panel or dialog took it, or to the page once that element is gone.
export const focusBack = (to: HTMLElement | null | undefined) => (to?.isConnected ? to : document.querySelector<HTMLElement>("main.page"))?.focus();

export function MessageText({ m }: { m: Message }) {
  if (typeof m === "string") return m;
  return (
    <>
      {m.text}
      <span className="code-line">{text.codeLine(m.code)}</span>
    </>
  );
}

export function Icon({ name }: { name: IconName }) {
  return <span className="icon" aria-hidden="true" style={{ maskImage: `url("${navIcons[name]}")` }} />;
}

// "ghost" backs off (Vazgeç, Sonra); "ghost-action" does something without being the main action (Beklet, Kararı geri al).
export type ButtonVariant = "primary" | "secondary" | "tertiary" | "ghost" | "ghost-action" | "danger";

// `label`: the accessible name when the visible content is only a sign («‹»).
// `controls`: the id of the region this button shows and hides; `expanded` says whether it is shown.
// `describedBy`: the id of what the button acts on, when its name alone repeats («Kopyala»).
// `busy`: inactive while its action runs, yet focusable, so focus stays where it was.
type ButtonProps = {
  variant: ButtonVariant;
  disabled?: boolean;
  busy?: boolean;
  label?: string;
  ref?: Ref<HTMLButtonElement>;
  expanded?: boolean;
  controls?: string;
  describedBy?: string;
  children: ReactNode;
} & (
  | { submit: true; onClick?: never }
  | { submit?: false; onClick: () => void }
);

export function Button({ variant, onClick, submit = false, disabled = false, busy = false, label, ref, expanded, controls, describedBy, children }: ButtonProps) {
  return (
    <button
      ref={ref}
      type={submit ? "submit" : "button"}
      aria-label={label}
      aria-expanded={expanded}
      aria-controls={controls}
      aria-describedby={describedBy}
      aria-disabled={busy || undefined}
      className={`button button-${variant}`}
      onClick={busy ? undefined : onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

const COPIED_MS = 1500;

// `copy` resolves true once the text is on the clipboard; then the tick shows and the status line says so.
// `icon`: shows the copy icon, for a label that does not say it copies («Signature»); the tick then takes the icon's place.
export function CopyButton({ label, copy, describedBy, variant = "tertiary", icon = false, copied: done = text.toast.copied }: { label: string; copy: () => Promise<boolean>; describedBy?: string; variant?: ButtonVariant; icon?: boolean; copied?: string }) {
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(0), COPIED_MS);
    return () => clearTimeout(id);
  }, [copied]);
  return (
    <>
      <Button variant={variant} describedBy={describedBy} onClick={() => void copy().then((ok) => ok && setCopied(Date.now()))}>
        {icon ? (
          <span className="copy-named">
            <Icon name={copied ? "tick" : "copy"} />
            <span className="copy-name">{label}</span>
          </span>
        ) : (
          <span className="copy-label">
            {label}
            <span className={copied ? "copy-tick copy-tick-on" : "copy-tick"}>
              <Icon name="tick" />
            </span>
          </span>
        )}
      </Button>
      <span className="visually-hidden" role="status">
        {copied ? done : ""}
      </span>
    </>
  );
}

export function Check({ checked, disabled = false, describedBy, onChange, children }: { checked: boolean; disabled?: boolean; describedBy?: string; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} disabled={disabled} aria-describedby={describedBy} onChange={(e) => onChange(e.currentTarget.checked)} />
      <span>{children}</span>
    </label>
  );
}

export type ToastView = { readonly id: number; readonly text: Message; readonly action?: Action };

export const TOAST_MS = 5000;

// Pauses while hovered or focused (WCAG 2.2.1). The shell's `aria-live` region stays mounted so the first toast is announced.
export function Toast({ toast, onDismiss }: { toast: ToastView; onDismiss: (id: number) => void }) {
  const { action } = toast;
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const back = useRef<HTMLElement | null>(null);
  const paused = hover || focus;
  useEffect(() => {
    if (paused) return;
    const t = window.setTimeout(() => onDismiss(toast.id), TOAST_MS);
    return () => window.clearTimeout(t);
  }, [toast.id, paused, onDismiss]);
  return (
    <div
      className="toast"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={(e) => {
        setFocus(true);
        if (!e.currentTarget.contains(e.relatedTarget)) back.current = e.relatedTarget instanceof HTMLElement ? e.relatedTarget : null;
      }}
      onBlur={(e) => setFocus(e.currentTarget.contains(e.relatedTarget))}
    >
      <span className="toast-text">
        <MessageText m={toast.text} />
      </span>
      {action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            const to = back.current;
            action.onClick();
            onDismiss(toast.id);
            focusBack(to);
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

export type Tone = "danger" | "warning" | "neutral" | "success";

export function Tag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

export function EmptyState({ drawing, title, body, action, link }: { drawing: EmptyDrawingName; title: string; body: string; action?: Action; link?: Action }) {
  return (
    <>
      <div className="state-art" aria-hidden="true">
        <span className="state-art-drawing" style={{ maskImage: `url("${emptyDrawings[drawing]}")` }} />
      </div>
      <section className="state-block">
        <h2 className="state-title">{title}</h2>
        <p className="state-body">{body}</p>
        {action && (
          <Button variant="secondary" onClick={action.onClick}>
            {action.label}
          </Button>
        )}
        {link && (
          <Button variant="ghost" onClick={link.onClick}>
            {link.label}
          </Button>
        )}
      </section>
    </>
  );
}

export function ErrorState({ tag, title, body, action, link }: { tag: string; title: string; body: Message; action?: Action; link?: Action }) {
  return (
    <section className="state-block">
      <Tag tone="danger">{tag}</Tag>
      <h2 className="state-title">{title}</h2>
      <p className="state-body">
        <MessageText m={body} />
      </p>
      {action && (
        <Button variant="secondary" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
      {link && (
        <Button variant="ghost" onClick={link.onClick}>
          {link.label}
        </Button>
      )}
    </section>
  );
}

// `details`: lines «Ayrıntı» shows inside the notice; no button when there are none.
// `stacked`: the action goes under the text, for more than a line of it in the narrow panel.
export function Notice({ tone, children, action, later, details = [], stacked = false }: { tone: "neutral" | "danger"; stacked?: boolean; children: ReactNode; action?: Action; later?: Action; details?: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={`notice${tone === "danger" ? " notice-danger" : ""}${stacked ? " notice-stacked" : ""}`} role={tone === "danger" ? "alert" : "status"}>
      <div className="notice-row">
        <p className="notice-text">{children}</p>
        {details.length > 0 && (
          <span className="notice-toggle">
            <Button variant="ghost" expanded={open} controls={id} onClick={() => setOpen(!open)}>
              {open ? text.notice.hideDetails : text.notice.details}
            </Button>
          </span>
        )}
        {action && (
          <Button variant="tertiary" onClick={action.onClick}>
            {action.label}
          </Button>
        )}
        {later && (
          <Button variant="ghost" onClick={later.onClick}>
            {later.label}
          </Button>
        )}
      </div>
      {details.length > 0 && (
        <ul id={id} className="notice-details" hidden={!open}>
          {details.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const SKELETON = [
  { label: "--skeleton-label-1", rows: ["--skeleton-text-1", "--skeleton-text-2", "--skeleton-text-3"] },
  { label: "--skeleton-label-2", rows: ["--skeleton-text-4", "--skeleton-text-5"] },
] as const;

const bar = (width: string) => <span className="skeleton" style={{ width: `var(${width})` }} />;

// Without a label the page shows its own loading line.
export function SkeletonList({ label, groups = SKELETON.length }: { label?: string; groups?: number }) {
  return (
    <div className="skeleton-block" role="status" aria-busy="true">
      {label && <p className="page-summary">{label}</p>}
      <div className="skeleton-list" aria-hidden="true">
        {SKELETON.slice(0, groups).map((g) => (
          <div key={g.label}>
            <div className="skeleton-label">{bar(g.label)}</div>
            {g.rows.map((w) => (
              <div key={w} className="skeleton-row">
                <span className="skeleton skeleton-thumb" />
                {bar(w)}
                <span className="skeleton-spacer" />
                {bar("--skeleton-meta-1")}
                {bar("--skeleton-meta-2")}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

// A text-only content's row picture: a type sample where the thumbnail would be.
export function TextThumb() {
  return (
    <span className="content-thumb content-thumb-text" aria-hidden="true">
      {text.contents.textTile}
    </span>
  );
}

// A video loads its first frame only once its row scrolls into view: a list can grow long (İçerikler's Bitenler).
// `className` sizes the box; a row's thumbnail by default. Keyed by its address: a replaced file's old picture leaves at
// once instead of staying until the new one has loaded.
export function Thumb({ file, url, className = "content-thumb", style }: { file: ContentFile; url: string | null; className?: string; style?: CSSProperties }) {
  const box = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(file.kind === "image");
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    const el = box.current;
    if (seen || !el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setSeen(true);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  const show = url !== null && seen && failed !== url;
  return (
    <span ref={box} className={className} style={style} aria-hidden="true">
      {show &&
        (file.kind === "image" ? (
          <img key={url} className="content-thumb-media" src={url} alt="" loading="lazy" draggable={false} onError={() => setFailed(url)} />
        ) : (
          <video key={url} className="content-thumb-media" src={`${url}#t=0.1`} muted playsInline preload="metadata" onError={() => setFailed(url)} />
        ))}
    </span>
  );
}
