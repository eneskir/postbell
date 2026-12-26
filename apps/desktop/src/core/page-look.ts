import { pagesSchemaV1, type PagesFileV1 } from "./pages.gen.ts";
import { validate, type Schema } from "./schema.ts";

// How pages are drawn: values only, never code. `sizes` are the largest text sizes; a long text is drawn smaller.
export type PageLook = PagesFileV1["look"];
export type PageSize = PageLook["size"];
export type PhotoPlace = PageLook["photo"];
export type ColorName = keyof PageLook["colors"];

export const COLOR_NAMES = ["paper", "ink", "soft", "strong", "onStrong"] as const satisfies readonly ColorName[];

export const PAGE_SIZES: Readonly<Record<PageSize, { readonly width: number; readonly height: number }>> = {
  "1080x1350": { width: 1080, height: 1350 },
  "1080x1440": { width: 1080, height: 1440 },
};

// The numbered sheet of all pages an AI app looks at. Grey, so that a white page and a black one both show their edges.
export const SHEET_COLORS = { ground: "#808080", number: "#ffffff" } as const;

export const START_LOOKS = ["photo", "poster", "book"] as const;
export type StartLook = (typeof START_LOOKS)[number];

const STARTS: Readonly<Record<StartLook, PageLook>> = {
  photo: {
    size: "1080x1350",
    photo: "full",
    margin: 64,
    gap: 36,
    font: { name: "Franklin Gothic Medium", weight: 400, lead: 1.08 },
    small: { name: "Franklin Gothic Medium", weight: 400 },
    sizes: { cover: 96, photo: 60, text: 58, number: 400, words: 72, caption: 46 },
    colors: { paper: "#2b2f2e", ink: "#ecebe2", soft: "#c2b5a5", strong: "#c7bdab", onStrong: "#2b2f2e" },
  },
  poster: {
    size: "1080x1350",
    photo: "edge",
    margin: 60,
    gap: 40,
    font: { name: "Bahnschrift", weight: 700, lead: 1.04 },
    small: { name: "Bahnschrift", weight: 400 },
    sizes: { cover: 136, photo: 66, text: 60, number: 460, words: 132, caption: 54 },
    colors: { paper: "#0b2c84", ink: "#ffffff", soft: "#cbd8f3", strong: "#f0ae4c", onStrong: "#0b1d50" },
  },
  book: {
    size: "1080x1350",
    photo: "framed",
    margin: 90,
    gap: 46,
    font: { name: "Palatino Linotype", weight: 400, lead: 1.24 },
    small: { name: "Palatino Linotype", weight: 400 },
    sizes: { cover: 96, photo: 54, text: 52, number: 300, words: 74, caption: 46 },
    colors: { paper: "#d9e0d7", ink: "#272522", soft: "#4c4138", strong: "#2b453b", onStrong: "#e6e1d4" },
  },
};

// What the designer chose for a brand: a starting look and only what differs from it. Text sizes, margin and gap always
// come from the starting look.
export type LookChoice = {
  readonly start: StartLook;
  readonly size?: PageSize;
  readonly photo?: PhotoPlace;
  readonly font?: string;
  readonly colors?: Partial<PageLook["colors"]>;
  // The logo's file in the brand's folder; it stands on covers.
  readonly logo?: string;
};

const fields = pagesSchemaV1.properties!.look!.properties!;
const choiceSchema: Schema = {
  type: "object",
  additionalProperties: false,
  required: ["start"],
  properties: {
    start: { type: "string", enum: START_LOOKS },
    size: fields.size!,
    photo: fields.photo!,
    font: fields.font!.properties!.name!,
    colors: { ...fields.colors!, required: [] },
    logo: fields.logo!,
  },
};

// A saved choice as the app keeps it, or undefined when it is damaged: then the brand draws with the default look.
export function readChoice(raw: unknown): LookChoice | undefined {
  return validate(choiceSchema, raw) ? undefined : trimChoice(raw as LookChoice);
}

// Whether the designer changed anything a starting look decides; the logo is none of it.
export function isChanged(c: LookChoice): boolean {
  const { start: _, logo: __, ...own } = trimChoice(c);
  return Object.keys(own).length > 0;
}

// The same look with nothing in it that its starting look already says, and its fields always in the same order.
export function trimChoice(c: LookChoice): LookChoice {
  const start = STARTS[c.start];
  const colors = COLOR_NAMES.filter((n) => c.colors?.[n] !== undefined && c.colors[n] !== start.colors[n]);
  return {
    start: c.start,
    ...(c.size === undefined || c.size === start.size ? {} : { size: c.size }),
    ...(c.photo === undefined || c.photo === start.photo ? {} : { photo: c.photo }),
    ...(c.font === undefined || c.font === start.font.name ? {} : { font: c.font }),
    ...(colors.length ? { colors: Object.fromEntries(colors.map((n) => [n, c.colors![n]])) } : {}),
    ...(c.logo === undefined ? {} : { logo: c.logo }),
  };
}

export const DEFAULT_LOOK: LookChoice = { start: "photo" };

// The starting looks set their lines close, which suits their own fonts; another font may have taller letters.
const OTHER_FONT_LEAD = 1.16;

export function lookOf(choice: LookChoice): PageLook {
  const start = STARTS[choice.start];
  const own = choice.font === undefined || choice.font === start.font.name;
  return {
    ...start,
    size: choice.size ?? start.size,
    photo: choice.photo ?? start.photo,
    ...(own ? {} : { font: { ...start.font, name: choice.font, lead: Math.max(start.font.lead, OTHER_FONT_LEAD) }, small: { ...start.small, name: choice.font } }),
    colors: { ...start.colors, ...choice.colors },
    ...(choice.logo === undefined ? {} : { logo: choice.logo }),
  };
}
