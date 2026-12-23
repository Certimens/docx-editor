/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/**
 * What the suggestions menu offers for a word the dictionary refused,
 * best first.
 *
 * nspell sorts its own list by edit weight and then alphabetically, and
 * the menu shows the first handful — so for "Mias" the writer was offered
 * "Fias", "Lias", "Miam"… and the word they meant, "Mais", seventh and out
 * of sight. It also never splits a word, so two words typed without their
 * space got no suggestion at all, and it cannot reach two letters swapped
 * one apart. The candidates below are the slips a keyboard actually makes;
 * they are tried first, each checked against the dictionary, and nspell's
 * own list follows untouched.
 *
 * Pure and dictionary-agnostic: everything goes through the two-method
 * `SpellLexicon` slice, so it is unit-testable without loading Hunspell.
 */

/** As much of a Hunspell engine as suggestion ranking needs. */
export interface SpellLexicon {
  correct(word: string): boolean;
  suggest(word: string): string[];
}

export interface RankSuggestionsOptions {
  /** BCP 47 tag of the dictionary's language — drives casing and grapheme rules. */
  language?: string;
  /**
   * One-letter words of the language (English "a", "I"; French "a", "à",
   * "y"). A split may only leave a single letter on one side when it is
   * one of these — otherwise every word would "split" after its first
   * letter. Compared lower-cased.
   */
  singleLetterWords?: readonly string[];
}

/** How far apart two swapped letters may be: adjacent, or one letter between them. */
const SWAP_REACH = 2;

/** At most this many splits are offered; a long word can be cut in more places than are useful. */
const MAX_SPLITS = 2;

const DEFAULT_SINGLE_LETTER_WORDS: readonly string[] = ['a', 'i'];

/** The letters of a word as a reader counts them: an accent typed as a combining mark is one. */
function lettersOf(word: string, language: string | undefined): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const segmenter = new Intl.Segmenter(language, { granularity: 'grapheme' });
      return Array.from(segmenter.segment(word), (part) => part.segment);
    } catch {
      // Unknown locale tag — fall through to code points.
    }
  }
  return Array.from(word);
}

/** The word with two of its letters exchanged, nearest pairs first. */
function swaps(letters: string[]): string[] {
  const out: string[] = [];
  for (let reach = 1; reach <= SWAP_REACH; reach += 1) {
    for (let i = 0; i + reach < letters.length; i += 1) {
      const a = letters[i];
      const b = letters[i + reach];
      if (a === b) continue;
      const swapped = [...letters];
      swapped[i] = b;
      swapped[i + reach] = a;
      out.push(swapped.join(''));
    }
  }
  return out;
}

/** The word cut in two, where both halves are words. */
function splits(
  letters: string[],
  lexicon: SpellLexicon,
  lower: (s: string) => string,
  singleLetterWords: ReadonlySet<string>
): string[] {
  const out: string[] = [];
  const tooShort = (part: string[]) => part.length < 2 && !singleLetterWords.has(lower(part[0]));
  for (let cut = 1; cut < letters.length && out.length < MAX_SPLITS; cut += 1) {
    const left = letters.slice(0, cut);
    const right = letters.slice(cut);
    if (tooShort(left) || tooShort(right)) continue;
    const leftWord = left.join('');
    const rightWord = right.join('');
    if (lexicon.correct(leftWord) && lexicon.correct(rightWord)) {
      out.push(`${leftWord} ${rightWord}`);
    }
  }
  return out;
}

/**
 * Suggestions for `word`, best first:
 *
 * 1. the same word capitalised, when only that form exists — a proper
 *    noun typed in lower case ("paris" → "Paris");
 * 2. two letters swapped, adjacent first ("teh" → "the") and then one
 *    apart ("condifential" → "confidential");
 * 3. two words run together ("ofthe" → "of the");
 * 4. the engine's own list, in the order it gave it.
 *
 * Duplicates are dropped whatever their case; the first one is kept.
 */
export function rankSuggestions(
  word: string,
  lexicon: SpellLexicon,
  options: RankSuggestionsOptions = {}
): string[] {
  const { language, singleLetterWords = DEFAULT_SINGLE_LETTER_WORDS } = options;
  const lower = (s: string) => {
    try {
      return s.toLocaleLowerCase(language);
    } catch {
      return s.toLowerCase();
    }
  };
  const upper = (s: string) => {
    try {
      return s.toLocaleUpperCase(language);
    } catch {
      return s.toUpperCase();
    }
  };

  const out: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: string) => {
    const key = lower(candidate);
    if (candidate === word || seen.has(key)) return;
    seen.add(key);
    out.push(candidate);
  };

  const letters = lettersOf(word, language);
  if (letters.length === 0) return out;

  const first = letters[0];
  const capitalised = upper(first) + letters.slice(1).join('');
  if (first !== upper(first) && lexicon.correct(capitalised)) add(capitalised);
  for (const candidate of swaps(letters)) if (lexicon.correct(candidate)) add(candidate);
  const singles = new Set(singleLetterWords.map(lower));
  for (const candidate of splits(letters, lexicon, lower, singles)) add(candidate);
  for (const candidate of lexicon.suggest(word)) add(candidate);
  return out;
}
