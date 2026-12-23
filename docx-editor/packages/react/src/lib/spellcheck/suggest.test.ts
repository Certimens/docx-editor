/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

import { describe, test, expect } from 'bun:test';
import { rankSuggestions, type SpellLexicon } from './suggest';

/** A lexicon that knows a fixed list of words and suggests a fixed list. */
function lexicon(words: string[], suggestions: Record<string, string[]> = {}): SpellLexicon {
  const known = new Set(words);
  return {
    correct: (word) => known.has(word),
    suggest: (word) => suggestions[word] ?? [],
  };
}

describe('rankSuggestions', () => {
  test('offers the capitalised form of a proper noun first', () => {
    const lex = lexicon(['Paris', 'pari'], { paris: ['pari', 'parsi'] });
    expect(rankSuggestions('paris', lex)).toEqual(['Paris', 'pari', 'parsi']);
  });

  test('does not offer a capitalised form to a word that already has one', () => {
    const lex = lexicon(['Paris']);
    expect(rankSuggestions('Pariss', lex)).toEqual([]);
  });

  test('puts an adjacent transposition ahead of the engine’s alphabetical list', () => {
    const lex = lexicon(['Mais'], { Mias: ['Fias', 'Lias', 'Miam', 'Mais'] });
    expect(rankSuggestions('Mias', lex)).toEqual(['Mais', 'Fias', 'Lias', 'Miam']);
  });

  test('reaches two letters swapped one apart', () => {
    const lex = lexicon(['confidential']);
    expect(rankSuggestions('condifential', lex)).toEqual(['confidential']);
  });

  test('splits two words typed without their space', () => {
    const lex = lexicon(['of', 'the', 'oft', 'he']);
    expect(rankSuggestions('ofthe', lex)).toEqual(['of the', 'oft he']);
  });

  test('offers at most two splits', () => {
    const lex = lexicon(['ab', 'cdef', 'abc', 'def', 'abcd', 'ef']);
    expect(rankSuggestions('abcdef', lex)).toEqual(['ab cdef', 'abc def']);
  });

  test('leaves a single letter on one side only when it is a word of the language', () => {
    const lex = lexicon(['a', 'x', 'lot', 'ray']);
    expect(rankSuggestions('alot', lex)).toEqual(['a lot']);
    // "x" is in the lexicon (most dictionaries list every letter) but is
    // not a one-letter *word*, so "xray" is not split after it.
    expect(rankSuggestions('xray', lex)).toEqual([]);
  });

  test('takes the one-letter words of another language from the options', () => {
    const lex = lexicon(['y', 'a', 'va', 'il']);
    const french = { language: 'fr', singleLetterWords: ['a', 'à', 'y'] };
    expect(rankSuggestions('yva', lex, french)).toEqual(['y va']);
    expect(rankSuggestions('yva', lex)).toEqual([]);
  });

  test('drops duplicates whatever their case and never offers the word itself', () => {
    const lex = lexicon(['Tset', 'test'], { tset: ['test', 'Test', 'tset', 'TEST'] });
    expect(rankSuggestions('tset', lex)).toEqual(['Tset', 'test']);
  });

  test('counts a letter with a combining accent as one letter', () => {
    // "e" + U+0301 is one grapheme: swapping must move the accent with it.
    const decomposed = 'te\u0301';
    const lex = lexicon(['e\u0301t']);
    expect(rankSuggestions(decomposed, lex)).toEqual(['e\u0301t']);
  });

  test('returns nothing for an empty word', () => {
    expect(rankSuggestions('', lexicon([]))).toEqual([]);
  });
});
