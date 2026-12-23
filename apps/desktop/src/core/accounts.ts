import type { Language } from "./manifest.ts";
import { uniqueId } from "./names.ts";
import { isPage, NETWORKS, networkOf, type Account, type AccountDetails, type AccountId, type BrandId, type Network, type Share } from "./shares.ts";
import { EMAIL_MAX, NAME_MAX, NOTE_MAX, type StoreFile } from "./store.ts";

export const HANDLE_MAX = 100;

export function cleanHandle(raw: string): string | null {
  const t = raw.replace(/[\s\p{C}]/gu, "").replace(/^@+/, "");
  return t === "" ? null : [...`@${t}`].slice(0, HANDLE_MAX).join("");
}

// A Page is typed as its link or its username. Of a link the handle is the Page's username, the first part of the
// path, or its number: the `id` of a `profile.php` link, the last part of a `pages/`, `people/` or `p/` link. A link
// to another site is no Page.
const PAGE_HOST = /^(?:[a-z0-9-]+\.)?(?:facebook\.com|fb\.com|fb\.me)$/i;
const NUMBERED = /^(?:pages|people|p)$/i;
// First parts of a facebook.com path that are the site's own, never a Page's username.
const NOT_A_PAGE = /^(?:share|sharer|groups|watch|events|hashtag|reel|stories|photo|marketplace|gaming|login|help|settings|messages|notifications|friends|dialog|plugins|.*\.php)$/i;
function pageHandle(raw: string): string | null {
  const t = raw.replace(/[\s\p{C}]/gu, "");
  const link = /^(https?:\/\/)?([^/?#]*)(?:\/([^?#]*))?(?:\?([^#]*))?/i.exec(t);
  if (!link || (link[1] === undefined && link[3] === undefined && !PAGE_HOST.test(link[2] ?? ""))) return cleanHandle(t.replace(/[?#].*$/, ""));
  if (!PAGE_HOST.test(link[2] ?? "")) return null;
  const parts = (link[3] ?? "").split("/").filter((p) => p !== "");
  const first = parts[0] ?? "";
  if (/^profile\.php$/i.test(first)) return cleanHandle(/^\d+$/.exec(new URLSearchParams(link[4] ?? "").get("id") ?? "")?.[0] ?? "");
  if (NUMBERED.test(first)) return cleanHandle(/(\d+)$/.exec([...parts].reverse().find((p) => /\d$/.test(p)) ?? "")?.[1] ?? "");
  return NOT_A_PAGE.test(first) ? null : cleanHandle(first);
}
// A Page's username or number holds only letters, digits and periods (facebook.com/help/105399436216001), as the Page link
// the shell opens requires.
const plainPage = (h: string | null) => (h !== null && /^@[A-Za-z0-9.]+$/.test(h) ? h : null);
export const handleOf = (network: Network, raw: string): string | null => (isPage(network) ? plainPage(pageHandle(raw)) : cleanHandle(raw));
export const pageLinkOf = (handle: string) => `facebook.com/${handle.replace(/^@/, "")}`;

// Networks compare handles case-insensitively.
const handleKey = (h: string) => (cleanHandle(h) ?? "").toLowerCase();

// The detail fields hold what the user typed; `detailsOf` cleans them before they are stored.
export type AccountDraft = { readonly network: Network; readonly handle: string; readonly language: Language } & AccountDetails;

const clean = (raw: string | undefined, max: number): string | undefined => {
  const t = (raw ?? "").replace(/[\s\p{C}]+/gu, " ").trim();
  return t === "" ? undefined : [...t].slice(0, max).join("");
};

// An empty field is left out of the account. A Page keeps its name, note and browser profile only; another account keeps no name.
export function detailsOf(network: Network, d: AccountDetails): AccountDetails {
  const name = clean(d.name, NAME_MAX);
  const email = clean(d.email, EMAIL_MAX);
  const recoveryEmail = clean(d.recoveryEmail, EMAIL_MAX);
  const note = clean(d.note, NOTE_MAX);
  const opensIn = d.opensIn === undefined ? {} : { opensIn: d.opensIn };
  if (isPage(network)) return { ...(name === undefined ? {} : { name }), ...(note === undefined ? {} : { note }), ...opensIn };
  return {
    ...(email === undefined ? {} : { email }),
    ...(d.twoStep === undefined ? {} : { twoStep: d.twoStep }),
    ...(recoveryEmail === undefined ? {} : { recoveryEmail }),
    ...(note === undefined ? {} : { note }),
    ...opensIn,
  };
}

// A Page's draft holds its link, as the form shows it.
export const draftOf = (a: Account): AccountDraft => ({ network: a.network, handle: isPage(a.network) ? pageLinkOf(a.handle) : a.handle, language: a.language, ...detailsOf(a.network, a) });

export type SetupStep = "add-account" | "enter-times";

export function setupStepOf(accounts: readonly Account[], brand: BrandId): SetupStep | null {
  const own = accounts.filter((a) => a.brand === brand);
  if (own.length === 0) return "add-account";
  return own.some((a) => Object.values(a.times).some((t) => t !== undefined)) ? null : "enter-times";
}

export type AccountProblem =
  | { readonly field: "handle"; readonly code: "empty" | "taken" }
  | { readonly field: "language"; readonly code: "taken"; readonly by: string };

export function accountProblems(s: StoreFile, brand: BrandId, d: AccountDraft, self?: AccountId): AccountProblem[] {
  const out: AccountProblem[] = [];
  const others = s.accounts.filter((a) => a.id !== self && a.brand === brand && a.network === d.network);
  const handle = handleOf(d.network, d.handle);
  if (handle === null) out.push({ field: "handle", code: "empty" });
  else if (others.some((a) => handleKey(a.handle) === handle.toLowerCase())) out.push({ field: "handle", code: "taken" });
  const sameLanguage = others.find((a) => a.language === d.language);
  if (sameLanguage) out.push({ field: "language", code: "taken", by: sameLanguage.handle });
  return out;
}

// `ok: false` with no problems: the brand or account is no longer in the store, which stays unchanged.
export type AccountResult =
  | { readonly ok: true; readonly store: StoreFile; readonly id: AccountId }
  | { readonly ok: false; readonly problems: readonly AccountProblem[] };

export function addAccount(s: StoreFile, brand: BrandId, d: AccountDraft): AccountResult {
  if (!s.brands.some((b) => b.id === brand)) return { ok: false, problems: [] };
  const problems = accountProblems(s, brand, d);
  const handle = handleOf(d.network, d.handle);
  if (problems.length || handle === null) return { ok: false, problems };
  const id = uniqueId(`${brand}-${d.network}`, new Set(s.accounts.map((a) => a.id))) as AccountId;
  const account: Account = { id, brand, network: d.network, handle, language: d.language, times: {}, ...detailsOf(d.network, d) };
  return { ok: true, id, store: { ...s, accounts: [...s.accounts, account] } };
}

// The details are replaced as a whole: a field left out of `patch` is cleared.
export function updateAccount(s: StoreFile, id: AccountId, patch: Omit<AccountDraft, "network">): AccountResult {
  const a = s.accounts.find((x) => x.id === id);
  if (!a) return { ok: false, problems: [] };
  const problems = accountProblems(s, a.brand, { network: a.network, ...patch }, id);
  const handle = handleOf(a.network, patch.handle);
  if (problems.length || handle === null) return { ok: false, problems };
  const next: Account = { id: a.id, brand: a.brand, network: a.network, handle, language: patch.language, times: a.times, ...detailsOf(a.network, patch) };
  if (JSON.stringify(next) === JSON.stringify(a)) return { ok: true, id, store: s };
  return { ok: true, id, store: { ...s, accounts: s.accounts.map((x) => (x.id === id ? next : x)) } };
}

export function removeAccount(s: StoreFile, id: AccountId): StoreFile {
  return s.accounts.some((a) => a.id === id) ? { ...s, accounts: s.accounts.filter((a) => a.id !== id) } : s;
}

export type AccountRow =
  | { readonly kind: "account"; readonly account: Account }
  | { readonly kind: "missing"; readonly network: Network; readonly language: Language; readonly languageShown: boolean };

const open = (s: Share) => s.status.kind !== "done" && s.status.kind !== "skipped";

export function accountRows(accounts: readonly Account[], brand: BrandId, shares: readonly Share[]): AccountRow[] {
  const rows: AccountRow[] = [];
  for (const network of NETWORKS) {
    const own = accounts.filter((a) => a.brand === brand && a.network === network);
    for (const account of own) rows.push({ kind: "account", account });
    const wanted = shares.filter((s) => s.brand === brand && s.account === null && open(s) && networkOf(s.platform) === network).map((s) => s.content.language);
    const languages = own.length === 0 ? wanted.slice(0, 1) : [...new Set(wanted)];
    for (const language of languages) rows.push({ kind: "missing", network, language, languageShown: own.length > 0 });
  }
  return rows;
}

export function draftFor(accounts: readonly Account[], brand: BrandId, shares: readonly Share[]): AccountDraft {
  const network = NETWORKS.find((n) => !accounts.some((a) => a.brand === brand && a.network === n)) ?? "x";
  const language = shares.find((s) => s.brand === brand)?.content.language ?? "tr";
  return { network, handle: "", language };
}
