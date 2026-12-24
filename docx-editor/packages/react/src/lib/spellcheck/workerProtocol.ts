/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/**
 * What the page and the spell-check worker say to each other. Every
 * request carries an `id` and gets exactly one reply with the same `id`.
 */

import type { RankSuggestionsOptions } from './suggest';

export type SpellWorkerRequest =
  /** Replace every loaded dictionary with this one. */
  | { id: number; type: 'load'; aff: string; dic: string }
  /** Add the dictionary of another accepted language. */
  | { id: number; type: 'accept'; aff: string; dic: string }
  /** Which of these words does no loaded dictionary know? */
  | { id: number; type: 'check'; words: string[] }
  | { id: number; type: 'suggest'; word: string; limit: number; options: RankSuggestionsOptions };

export type SpellWorkerReply =
  | { id: number; ok: true; type: 'load' | 'accept' }
  /** `misspelled[i]` answers `words[i]` of the request. */
  | { id: number; ok: true; type: 'check'; misspelled: boolean[] }
  | { id: number; ok: true; type: 'suggest'; suggestions: string[] }
  | { id: number; ok: false; error: string };

/** The part of a `Worker` the spell-check client uses. */
export interface SpellWorkerLike {
  postMessage(message: SpellWorkerRequest): void;
  addEventListener(type: 'message', listener: (event: { data: SpellWorkerReply }) => void): void;
  addEventListener(type: 'error' | 'messageerror', listener: (event: unknown) => void): void;
  terminate(): void;
}
