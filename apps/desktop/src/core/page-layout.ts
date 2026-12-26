import { PAGE_SIZES, type ColorName, type PageLook } from "./page-look.ts";
import { photoChecks, placePhoto, softCheck, type Box, type Size, type Spot } from "./page-place.ts";
import { fitText, type FittedText } from "./page-text.ts";
import type { Keep, Page, PageCheck, PagePart } from "./pages.ts";

// `tight` draws narrower word spaces: a full one is too wide between a big number and a short unit such as m or kg.
export type TextFont = { readonly name: string; readonly weight: number; readonly tight: boolean };
export type MeasureText = (text: string, size: number, font: TextFont) => number;

export type PagePhoto = Size & { readonly keep?: Keep; readonly credit?: string };

export type PlacedText = {
  readonly part: PagePart;
  readonly text: FittedText;
  readonly font: TextFont;
  // The line height in text sizes.
  readonly lead: number;
  readonly color: ColorName;
  readonly box: Box;
};

// Everything on a page and where it stands, in pixels. `shade` darkens a photo under its text from one height to another.
export type PageLayout = {
  readonly page: Size;
  readonly ground: ColorName;
  // `spot`: where a photo can be moved and enlarged; none for one shown whole.
  readonly photo: { readonly area: Box; readonly placed: Box; readonly spot: Spot | null } | null;
  readonly shade: { readonly from: number; readonly to: number } | null;
  readonly texts: readonly PlacedText[];
  readonly logo: Box | null;
  readonly checks: readonly PageCheck[];
};

const LOGO_HEIGHT = 52;
const LOGO_GAP = 40;
const SMALL_LEAD = 1.32;
// Above the first line's capitals a font keeps some room, which looks like a larger margin on top.
const TOP_ROOM = 0.08;
// Where the middle of the page seems to be.
const OPTICAL_MIDDLE = 0.44;
const NBSP = String.fromCharCode(0xa0);

export const showsPhoto = (p: Page): p is Extract<Page, { readonly picture: string }> => "picture" in p;

// Where each part of a page goes in this look. `photo` is the page's photo, needed on a page that shows one.
export function layoutPage(look: PageLook, page: Page, photo: PagePhoto | null, logo: Size | null, measure: MeasureText): PageLayout {
  const size = PAGE_SIZES[look.size];
  const { width: W, height: H } = size;
  const { margin, gap, sizes } = look;
  const wide = W - 2 * margin;
  const floor = H - margin;
  const all: Box = { x: 0, y: 0, width: W, height: H };
  const font: TextFont = { ...look.font, tight: false };
  const smallFont: TextFont = { ...look.small, tight: false };

  const fit = (text: string, width: number, height: number, max: number, min: number, lead: number, f: TextFont) =>
    fitText(text, { width, height }, { max: Math.max(max, min), min, lead }, (s, px) => measure(s, px, f));
  const body = (text: string, height: number, max: number, min: number) => fit(text, wide, height, max, min, look.font.lead, font);
  const placeText = (part: PagePart, text: FittedText, y: number, color: ColorName, lead: number, f: TextFont): PlacedText => ({
    part,
    text,
    font: f,
    lead,
    color,
    box: { x: margin, y, width: Math.ceil(Math.max(0, ...text.lines.map((l) => measure(l, text.size, f)))), height: text.height },
  });

  // The small line holds the credit, and on a cover the logo at its other end.
  const logoScale = logo && page.kind === "cover" ? Math.min(LOGO_HEIGHT / logo.height, (wide * 0.45) / logo.width) : 0;
  const logoSize = logo && logoScale > 0 ? { width: logo.width * logoScale, height: logo.height * logoScale } : null;
  const credit = photo?.credit?.trim() ?? "";
  const creditWidth = wide - (logoSize ? logoSize.width + LOGO_GAP : 0);
  // On one line as large as it goes, on two only when the smallest size is still too long.
  const oneLine = fit(credit, creditWidth, 43, 32, 28, SMALL_LEAD, smallFont);
  const small = oneLine.fits ? oneLine : fit(credit, creditWidth, 84, 28, 26, SMALL_LEAD, smallFont);
  const smallHeight = Math.max(credit ? small.height : 0, logoSize ? LOGO_HEIGHT : 0);

  const smallLine = (y: number, color: ColorName) => ({
    credit: credit ? [placeText("credit", small, y + smallHeight - small.height, color, SMALL_LEAD, smallFont)] : [],
    logo: logoSize && { x: W - margin - logoSize.width, y: y + smallHeight - logoSize.height, ...logoSize },
  });
  const text = (t: FittedText, y: number, color: ColorName) => placeText("text", t, y, color, look.font.lead, font);

  // Inside the margins, a page without a filling photo keeps its text at the optical middle, as the whole photo does.
  const middle = (height: number) => Math.max(margin, Math.round((H - height) * OPTICAL_MIDDLE));

  type Parts = Pick<PageLayout, "ground" | "texts"> & Partial<Pick<PageLayout, "photo" | "shade" | "logo" | "checks">>;
  const parts = ((): Parts => {
    switch (page.kind) {
      case "number": {
        const tight = /[0-9] [^ ]{1,2}$/.test(page.number);
        const nFont = { ...font, tight };
        const n = fit(page.number.replaceAll(" ", NBSP), wide, H * 0.4, sizes.number, 120, 1, nFont);
        const t = body(page.text, H * 0.34, sizes.text, 44);
        const number = (y: number) => placeText("number", n, y, "onStrong", 1, nFont);
        if (look.photo === "framed") {
          const top = middle(n.height + gap * 1.5 + t.height);
          return { ground: "strong", texts: [number(top), text(t, top + n.height + gap * 1.5, "onStrong")] };
        }
        // Over a full photo the texts stand at the bottom, so here too.
        const y = look.photo === "full" ? floor - t.height - gap - n.height : margin - n.size * 0.1;
        return { ground: "strong", texts: [number(y), text(t, floor - t.height, "onStrong")] };
      }
      case "text": {
        const t = body(page.text, H - 2 * margin - 2 * gap, sizes.words, 44);
        const y = look.photo === "full" ? floor - t.height : look.photo === "framed" ? middle(t.height) : margin - t.size * TOP_ROOM;
        return { ground: "paper", texts: [text(t, y, "ink")] };
      }
    }
    if (!photo) throw new Error(`PAGE_PHOTO_MISSING: ${page.picture}`);
    const place = (area: Box, free: Box, onIt: readonly PlacedText[] = []) => {
      const spot: Spot = { photo, keep: photo.keep ?? null, area, free };
      const placed = placePhoto(spot, "move" in page ? page.move : undefined);
      return { photo: { area, placed, spot }, checks: photoChecks(placed, area, onIt.map((t) => t.box), size) };
    };
    switch (page.kind) {
      case "whole-photo": {
        const t = page.text === undefined ? null : body(page.text, H * 0.2, sizes.caption, 40);
        const under = gap + (t ? t.height + gap * 0.5 : 0) + smallHeight;
        const scale = Math.min((look.photo === "framed" ? wide : W) / photo.width, (H - 2 * margin - under) / photo.height);
        const area = { x: (W - photo.width * scale) / 2, y: 0, width: photo.width * scale, height: photo.height * scale };
        const top = Math.round((H - area.height - under) / 2);
        const line = smallLine(top + area.height + under - smallHeight, "soft");
        return {
          ground: "paper",
          photo: { area: { ...area, y: top }, placed: { ...area, y: top }, spot: null },
          texts: [...(t ? [text(t, top + area.height + gap, "ink")] : []), ...line.credit],
          checks: softCheck(scale),
        };
      }
      case "text-photo": {
        const t = body(page.text, H * 0.46, sizes.text, 44);
        const line = smallLine(margin + t.height + gap * 0.6, "soft");
        const top = margin + t.height + gap * 0.6 + smallHeight + gap;
        const area = look.photo === "framed" ? { x: margin, y: top, width: wide, height: floor - top } : { x: 0, y: top, width: W, height: H - top };
        return { ground: "paper", texts: [text(t, margin - t.size * TOP_ROOM, "ink"), ...line.credit], ...place(area, area) };
      }
      case "cover":
      case "photo": {
        const cover = page.kind === "cover";
        const max = cover ? sizes.cover : sizes.photo;
        if (look.photo === "full") {
          const t = body(page.text, H * 0.4, max, 48);
          const top = floor - smallHeight - gap * 0.6 - t.height;
          const line = smallLine(floor - smallHeight, "soft");
          const texts = [text(t, top, "ink"), ...line.credit];
          return {
            ground: "paper",
            texts,
            logo: line.logo,
            shade: { from: top - H * 0.26, to: top + Math.min(t.height * 0.5, 160) },
            ...place(all, { x: 0, y: H * 0.04, width: W, height: top - H * 0.08 }, texts),
          };
        }
        if (look.photo === "framed") {
          const t = body(page.text, H * 0.34, max, 44);
          const top = floor - smallHeight - gap * 0.6 - t.height;
          const area = { x: margin, y: margin, width: wide, height: top - gap - margin };
          const line = smallLine(floor - smallHeight, "soft");
          return { ground: "paper", logo: line.logo, texts: [text(t, top, "ink"), ...line.credit], ...place(area, area) };
        }
        const t = body(page.text, H * 0.42, max, 48);
        const panel = margin + t.height + gap * 0.6 + smallHeight + gap;
        if (cover) {
          const line = smallLine(margin + t.height + gap * 0.6, "onStrong");
          const area = { x: 0, y: panel, width: W, height: H - panel };
          return { ground: "strong", logo: line.logo, texts: [text(t, margin - t.size * TOP_ROOM, "onStrong"), ...line.credit], ...place(area, area) };
        }
        const area = { x: 0, y: 0, width: W, height: H - panel };
        const line = smallLine(floor - smallHeight, "soft");
        return { ground: "paper", texts: [text(t, H - panel + gap - t.size * TOP_ROOM, "ink"), ...line.credit], ...place(area, area) };
      }
    }
  })();

  const overflow = parts.texts.filter((t) => !t.text.fits || t.box.y < 0 || t.box.y + t.box.height > H + 1 || t.box.x + t.box.width > W - margin + 2);
  return {
    page: size,
    ground: parts.ground,
    photo: parts.photo ?? null,
    shade: parts.shade ?? null,
    texts: parts.texts,
    logo: parts.logo ?? null,
    checks: [...overflow.map((t): PageCheck => ({ code: "overflow", part: t.part })), ...(showsPhoto(page) && !credit ? [{ code: "credit" } as const] : []), ...(parts.checks ?? [])],
  };
}
