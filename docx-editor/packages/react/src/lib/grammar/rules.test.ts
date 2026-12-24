/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

import { describe, test, expect } from 'bun:test';
import { checkText, setGrammarMessageFormatter } from './rules';
import en from '../../../i18n/en.json';
import fr from '../../../i18n/fr.json';

/** Convenience: the substrings the engine flagged, in order. */
function flagged(text: string): string[] {
  return checkText(text).map((m) => text.slice(m.start, m.end));
}
function fixes(text: string): string[] {
  return checkText(text).flatMap((m) => m.replacements);
}

describe('grammar rules — precision (no false positives)', () => {
  test('clean sentence yields nothing', () => {
    expect(checkText('The quick brown fox jumps over the lazy dog.')).toEqual([]);
  });
  test('"a university" is NOT flagged (consonant sound)', () => {
    expect(checkText('She attends a university downtown.')).toEqual([]);
  });
  test('"an hour" is NOT flagged (silent h)', () => {
    expect(checkText('We waited an hour.')).toEqual([]);
  });
  test('"i.e." does not trip the lone-i rule', () => {
    expect(checkText('Use a delimiter, i.e. a comma.')).toEqual([]);
  });
  test('"that that" is allowed', () => {
    expect(checkText('I think that that approach works.')).toEqual([]);
  });
});

describe('grammar rules — catches', () => {
  test('a → an before a vowel', () => {
    expect(flagged('I ate a apple.')).toContain('a');
    expect(fixes('I ate a apple.')).toContain('an');
  });
  test('an → a before a consonant', () => {
    expect(fixes('It was an dog.')).toContain('a');
  });
  test('preserves article case', () => {
    expect(fixes('A apple a day.')).toContain('An');
  });
  test('doubled word', () => {
    expect(flagged('This is the the end.')).toContain('the the');
    expect(fixes('This is the the end.')).toContain('the');
  });
  test('lone lowercase i → I', () => {
    expect(fixes('Yesterday i went home.')).toContain('I');
  });
  test('could of → could have', () => {
    expect(fixes('You could of told me.')).toContain('could have');
  });
  test('space before punctuation', () => {
    const out = checkText('Wait , what ?');
    expect(out.length).toBeGreaterThanOrEqual(2);
    expect(fixes('Wait , what ?')).toContain(',');
  });
});

describe('grammar messages — translation', () => {
  test('are English until a formatter is supplied, and again after null', () => {
    expect(checkText('This is a apple.')[0].message).toBe(
      'Use “an” before a word that starts with a vowel sound.'
    );
    setGrammarMessageFormatter((id, values) => `${id}:${JSON.stringify(values ?? {})}`);
    try {
      expect(checkText('This is a apple.')[0].message).toBe('useAn:{}');
      expect(checkText('It is an banana.')[0].message).toBe('useA:{}');
      expect(checkText('the the cat')[0].message).toBe('repeatedWord:{"word":"the"}');
      expect(checkText('then i left')[0].message).toBe('capitalI:{}');
      expect(checkText('I could of gone')[0].message).toBe(
        'didYouMean:{"suggestion":"could have"}'
      );
      expect(checkText('Wait , what')[0].message).toBe('spaceBeforePunctuation:{}');
    } finally {
      setGrammarMessageFormatter(null);
    }
    expect(checkText('the the cat')[0].message).toBe('Repeated word “the”.');
  });

  test('every message id has an English and a French sentence in the locale files', () => {
    for (const id of [
      'useAn',
      'useA',
      'repeatedWord',
      'capitalI',
      'didYouMean',
      'spaceBeforePunctuation',
    ] as const) {
      expect(typeof en.grammar.rules[id]).toBe('string');
      expect(typeof fr.grammar.rules[id]).toBe('string');
    }
  });
});
