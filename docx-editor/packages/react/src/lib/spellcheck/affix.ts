/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/**
 * Helpers for the Hunspell `.aff` a host hands to the spell-checker.
 *
 * nspell builds its suggestions from four sources: the `REP` table of the
 * `.aff`, the keyboard map, character-level edits drawn from the
 * dictionary's own alphabet (`TRY`), and case. A correction none of them
 * can produce is a correction the menu never offers — and the usual way
 * to teach a dictionary one is a `REP` row. `addReplacementRules` writes
 * rows into an `.aff` the host has already loaded as text, so no file on
 * disk has to be patched.
 */

/** One `REP <from> <to>` row: a substring and what to try in its place. */
export type ReplacementRule = readonly [from: string, to: string];

// The table's header. nspell reads `REP <n>` and then takes the next n
// lines as the table — so a row appended anywhere else is parsed as
// another header and silently dropped. Rows go inside the block and the
// count goes up by as many.
const REP_HEADER = /^REP\s+(\d+)\s*$/;

function repLine([from, to]: ReplacementRule): string {
  return `REP ${from} ${to}`;
}

/**
 * The `.aff` with `rules` in its `REP` table.
 *
 * Idempotent — a row already in the table is not written twice — and
 * total: an `.aff` that declares no `REP` table gets one, appended at the
 * end of the file. Rows must not contain whitespace (Hunspell's own
 * constraint; use `_` for a space as Hunspell does).
 *
 * Note that nspell applies a `REP` row as a plain substring replacement
 * at every occurrence; Hunspell's `^` / `$` anchors are not understood.
 */
export function addReplacementRules(aff: string, rules: readonly ReplacementRule[]): string {
  const eol = aff.includes('\r\n') ? '\r\n' : '\n';
  const lines = aff.split(/\r?\n/);
  const header = lines.findIndex((line) => REP_HEADER.test(line));

  if (header < 0) {
    const fresh = [...new Set(rules.map(repLine))];
    if (fresh.length === 0) return aff;
    const body = [`REP ${fresh.length}`, ...fresh].join(eol);
    return aff.endsWith('\n') ? `${aff}${body}${eol}` : `${aff}${eol}${body}${eol}`;
  }

  const count = Number(REP_HEADER.exec(lines[header])![1]);
  const table = new Set(lines.slice(header + 1, header + 1 + count).map((line) => line.trim()));
  const added: string[] = [];
  for (const rule of rules) {
    const line = repLine(rule);
    if (table.has(line)) continue;
    table.add(line);
    added.push(line);
  }
  if (added.length === 0) return aff;

  const patched = [...lines];
  patched[header] = `REP ${count + added.length}`;
  patched.splice(header + 1, 0, ...added);
  return patched.join(eol);
}

// ---------------------------------------------------------------------------
// French elision
// ---------------------------------------------------------------------------

/**
 * The elidable forms of French, lower case: `l’`, `d’`, `j’`, `qu’`…
 *
 * `qu` covers `quil`, `quon`, `quun`; the long forms after it are the
 * ones whose elision `qu` alone cannot reach, because the apostrophe
 * falls after their own `qu`.
 */
const FRENCH_ELIDABLE = [
  'l',
  'd',
  'j',
  'm',
  't',
  's',
  'n',
  'c',
  'qu',
  'jusqu',
  'lorsqu',
  'puisqu',
  'quoiqu',
  'quelqu',
] as const;

/**
 * Frequent elisions, spelled out. They do two jobs: reach what a prefix
 * row cannot (`cetait` is a missing apostrophe *and* a missing accent,
 * and nspell applies one `REP` row per candidate), and lift the rank of
 * what it does reach — nspell weights a candidate by how many edits land
 * on it, and the menu shows only the first few.
 */
const FRENCH_FREQUENT: readonly ReplacementRule[] = [
  ['cetait', 'c’était'],
  ['jusqua', 'jusqu’à'],
  ['jai', 'j’ai'],
  ['nai', 'n’ai'],
  ['ny', 'n’y'],
  ['dun', 'd’un'],
  ['davoir', 'd’avoir'],
  ['dailleurs', 'd’ailleurs'],
  ['quil', 'qu’il'],
  ['quon', 'qu’on'],
  ['sagit', 's’agit'],
  ['lon', 'l’on'],
  ['lidée', 'l’idée'],
  ['lété', 'l’été'],
  ['taime', 't’aime'],
];

function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function withCapitalised(rules: readonly ReplacementRule[]): ReplacementRule[] {
  // `REP` matching is case-sensitive, and a sentence starts with a capital.
  return [...rules, ...rules.map(([from, to]) => [capitalise(from), capitalise(to)] as const)];
}

/**
 * `REP` rows that let a French dictionary suggest the apostrophe of an
 * elision: "létude" → "l’étude", "daccord" → "d’accord", "cest" → "c’est".
 *
 * Stock French dictionaries (Dicollecte / `dictionary-fr`) carry a `REP`
 * table of accents and homophones and no elision at all, and an inserted
 * character is only ever tried from the dictionary's `TRY` alphabet, which
 * does not contain the apostrophe. So the correction a French writer
 * needs most often was the one that could never be offered — the engine
 * dropped the article and suggested the bare noun instead.
 *
 * The apostrophe written is the typographic one (U+2019); French
 * dictionaries fold it to `'` through `ICONV` before lookup.
 *
 * ```ts
 * loadDictionary: async () => {
 *   const { aff, dic } = await fetchFrench();
 *   return { aff: addReplacementRules(aff, FRENCH_ELISION_RULES), dic };
 * }
 * ```
 */
export const FRENCH_ELISION_RULES: readonly ReplacementRule[] = [
  ...withCapitalised(FRENCH_ELIDABLE.map((form) => [form, `${form}’`] as const)),
  ...withCapitalised(FRENCH_FREQUENT),
];
