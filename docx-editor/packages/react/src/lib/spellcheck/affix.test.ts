/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

import { describe, test, expect } from 'bun:test';
import nspell from 'nspell';
import { addReplacementRules, FRENCH_ELISION_RULES } from './affix';

const AFF = [
  'SET UTF-8',
  'TRY esianrtolcdugmphbyfvkwz',
  'REP 2',
  'REP a â',
  'REP ê e',
  'KEY azerty',
];

/** The `REP` block as nspell parses it: the count on the header, then that many rows. */
function replacementTable(aff: string): string[] {
  const lines = aff.split('\n');
  const header = lines.findIndex((line) => /^REP\s+\d+\s*$/.test(line));
  const count = Number(/^REP\s+(\d+)/.exec(lines[header])![1]);
  return lines.slice(header + 1, header + 1 + count);
}

describe('addReplacementRules', () => {
  test('writes the rows inside the table and raises its count', () => {
    const out = addReplacementRules(AFF.join('\n'), [
      ['l', 'l’'],
      ['d', 'd’'],
    ]);
    expect(replacementTable(out)).toEqual(['REP l l’', 'REP d d’', 'REP a â', 'REP ê e']);
    // What followed the table still follows it.
    expect(out.split('\n').at(-1)).toBe('KEY azerty');
  });

  test('is idempotent', () => {
    const rules = [['l', 'l’']] as const;
    const once = addReplacementRules(AFF.join('\n'), rules);
    expect(addReplacementRules(once, rules)).toBe(once);
  });

  test('does not write the same row twice within one call', () => {
    const out = addReplacementRules(AFF.join('\n'), [
      ['l', 'l’'],
      ['l', 'l’'],
    ]);
    expect(replacementTable(out)).toHaveLength(3);
  });

  test('creates the table when the .aff has none', () => {
    const out = addReplacementRules('SET UTF-8\nTRY abc\n', [['l', 'l’']]);
    expect(out).toBe('SET UTF-8\nTRY abc\nREP 1\nREP l l’\n');
  });

  test('returns the .aff untouched when there is nothing to add', () => {
    const aff = AFF.join('\n');
    expect(addReplacementRules(aff, [])).toBe(aff);
    expect(addReplacementRules(aff, [['a', 'â']])).toBe(aff);
  });

  test('keeps CRLF line endings', () => {
    const out = addReplacementRules(AFF.join('\r\n'), [['l', 'l’']]);
    expect(out.split('\r\n')).toHaveLength(AFF.length + 1);
    expect(out).not.toMatch(/[^\r]\n/);
  });
});

describe('FRENCH_ELISION_RULES', () => {
  test('carries each rule in lower case and capitalised, with a typographic apostrophe', () => {
    const rules = FRENCH_ELISION_RULES.map(([from, to]) => `${from}>${to}`);
    expect(rules).toContain('l>l’');
    expect(rules).toContain('L>L’');
    expect(rules).toContain('lorsqu>lorsqu’');
    expect(rules).toContain('cetait>c’était');
    expect(rules).toContain('Cetait>C’était');
    expect(new Set(rules).size).toBe(rules.length);
    for (const [from, to] of FRENCH_ELISION_RULES) {
      expect(from).not.toMatch(/\s/);
      expect(to).not.toMatch(/\s/);
    }
  });

  test('lets the engine suggest the elided form it could not reach before', () => {
    // A French dictionary in miniature: the apostrophe is not in TRY, and
    // ICONV folds the typographic one to the ASCII one the words use.
    const aff = [
      'SET UTF-8',
      'TRY esianrtolcdugmphbéèà',
      'ICONV 1',
      "ICONV ’ '",
      'REP 1',
      'REP a â',
    ];
    const dic = ['4', "l'étude", 'étude', "d'accord", 'accord'].join('\n');

    const plain = nspell(aff.join('\n'), dic);
    expect(plain.suggest('létude')).not.toContain('l’étude');

    const taught = nspell(addReplacementRules(aff.join('\n'), FRENCH_ELISION_RULES), dic);
    expect(taught.suggest('létude')).toContain('l’étude');
    expect(taught.suggest('daccord')).toContain('d’accord');
  });
});
