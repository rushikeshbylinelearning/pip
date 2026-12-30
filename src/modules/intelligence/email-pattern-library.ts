export type EmailPatternGroup =
  | "Simple"
  | "Basics"
  | "Backwards"
  | "Using Middle Name"
  | "Dashes"
  | "Underscores";

export type EmailPatternDef = {
  key: string;
  template: string;
  group: EmailPatternGroup;
};

/** Single source of truth — 46 Email Permutator templates. */
export const EMAIL_PATTERNS: EmailPatternDef[] = [
  { key: "first", template: "{fn}", group: "Simple" },
  { key: "last", template: "{ln}", group: "Simple" },
  { key: "firstlast", template: "{fn}{ln}", group: "Basics" },
  { key: "first.last", template: "{fn}.{ln}", group: "Basics" },
  { key: "flast", template: "{fi}{ln}", group: "Basics" },
  { key: "f.last", template: "{fi}.{ln}", group: "Basics" },
  { key: "firstl", template: "{fn}{li}", group: "Basics" },
  { key: "first.l", template: "{fn}.{li}", group: "Basics" },
  { key: "fl", template: "{fi}{li}", group: "Basics" },
  { key: "fi.li", template: "{fi}.{li}", group: "Basics" },
  { key: "lastfirst", template: "{ln}{fn}", group: "Backwards" },
  { key: "last.first", template: "{ln}.{fn}", group: "Backwards" },
  { key: "lastf", template: "{ln}{fi}", group: "Backwards" },
  { key: "last.f", template: "{ln}.{fi}", group: "Backwards" },
  { key: "lifn", template: "{li}{fn}", group: "Backwards" },
  { key: "li.fn", template: "{li}.{fn}", group: "Backwards" },
  { key: "lifi", template: "{li}{fi}", group: "Backwards" },
  { key: "li.fi", template: "{li}.{fi}", group: "Backwards" },
  { key: "fi_mi_ln", template: "{fi}{mi}{ln}", group: "Using Middle Name" },
  { key: "fi_mi.ln", template: "{fi}{mi}.{ln}", group: "Using Middle Name" },
  { key: "fn_mi_ln", template: "{fn}{mi}{ln}", group: "Using Middle Name" },
  { key: "fn.mi.ln", template: "{fn}.{mi}.{ln}", group: "Using Middle Name" },
  { key: "fn_mn_ln", template: "{fn}{mn}{ln}", group: "Using Middle Name" },
  { key: "fn.mn.ln", template: "{fn}.{mn}.{ln}", group: "Using Middle Name" },
  { key: "first-last", template: "{fn}-{ln}", group: "Dashes" },
  { key: "fi-ln", template: "{fi}-{ln}", group: "Dashes" },
  { key: "fn-li", template: "{fn}-{li}", group: "Dashes" },
  { key: "fi-li", template: "{fi}-{li}", group: "Dashes" },
  { key: "ln-fn", template: "{ln}-{fn}", group: "Dashes" },
  { key: "ln-fi", template: "{ln}-{fi}", group: "Dashes" },
  { key: "li-fn", template: "{li}-{fn}", group: "Dashes" },
  { key: "li-fi", template: "{li}-{fi}", group: "Dashes" },
  { key: "fi_mi-ln", template: "{fi}{mi}-{ln}", group: "Dashes" },
  { key: "fn-mi-ln", template: "{fn}-{mi}-{ln}", group: "Dashes" },
  { key: "fn-mn-ln", template: "{fn}-{mn}-{ln}", group: "Dashes" },
  { key: "first_last", template: "{fn}_{ln}", group: "Underscores" },
  { key: "fi_ln", template: "{fi}_{ln}", group: "Underscores" },
  { key: "fn_li", template: "{fn}_{li}", group: "Underscores" },
  { key: "fi_li", template: "{fi}_{li}", group: "Underscores" },
  { key: "ln_fn", template: "{ln}_{fn}", group: "Underscores" },
  { key: "ln_fi", template: "{ln}_{fi}", group: "Underscores" },
  { key: "li_fn", template: "{li}_{fn}", group: "Underscores" },
  { key: "li_fi", template: "{li}_{fi}", group: "Underscores" },
  { key: "fi_mi_ln_us", template: "{fi}{mi}_{ln}", group: "Underscores" },
  { key: "fn_mi_ln", template: "{fn}_{mi}_{ln}", group: "Underscores" },
  { key: "fn_us_mn_ln", template: "{fn}_{mn}_{ln}", group: "Underscores" },
];

export const LEGACY_PATTERN_KEY_TO_TEMPLATE: Record<string, string> = {
  "first.last": "{fn}.{ln}",
  flast: "{fi}{ln}",
  "f.last": "{fi}.{ln}",
  firstlast: "{fn}{ln}",
  first: "{fn}",
  last: "{ln}",
  firstl: "{fn}{li}",
  "first.l": "{fn}.{li}",
  lastfirst: "{ln}{fn}",
  "last.first": "{ln}.{fn}",
  lastf: "{ln}{fi}",
  "last.f": "{ln}.{fi}",
  first_last: "{fn}_{ln}",
  "first-last": "{fn}-{ln}",
  fl: "{fi}{li}",
};

export const PATTERN_KEYS = EMAIL_PATTERNS.map((p) => p.key);
export type PatternTemplate = (typeof PATTERN_KEYS)[number];

const KEY_BY_TEMPLATE = new Map(EMAIL_PATTERNS.map((p) => [p.template, p.key]));
const DEF_BY_KEY = new Map(EMAIL_PATTERNS.map((p) => [p.key, p]));
const DEF_BY_TEMPLATE = new Map(EMAIL_PATTERNS.map((p) => [p.template, p]));

export function patternTemplateForKey(key: string): string {
  return DEF_BY_KEY.get(key)?.template ?? LEGACY_PATTERN_KEY_TO_TEMPLATE[key] ?? key;
}

export function patternKeyForStored(value: string): string {
  if (DEF_BY_KEY.has(value)) return value;
  if (DEF_BY_TEMPLATE.has(value)) return DEF_BY_TEMPLATE.get(value)!.key;
  const fromLegacy = LEGACY_PATTERN_KEY_TO_TEMPLATE[value];
  if (fromLegacy) {
    return KEY_BY_TEMPLATE.get(fromLegacy) ?? value;
  }
  return value;
}

export function normalizeStoredPattern(value: string): string {
  if (value.includes("{")) return value;
  return patternTemplateForKey(value);
}

export function patternNeedsMiddle(template: string): boolean {
  return template.includes("{mi}") || template.includes("{mn}");
}

export const PATTERN_GROUPS = [
  "All",
  "Simple",
  "Basics",
  "Backwards",
  "Using Middle Name",
  "Dashes",
  "Underscores",
] as const;