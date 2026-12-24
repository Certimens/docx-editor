/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/**
 * The questions the spell-checker asks of its dictionaries, in one place
 * so the answer is the same wherever the engines live — on the page's own
 * thread or in the worker (`spell.worker.ts`).
 */

import type NSpell from 'nspell';
import { rankSuggestions } from './suggest';
import type { RankSuggestionsOptions } from './suggest';

export class Lexicons {
  /** The dictionary of the configured language. */
  main: NSpell | null = null;
  /** The dictionaries of the other accepted languages, as they arrive. */
  accepted: NSpell[] = [];

  /** True when no loaded dictionary knows the word. False until one is loaded. */
  misspelled(word: string): boolean {
    const spell = this.main;
    if (!spell) return false;
    // Hunspell is case-sensitive by default; common proper nouns are
    // capitalised in the dict, but a user typing them lowercase would
    // see them flagged. Try both cases before giving up.
    if (spell.correct(word)) return false;
    const lower = word.toLowerCase();
    if (lower !== word && spell.correct(lower)) return false;
    // A word another accepted language knows is not a mistake.
    for (const other of this.accepted) if (other.correct(word)) return false;
    return true;
  }

  /** Up to `limit` corrections from the main dictionary, best first. */
  suggest(word: string, limit: number, options: RankSuggestionsOptions): string[] {
    if (!this.main) return [];
    return rankSuggestions(word, this.main, options).slice(0, limit);
  }
}
