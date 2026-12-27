import type { BrandId } from "./shares.ts";
import type { Brand, StoreFile } from "./store.ts";

// What a brand's posts should be like, in the designer's words. AI apps read it before they make a post and may propose
// changes (`postbell --mcp`, `mcp_rules.rs`); only what the designer agreed to is in `set`.
export const RULE_TEXTS = ["about", "pictures", "writing", "avoid"] as const;
export type RuleText = (typeof RULE_TEXTS)[number];
export const RULE_TEXT_MAX = 600;
export const RULE_WHY_MAX = 300;

// Where the pictures may come from: the designer's own files, found on the internet, made with AI. With none, an AI app
// asks each time.
export const PICTURE_SOURCES = ["own", "web", "ai"] as const;
export type PictureSource = (typeof PICTURE_SOURCES)[number];

// In a change, a field that is there but empty clears the rule.
export type Rules = { readonly [K in RuleText]?: string } & { readonly sources?: readonly PictureSource[] };
export type RuleField = keyof Rules;
export const RULE_FIELDS: readonly RuleField[] = ["about", "pictures", "sources", "writing", "avoid"];

export type Proposal = { readonly change: Rules; readonly why?: string };

export type BrandRules = {
  readonly set: Rules;
  // What the last change of an AI app replaced, for Undo. A field the designer edits after that change is no longer in it.
  readonly changed?: Rules;
  // A change an AI app proposed, waiting for the designer.
  readonly proposed?: Proposal;
  // The last change the designer refused, so that no AI app proposes it again.
  readonly declined?: Rules;
};

const isEmpty = (v: Rules[RuleField]): boolean => v === undefined || v.length === 0;
const same = (a: Rules[RuleField], b: Rules[RuleField]): boolean => (isEmpty(a) && isEmpty(b)) || JSON.stringify(a) === JSON.stringify(b);
const fieldsOf = (r: Rules): readonly RuleField[] => RULE_FIELDS.filter((f) => r[f] !== undefined);
const pick = (r: Rules, fields: readonly RuleField[]): Rules => Object.fromEntries(fields.map((f) => [f, r[f]]));

const withChange = (set: Rules, change: Rules): Rules => {
  const next = { ...set, ...change };
  return pick(next, RULE_FIELDS.filter((f) => !isEmpty(next[f])));
};

// The fields a change would alter in what the brand has now.
export const alters = (set: Rules, change: Rules): readonly RuleField[] => fieldsOf(change).filter((f) => !same(set[f], change[f]));

export const rulesOf = (b: Brand): BrandRules => b.rules ?? { set: {} };

// Without the parts that say nothing; null for a brand that has no rules.
export function trimRules(r: BrandRules): BrandRules | null {
  const part = (x: Rules | undefined): Rules | null => (x && fieldsOf(x).length ? pick(x, fieldsOf(x)) : null);
  const [changed, change, declined] = [part(r.changed), part(r.proposed?.change), part(r.declined)];
  const next: BrandRules = {
    set: withChange({}, r.set),
    ...(changed ? { changed } : {}),
    ...(change ? { proposed: { change, ...(r.proposed?.why ? { why: r.proposed.why } : {}) } } : {}),
    ...(declined ? { declined } : {}),
  };
  return Object.keys(next).length === 1 && fieldsOf(next.set).length === 0 ? null : next;
}

const withRules = (b: Brand, rules: BrandRules): Brand => {
  const { rules: _, ...rest } = b;
  const next = trimRules(rules);
  return next ? { ...rest, rules: next } : rest;
};

const saveRules = (s: StoreFile, brand: BrandId, rules: BrandRules): StoreFile => ({ ...s, brands: s.brands.map((b) => (b.id === brand ? withRules(b, rules) : b)) });

const edit = (s: StoreFile, brand: BrandId, change: (r: BrandRules) => BrandRules): StoreFile => {
  const b = s.brands.find((x) => x.id === brand);
  return b ? saveRules(s, brand, change(rulesOf(b))) : s;
};

// The designer's own change.
export const setRules = (s: StoreFile, brand: BrandId, change: Rules): StoreFile =>
  edit(s, brand, (r) => ({
    ...r,
    set: withChange(r.set, change),
    ...(r.changed ? { changed: pick(r.changed, fieldsOf(r.changed).filter((f) => change[f] === undefined)) } : {}),
  }));

// `seen` is the proposal the designer answers. An AI app may have put another in its place since: then nothing changes.
const answer = (s: StoreFile, brand: BrandId, seen: Proposal, change: (r: Omit<BrandRules, "proposed">) => BrandRules): StoreFile => {
  const b = s.brands.find((x) => x.id === brand);
  if (!b) return s;
  const { proposed, ...rest } = rulesOf(b);
  return JSON.stringify(proposed) === JSON.stringify(seen) ? saveRules(s, brand, change(rest)) : s;
};

export const acceptProposal = (s: StoreFile, brand: BrandId, seen: Proposal): StoreFile =>
  answer(s, brand, seen, (r) => {
    const before = alters(r.set, seen.change).map((f) => [f, r.set[f] ?? (f === "sources" ? [] : "")]);
    return { ...r, set: withChange(r.set, seen.change), changed: Object.fromEntries(before) };
  });

export const declineProposal = (s: StoreFile, brand: BrandId, seen: Proposal): StoreFile => answer(s, brand, seen, (r) => ({ ...r, declined: seen.change }));

export const undoRules = (s: StoreFile, brand: BrandId): StoreFile => edit(s, brand, ({ changed, ...rest }) => (changed ? { ...rest, set: withChange(rest.set, changed) } : rest));

// `mine` and `theirs` both come from `base`: field by field, a value only one side changed is taken from that side, and
// where both changed it, mine stays. A rule goes together with what its last change replaced.
function joinRules(base: BrandRules, mine: BrandRules, theirs: BrandRules): BrandRules {
  const from = (f: RuleField): BrandRules => (same(mine.set[f], base.set[f]) && same(mine.changed?.[f], base.changed?.[f]) ? theirs : mine);
  const fields = (value: (f: RuleField) => Rules[RuleField]): Rules => Object.fromEntries(RULE_FIELDS.map((f) => [f, value(f)]).filter(([, v]) => v !== undefined));
  // A change that waits, or was refused, is only taken away on one side; one that is new on the other stays.
  const text = (x: unknown) => JSON.stringify(x);
  const waiting = (part: (r: BrandRules) => Rules | undefined): Rules =>
    fields((f) => {
      const [was, own, other] = [part(base)?.[f], part(mine)?.[f], part(theirs)?.[f]];
      return text(own) === text(was) ? other : (own ?? (text(other) === text(was) ? undefined : other));
    });
  const why = (text(mine.proposed) === text(base.proposed) ? undefined : mine.proposed?.why) ?? theirs.proposed?.why;
  return {
    set: fields((f) => from(f).set[f]),
    changed: fields((f) => from(f).changed?.[f]),
    proposed: { change: waiting((r) => r.proposed?.change), ...(why ? { why } : {}) },
    declined: waiting((r) => r.declined),
  };
}

// Takes one step back, from `after` to `before`, and leaves what came later as it is.
export const stepBack = (s: StoreFile, brand: BrandId, before: BrandRules, after: BrandRules): StoreFile => edit(s, brand, (now) => joinRules(after, now, before));

// The rules as an AI app left them in the file, taken into the window's.
export function mergeRules(base: Brand | undefined, local: Brand, disk: Brand): Brand {
  if (JSON.stringify(disk.rules) === JSON.stringify(base?.rules)) return local;
  const next = withRules(local, joinRules(base ? rulesOf(base) : { set: {} }, rulesOf(local), rulesOf(disk)));
  return JSON.stringify(next.rules) === JSON.stringify(local.rules) ? local : next;
}
