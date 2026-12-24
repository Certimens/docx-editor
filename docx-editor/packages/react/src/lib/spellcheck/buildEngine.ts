/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/**
 * Build an nspell engine without freezing the page.
 *
 * `nspell(aff, dic)` expands every dictionary entry through its affix
 * rules, synchronously, before it returns. For English that is some
 * 90 ms; for a language that inflects — the French dictionary lists
 * 84,000 entries that expand to three million forms — it is three to
 * four seconds during which the tab neither paints nor takes a
 * keystroke. Parsing the .aff file is not the cost (about 10 ms for
 * French): the expansion is.
 *
 * The engine is therefore created from the .aff alone and fed the .dic a
 * few lines at a time through `engine.dictionary()`, handing the thread
 * back whenever a slice of work has used its budget. The total work is
 * the same; no single task is long enough to be felt.
 *
 * The result is the engine `nspell(aff, dic)` would have built: entries
 * are added in file order, and COMPOUNDRULE expressions — which
 * `dictionary()` compiles on each call, and can only compile once — are
 * held back until every entry is in.
 */

import type NSpell from 'nspell';
import type { SpellDictionary } from './service';

/** The nspell factory, as its module exports it. */
export type CreateEngine = (aff: string, dic?: string) => NSpell;

export interface BuildEngineOptions {
  /**
   * Milliseconds of work after which the thread is handed back. The
   * default leaves most of a 16 ms frame to the page.
   */
  sliceMs?: number;
  /** Dictionary lines fed per `engine.dictionary()` call. */
  linesPerStep?: number;
  /**
   * Asked after every pause: `false` abandons the build (the host moved
   * to another language while this one was being read) and the promise
   * rejects with `spellcheck-reconfigured`.
   */
  isCurrent?: () => boolean;
  /** Hands the thread back; resolves when work may resume. */
  yieldToMain?: () => Promise<void>;
  /** Clock, in milliseconds. */
  now?: () => number;
}

const DEFAULT_SLICE_MS = 6;
const DEFAULT_LINES_PER_STEP = 32;

/** The part of an nspell instance `dictionary()` rewrites on every call. */
interface CompoundRuleHolder {
  compoundRules?: unknown;
}

interface BackgroundScheduler {
  postTask?: (callback: () => void, options?: { priority?: string }) => Promise<unknown>;
}

/**
 * Hand the thread back until the page has nothing more urgent to do.
 *
 * `scheduler.postTask` at background priority lets input, rendering and
 * the editor's own tasks run first. Elsewhere a MessageChannel message:
 * a macrotask like `setTimeout(0)`, without the 4 ms clamp nested timers
 * get, nor the one-second throttle a background tab applies to them.
 */
export function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: BackgroundScheduler }).scheduler;
  if (scheduler && typeof scheduler.postTask === 'function') {
    return scheduler
      .postTask(() => {}, { priority: 'background' })
      .then(
        () => undefined,
        () => undefined
      );
  }
  if (typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Build the engine for `dictionary`, pausing so that no stretch of work
 * exceeds `sliceMs` by more than one step.
 */
export async function buildEngine(
  createEngine: CreateEngine,
  dictionary: SpellDictionary,
  options: BuildEngineOptions = {}
): Promise<NSpell> {
  const {
    sliceMs = DEFAULT_SLICE_MS,
    linesPerStep = DEFAULT_LINES_PER_STEP,
    isCurrent = () => true,
    yieldToMain: pause = yieldToMain,
    now = () => performance.now(),
  } = options;
  const { aff, dic } = dictionary;

  const engine = createEngine(aff);
  const holder = engine as unknown as CompoundRuleHolder;
  if (!Array.isArray(holder.compoundRules)) {
    // Not the engine layout this was written against: build it in one go
    // rather than guess at its internals.
    return createEngine(aff, dic);
  }

  // `dictionary()` replaces each COMPOUNDRULE source with its compiled
  // expression, built from the entries seen so far; a second call would
  // compile the compiled. Keep the sources aside and give them back for
  // one last call, once every entry is in.
  const compoundRules = holder.compoundRules as unknown[];
  holder.compoundRules = [];

  // The first line of a .dic is its entry count, which nspell skips.
  let position = dic.indexOf('\n') + 1;
  let sliceStart = now();
  while (position > 0 && position < dic.length) {
    let end = position;
    for (let line = 0; line < linesPerStep; line++) {
      const next = dic.indexOf('\n', end);
      if (next === -1) {
        end = dic.length;
        break;
      }
      end = next + 1;
    }
    // The leading newline stands for the count line nspell skips.
    engine.dictionary('\n' + dic.slice(position, end));
    position = end;

    if (position < dic.length && now() - sliceStart >= sliceMs) {
      await pause();
      if (!isCurrent()) throw new Error('spellcheck-reconfigured');
      sliceStart = now();
    }
  }

  holder.compoundRules = compoundRules;
  engine.dictionary('');
  return engine;
}
