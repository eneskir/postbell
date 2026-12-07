import type { UiLanguage } from "../core/language.ts";
import { tr } from "./text/tr.ts";

export type { Coded, Message } from "./text/coded.ts";

// Literal strings widen to `string`, so every language fills the same shape with its own words.
type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends (...args: never[]) => unknown
        ? T
        : { readonly [K in keyof T]: Widen<T[K]> };
export type Text = Widen<typeof tr>;

// Only Turkish is written yet; the English languages show it until theirs are.
const TEXTS: Readonly<Record<UiLanguage, Text>> = { "en-US": tr, "en-GB": tr, tr };

// Read it inside a function, never at import: `setLanguage` swaps it (`tools/check-text-reads.mjs`).
export let text: Text = tr;

// Also sets the page's language, which picks the hyphenation and the case rules of CSS.
export function setLanguage(l: UiLanguage): void {
  text = TEXTS[l];
  // Tests run without a page.
  const html = globalThis.document?.documentElement;
  if (html && html.lang !== text.locale) html.lang = text.locale;
}
