// The interface's language, apart from a content package's `language`. English has the United States and the United
// Kingdom date and time styles.
export type UiLanguage = "en-US" | "en-GB" | "tr";
export const UI_LANGUAGES: readonly UiLanguage[] = ["en-US", "en-GB", "tr"];

// `system`: Windows' language, read again on every start.
export type LanguageSetting = "system" | UiLanguage;
export const LANGUAGE_SETTINGS: readonly LanguageSetting[] = ["system", ...UI_LANGUAGES];

// Windows' first language decides: Turkish is Turkish, British English the UK style, anything else, or none, US English.
// `windowsLanguages` is the webview's `navigator.languages`, which lists Windows' languages in order.
export function resolveLanguage(setting: LanguageSetting, windowsLanguages: readonly string[]): UiLanguage {
  if (setting !== "system") return setting;
  const [first = ""] = windowsLanguages;
  const [base, region] = first.toLowerCase().split("-");
  if (base === "tr") return "tr";
  return base === "en" && region === "gb" ? "en-GB" : "en-US";
}
