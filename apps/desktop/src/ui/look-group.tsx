import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { saveLook } from "../core/brands.ts";
import { contrastRatio, darkReadsBetter, readHex, READABLE } from "../core/contrast.ts";
import { DEFAULT_LOOK, isChanged, lookOf, PAGE_SIZES, START_LOOKS, type ColorName, type LookChoice, type PageLook, type PageSize, type PhotoPlace, type StartLook } from "../core/page-look.ts";
import { showsPhoto } from "../core/page-layout.ts";
import type { LogoExtension, PortErrorCode, PortResult } from "../core/port.ts";
import type { Brand, StoreFile } from "../core/store.ts";
import { Button } from "./components.tsx";
import { drawPage, FontMissing, hasFont, loadFonts, loadImage, type LoadedPhoto } from "./page-draw.ts";
import { PAGE_SAMPLES } from "./page-samples.ts";
import { SettingRow, SettingSelect, SettingsGroup } from "./settings.tsx";
import { text, type Message } from "./text.ts";

export type LookTools = {
  readonly fonts: () => Promise<PortResult<readonly string[]>>;
  readonly saveLogo: (extension: LogoExtension, bytes: Uint8Array) => Promise<PortResult<string>>;
  // `version` changes with every logo saved, so that a new file under the same name is loaded again.
  readonly logoUrl: (file: string, version: number) => string;
};

type Props = {
  readonly brand: Brand;
  readonly tools: LookTools;
  readonly update: (change: (s: StoreFile) => StoreFile) => void;
  readonly say: (message: Message, action?: { readonly label: string; readonly onClick: () => void }) => void;
};

const PLACES: readonly PhotoPlace[] = ["full", "edge", "framed"];
const SIZE_NAMES: Readonly<Record<PageSize, string>> = { "1080x1350": "4:5 · 1080 × 1350", "1080x1440": "3:4 · 1080 × 1440" };
const SIZES = Object.keys(PAGE_SIZES) as PageSize[];
// The background each text color stands on.
const STANDS_ON: Readonly<Partial<Record<ColorName, ColorName>>> = { ink: "paper", soft: "paper", onStrong: "strong" };
const LOGO_TYPES: Readonly<Record<string, LogoExtension>> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const SVG = "image/svg+xml";
// The longer side of an SVG logo's picture: more than a page is wide.
const SVG_SIDE = 2000;
const LOGO_MAX = 5 * 1024 * 1024;
const APP_FONT = "Inter";

// How the brand's pages look, beside sample pages of every kind drawn in that look.
export function LookGroup({ brand, tools, update, say }: Props) {
  const t = text.look;
  const choice = brand.pageLook ?? DEFAULT_LOOK;
  const look = lookOf(choice);
  const [logoVersion, setLogoVersion] = useState(0);
  const preview = useRef<HTMLElement>(null);
  const logo = choice.logo === undefined ? null : tools.logoUrl(choice.logo, logoVersion);
  const drawn = useSamples(choice.start, look, logo);
  const fonts = useFonts(tools.fonts, look.font.name);

  const save = (next: LookChoice) => update((s) => saveLook(s, brand.id, next));
  // On top of the look as it is by then: a logo takes a moment to save, and another choice may be made meanwhile.
  const change = (part: Partial<LookChoice>) => update((s) => saveLook(s, brand.id, { ...(s.brands.find((b) => b.id === brand.id)?.pageLook ?? DEFAULT_LOOK), ...part }));
  const undo = { label: text.toast.undo, onClick: () => save(choice) };
  // The page size and the logo are the brand's own: another starting look keeps them.
  const { size: _, ...lost } = choice;
  const start = (to: StartLook) => {
    if (to === choice.start) return;
    save({ start: to, size: look.size, ...(choice.logo ? { logo: choice.logo } : {}) });
    if (isChanged(lost)) say(t.replaced, undo);
  };
  const reset = () => {
    save({ start: choice.start, ...(choice.logo ? { logo: choice.logo } : {}) });
    say(t.wasReset, undo);
  };

  const color = (name: ColorName) => {
    const under = STANDS_ON[name];
    const ground = under && look.colors[under];
    const weak = ground !== undefined && contrastRatio(look.colors[name], ground) < READABLE;
    const title = look.photo === "edge" && name === "strong" ? t.strongEdge : look.photo === "edge" && name === "onStrong" ? t.onStrongEdge : t.colors[name];
    const warning = weak ? (darkReadsBetter(ground) ? t.darker : t.lighter) : null;
    return <ColorRow key={name} title={title} value={look.colors[name]} warning={warning} onChange={(v) => change({ colors: { ...choice.colors, [name]: v } })} />;
  };
  const inView = () => preview.current?.scrollIntoView({ block: "nearest" });
  const [w, h] = SIZE_NAMES[look.size].split(" ")[0]!.split(":");
  const shape = { "--page-w": w, "--page-h": h, "--look-stage": `var(${stageFor(look.colors.paper)})` };

  return (
    <section className="look" style={shape as CSSProperties} onClick={inView} onKeyUp={inView}>
      <SettingsGroup label={t.group}>
        <StartRow value={choice.start} onChange={start} onReset={isChanged(choice) ? reset : null} />
        <SettingRow title={t.size}>
          <SettingSelect id="look-size" label={t.size} value={look.size} options={SIZES.map((value) => ({ value, label: SIZE_NAMES[value] }))} onChange={(size) => change({ size })} />
        </SettingRow>
        <SettingRow title={t.placement} description={t.placementHelp}>
          <SettingSelect id="look-placement" label={t.placement} value={look.photo} options={PLACES.map((value) => ({ value, label: t.placements[value] }))} onChange={(photo) => change({ photo })} />
        </SettingRow>
        <SettingRow title={t.font} error={drawn?.fontMissing ? t.fontMissing : null}>
          <SettingSelect id="look-font" label={t.font} value={look.font.name} options={fonts.map((value) => ({ value, label: value }))} onChange={(font) => change({ font })} />
        </SettingRow>
        {(["paper", "ink", "soft", "strong", "onStrong"] as const).map(color)}
        <LogoRow
          file={choice.logo ?? null}
          missing={drawn?.logoMissing ?? false}
          save={tools.saveLogo}
          onSaved={(file) => {
            setLogoVersion((v) => v + 1);
            change({ logo: file });
          }}
          onRemove={() => {
            const { logo: _, ...rest } = choice;
            save(rest);
          }}
        />
      </SettingsGroup>
      <figure className="look-preview" ref={preview}>
        <figcaption className="look-caption">{t.preview}</figcaption>
        {PAGE_SAMPLES[choice.start].pages.map((p, i) => (
          <PagePicture key={p.kind} className="look-page" page={drawn?.pages[i] ?? null} label={t.kinds[p.kind]} />
        ))}
      </figure>
    </section>
  );
}

// Of the app's two greys, the one that stands out more from the pages, whose color is the designer's.
function stageFor(paper: string): string {
  const style = getComputedStyle(document.documentElement);
  const away = (name: string) => contrastRatio(style.getPropertyValue(name).trim(), paper);
  return away("--color-bg") >= away("--color-selected") ? "--color-bg" : "--color-selected";
}

function StartRow({ value, onChange, onReset }: { value: StartLook; onChange: (to: StartLook) => void; onReset: (() => void) | null }) {
  const t = text.look;
  const covers = useCovers();
  const buttons = useRef(new Map<StartLook, HTMLButtonElement>());
  const move = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const to = START_LOOKS[(START_LOOKS.indexOf(value) + step + START_LOOKS.length) % START_LOOKS.length]!;
    onChange(to);
    buttons.current.get(to)?.focus();
  };
  return (
    <div className="setting-row look-start">
      <div className="setting-label">
        <span className="setting-title">{t.start}</span>
        {onReset && (
          <Button variant="tertiary" onClick={onReset}>
            {t.reset}
          </Button>
        )}
      </div>
      <div className="setting-control">
        <div className="look-choices" role="radiogroup" aria-label={t.start} onKeyDown={move}>
          {START_LOOKS.map((l) => (
            <button
              key={l}
              type="button"
              className="look-choice"
              role="radio"
              aria-checked={l === value}
              tabIndex={l === value ? 0 : -1}
              ref={(el) => {
                if (el) buttons.current.set(l, el);
                else buttons.current.delete(l);
              }}
              onClick={() => onChange(l)}
            >
              <PagePicture className="look-cover" page={covers?.[l] ?? null} />
              <span className="look-name">
                {t.looks[l]}
                {l === value && (
                  <span className="menu-check" aria-hidden="true">
                    ✓
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ColorRow({ title, value, warning, onChange }: { title: string; value: string; warning: string | null; onChange: (hex: string) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const type = (typed: string) => {
    setDraft(typed);
    const hex = readHex(typed);
    if (hex) onChange(hex);
  };
  return (
    <div className="setting-row look-color">
      <div className="setting-label">
        <label className="setting-title" htmlFor={id}>
          {title}
        </label>
        {warning && (
          <span className="setting-warning" id={`${id}-note`} role="status">
            {warning}
          </span>
        )}
      </div>
      <div className="setting-control">
        <span className="field field-color" data-warning={warning ? true : undefined}>
          <input type="color" className="color-swatch" value={value} aria-label={text.look.swatch(title)} onChange={(e) => onChange(e.target.value)} />
          <input
            id={id}
            className="color-hex"
            type="text"
            value={draft ?? value.toUpperCase()}
            maxLength={7}
            spellCheck={false}
            autoComplete="off"
            aria-describedby={warning ? `${id}-note` : undefined}
            onChange={(e) => type(e.target.value)}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => e.key === "Enter" && setDraft(null)}
          />
        </span>
      </div>
    </div>
  );
}

type LogoRowProps = {
  readonly file: string | null;
  readonly missing: boolean;
  readonly save: LookTools["saveLogo"];
  readonly onSaved: (file: string) => void;
  readonly onRemove: () => void;
};

function LogoRow({ file, missing, save, onSaved, onRemove }: LogoRowProps) {
  const t = text.look;
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<Message | null>(null);
  const choose = async (picked: File) => {
    const extension = picked.type === SVG ? "png" : LOGO_TYPES[picked.type];
    const url = URL.createObjectURL(picked);
    const image = picked.size <= LOGO_MAX ? await loadImage(url).catch(() => null) : null;
    const file = image && picked.type === SVG ? await pngOf(image).catch(() => null) : picked;
    URL.revokeObjectURL(url);
    if (!extension || !image || !file || file.size > LOGO_MAX) return setError(t.logoInvalid);
    const r = await save(extension, new Uint8Array(await file.arrayBuffer()));
    if (!r.ok) return setError(logoError(r.error.code));
    setError(null);
    onSaved(r.value);
  };
  const remove = () => {
    setError(null);
    onRemove();
  };
  return (
    <SettingRow title={t.logo} error={error ?? (missing ? t.logoMissing : null)}>
      {!file && <span className="setting-value">{t.logoNone}</span>}
      <Button variant="tertiary" onClick={() => input.current?.click()}>
        {t.logoPick}
      </Button>
      {file && (
        <Button variant="tertiary" onClick={remove}>
          {t.logoRemove}
        </Button>
      )}
      <input
        ref={input}
        type="file"
        accept={[...Object.keys(LOGO_TYPES), SVG].join(",")}
        hidden
        onChange={(e) => {
          const picked = e.target.files?.[0];
          // The same file can be picked again after a mistake.
          e.target.value = "";
          if (picked) void choose(picked);
        }}
      />
    </SettingRow>
  );
}

// The shell serves only files whose picture size it can read, and an SVG has none it could trust.
async function pngOf(svg: HTMLImageElement): Promise<Blob | null> {
  const scale = SVG_SIDE / Math.max(svg.naturalWidth, svg.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(svg.naturalWidth * scale);
  canvas.height = Math.round(svg.naturalHeight * scale);
  canvas.getContext("2d")!.drawImage(svg, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, "image/png"));
}

const logoError = (code: PortErrorCode): Message => (code === "logo-invalid" ? text.look.logoInvalid : text.look.logoFailed(code));

// A drawn page at the size it is shown, so that small letters stay clear.
function PagePicture({ page, className, label }: { page: HTMLCanvasElement | null; className: string; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !page) return;
    const show = () => {
      const width = Math.round(el.clientWidth * devicePixelRatio);
      if (width === 0) return;
      el.width = width;
      el.height = Math.round((width * page.height) / page.width);
      const ctx = el.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(page, 0, 0, el.width, el.height);
    };
    show();
    const sized = new ResizeObserver(show);
    sized.observe(el);
    return () => sized.disconnect();
  }, [page]);
  return <canvas ref={ref} className={className} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} />;
}

const photos = new Map<string, Promise<LoadedPhoto>>();
function samplePhoto(start: StartLook, id: string): Promise<LoadedPhoto> {
  const photo = PAGE_SAMPLES[start].photos[id]!;
  let loaded = photos.get(photo.url);
  if (!loaded) photos.set(photo.url, (loaded = loadImage(photo.url).then((image) => ({ ...photo, image }))));
  return loaded;
}

const breathe = () => new Promise((r) => setTimeout(r));

type Samples = { readonly pages: readonly HTMLCanvasElement[]; readonly fontMissing: boolean; readonly logoMissing: boolean };

async function drawSamples(start: StartLook, look: PageLook, logoUrl: string | null, count = Infinity): Promise<Samples> {
  const fontMissing = await loadFonts(look).then(
    () => false,
    (e: unknown) => {
      if (e instanceof FontMissing) return true;
      throw e;
    },
  );
  const own = lookOf({ start });
  const used = fontMissing ? { ...look, font: own.font, small: own.small } : look;
  const logo = logoUrl === null ? null : await loadImage(logoUrl).catch(() => null);
  const pages: HTMLCanvasElement[] = [];
  for (const page of PAGE_SAMPLES[start].pages.slice(0, count)) {
    const photo = showsPhoto(page) ? await samplePhoto(start, page.picture) : null;
    // The window stays quick while a color is dragged.
    await breathe();
    pages.push(drawPage(used, page, photo, logo).canvas);
  }
  return { pages, fontMissing, logoMissing: logoUrl !== null && logo === null };
}

// The sample pages in the look; while they are drawn the earlier ones stay. A look that changes meanwhile is drawn right
// after, and the ones in between are skipped.
function useSamples(start: StartLook, look: PageLook, logoUrl: string | null): Samples | null {
  const [drawn, setDrawn] = useState<Samples | null>(null);
  const wanted = useRef("");
  const state = useRef<"idle" | "drawing" | "gone">("idle");
  const key = JSON.stringify([start, look, logoUrl]);
  useEffect(() => {
    wanted.current = key;
    if (state.current === "drawing") return;
    state.current = "drawing";
    void (async () => {
      for (let done = ""; done !== wanted.current; ) {
        done = wanted.current;
        const samples = await drawSamples(...(JSON.parse(done) as [StartLook, PageLook, string | null]));
        if (state.current === "gone") return;
        setDrawn(samples);
      }
      state.current = "idle";
    })();
  }, [key]);
  useEffect(() => {
    if (state.current === "gone") state.current = "idle";
    return () => {
      state.current = "gone";
    };
  }, []);
  return drawn;
}

type Covers = Readonly<Record<StartLook, HTMLCanvasElement>>;

function useCovers(): Covers | null {
  const [covers, setCovers] = useState<Covers | null>(null);
  useEffect(() => {
    let gone = false;
    void Promise.all(START_LOOKS.map(async (l) => [l, (await drawSamples(l, lookOf({ start: l }), null, 1)).pages[0]!] as const)).then((all) => {
      if (!gone) setCovers(Object.fromEntries(all) as Covers);
    });
    return () => {
      gone = true;
    };
  }, []);
  return covers;
}

// Postbell's own font, the starting looks' and every font of this computer a page can be drawn with; `current` is always
// among them, so the list shows what the brand has even when it is gone.
function useFonts(list: LookTools["fonts"], current: string): readonly string[] {
  const [installed, setInstalled] = useState<readonly string[]>([]);
  useEffect(() => {
    let gone = false;
    void (async () => {
      const r = await list();
      const usable: string[] = [];
      for (const [i, name] of (r.ok ? r.value : []).entries()) {
        if (i % 10 === 0) await breathe();
        if (gone) return;
        if (hasFont(name)) usable.push(name);
      }
      setInstalled(usable);
    })();
    return () => {
      gone = true;
    };
  }, []);
  return [...new Set([APP_FONT, ...START_LOOKS.map((start) => lookOf({ start }).font.name), current, ...installed])].sort((a, b) => a.localeCompare(b));
}
