import type { UiLanguage } from "../core/language.ts";
import { en } from "./text/en.ts";
import { tr } from "./text/tr.ts";

export type { Coded, Message } from "./text/coded.ts";

// Literal strings widen to `string`, so every language fills the same shape with its own words.
type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends (...args: infer A) => infer R
        ? (...args: A) => Widen<R>
        : { readonly [K in keyof T]: Widen<T[K]> };
export type Text = Widen<typeof tr>;

const TEXTS: Readonly<Record<UiLanguage, Text>> = { "en-US": en, "en-GB": en, tr };

// Read it inside a function, never at import: `setLanguage` swaps it (`tools/check-text-reads.mjs`).
export let text: Text = tr;

// Also sets the page's language, which picks the hyphenation and the case rules of CSS. Returns the language set: a
// release build stays Turkish until the approval, share and setup sections have their English.
export function setLanguage(asked: UiLanguage): UiLanguage {
  const l = import.meta.env?.PROD ? "tr" : asked;
  text = TEXTS[l];
  // Tests run without a page.
  const html = globalThis.document?.documentElement;
  if (html && html.lang !== text.locale) html.lang = text.locale;
  return l;
}
