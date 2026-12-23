// The browsers whose profiles Postbell can open. Must match `BROWSERS` in `src-tauri/src/browsers.rs`.
export const BROWSERS = ["chrome", "edge", "brave", "vivaldi"] as const;
export type Browser = (typeof BROWSERS)[number];

// `profile`: the profile's folder, which stays the same when the profile is renamed.
export type BrowserProfile = { readonly browser: Browser; readonly profile: string };
export type FoundProfile = BrowserProfile & { readonly name: string };

export const PROFILE_PATTERN = "^(?:Default|Profile [1-9][0-9]{0,3})$";

export const profileKey = (p: BrowserProfile) => `${p.browser}/${p.profile}`;

// The shell's list; an entry that is no profile is left out.
export function parseProfiles(raw: unknown): readonly FoundProfile[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p: { browser?: unknown; profile?: unknown; name?: unknown } | null) => {
    const browser = BROWSERS.find((b) => b === p?.browser);
    const { profile, name } = p ?? {};
    return browser && typeof profile === "string" && new RegExp(PROFILE_PATTERN).test(profile) && typeof name === "string" ? [{ browser, profile, name }] : [];
  });
}

// An account's profile as the designer knows it; `name` is null when the browser no longer has it.
export type NamedProfile = { readonly browser: Browser; readonly name: string | null };
export function namedProfile(p: BrowserProfile, found: readonly FoundProfile[]): NamedProfile {
  return { browser: p.browser, name: found.find((f) => profileKey(f) === profileKey(p))?.name ?? null };
}
