import type { UiLanguage } from "../core/language.ts";
import { en, enGB } from "./text/en.ts";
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
export type Text = Widen<typeof en>;

const TEXTS: Readonly<Record<UiLanguage, Text>> = { "en-US": en, "en-GB": enGB, tr };

// Each language under its own name, whatever language is shown: a reader finds theirs on a screen they cannot read.
export const LANGUAGE_NAMES: Readonly<Record<UiLanguage, string>> = { "en-US": "English (US)", "en-GB": "English (UK)", tr: "Türkçe" };

// Read it inside a function, never at import: `setLanguage` swaps it (`tools/check-text-reads.mjs`).
export let text: Text = tr;

// Also sets the page's language, which picks the hyphenation and the case rules of CSS.
export function setLanguage(l: UiLanguage): void {
  text = TEXTS[l];
  // Tests run without a page.
  const html = globalThis.document?.documentElement;
  if (html && html.lang !== text.locale) html.lang = text.locale;
}
