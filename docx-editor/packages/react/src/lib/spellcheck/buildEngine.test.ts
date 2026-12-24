/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

import { describe, test, expect } from 'bun:test';
import createEngine from 'nspell';
import english from 'dictionary-en';
import { buildEngine, yieldToMain } from './buildEngine';

// Suffixes, a prefix that combines with them, a compound rule and a
// comment line: every path of nspell's dictionary reader.
const AFF = [
  'SET UTF-8',
  'TRY esianrtolcdugmphbyfvkwz',
  'COMPOUNDMIN 1',
  'COMPOUNDRULE 2',
  'COMPOUNDRULE n*1t',
  'COMPOUNDRULE n*mp',
  'PFX A Y 1',
  'PFX A 0 re .',
  'SFX S Y 2',
  'SFX S 0 s [^sy]',
  'SFX S y ies y',
  'SFX D Y 1',
  'SFX D 0 ed [^e]',
  '',
].join('\n');
const DIC = [
  '12',
  'walk/ASD',
  'party/S',
  'play/ASD',
  '\ta comment line',
  'étude/S',
  'deadline',
  '0/nm',
  '1/n1',
  '2/nm',
  '3/np',
  'st/tx',
  'nd/tp',
  'walk/S',
  '',
].join('\n');

/** What an engine knows: every form, and the compiled compound rules. */
function contents(engine: ReturnType<typeof createEngine>) {
  const { data, compoundRules } = engine as unknown as {
    data: Record<string, string[]>;
    compoundRules: RegExp[];
  };
  return {
    forms: Object.fromEntries(Object.entries(data).map(([word, flags]) => [word, [...flags]])),
    compoundRules: compoundRules.map(String),
  };
}

describe('buildEngine', () => {
  test('builds the engine nspell builds in one go', async () => {
    const whole = createEngine(AFF, DIC);
    for (const linesPerStep of [1, 2, 5, 1000]) {
      const sliced = await buildEngine(createEngine, { aff: AFF, dic: DIC }, { linesPerStep });
      expect(contents(sliced)).toEqual(contents(whole));
    }
  });

  test('compiles compound rules once every entry is in', async () => {
    // One line per step: the rule's second digit arrives several steps
    // after its first, and a rule compiled early would not know it.
    const engine = await buildEngine(createEngine, { aff: AFF, dic: DIC }, { linesPerStep: 1 });
    expect(engine.correct('1st')).toBe(true);
    expect(engine.correct('2nd')).toBe(true);
    expect(engine.correct('walked')).toBe(true);
    expect(engine.correct('rewalks')).toBe(true);
    expect(engine.correct('parties')).toBe(true);
    // A rule compiled twice matches everything; this must still be wrong.
    expect(engine.correct('wlak')).toBe(false);
    expect(engine.correct('comment')).toBe(false);
  });

  test('builds a real dictionary identically', async () => {
    const dictionary = {
      aff: Buffer.from(english.aff).toString('utf8'),
      dic: Buffer.from(english.dic).toString('utf8'),
    };
    const whole = createEngine(dictionary.aff, dictionary.dic);
    const sliced = await buildEngine(createEngine, dictionary);
    expect(contents(sliced)).toEqual(contents(whole));
    expect(sliced.correct('colour')).toBe(whole.correct('colour'));
    expect(sliced.correct('walked')).toBe(true);
    expect(sliced.correct('wlaked')).toBe(false);
  });

  test('hands the thread back whenever a slice has used its budget', async () => {
    // A clock that advances 4 ms per reading: with a 6 ms budget and one
    // line per step, every second step ends a slice.
    let clock = 0;
    let pauses = 0;
    const engine = await buildEngine(
      createEngine,
      { aff: AFF, dic: DIC },
      {
        linesPerStep: 1,
        sliceMs: 6,
        now: () => (clock += 4),
        yieldToMain: async () => {
          pauses++;
        },
      }
    );
    expect(pauses).toBeGreaterThanOrEqual(4);
    expect(engine.correct('walked')).toBe(true);
  });

  test('does not pause when the whole dictionary fits in one slice', async () => {
    let pauses = 0;
    await buildEngine(
      createEngine,
      { aff: AFF, dic: DIC },
      {
        now: () => 0,
        yieldToMain: async () => {
          pauses++;
        },
      }
    );
    expect(pauses).toBe(0);
  });

  test('abandons the build when it is no longer wanted', async () => {
    let current = true;
    let clock = 0;
    const build = buildEngine(
      createEngine,
      { aff: AFF, dic: DIC },
      {
        linesPerStep: 1,
        sliceMs: 1,
        now: () => (clock += 5),
        isCurrent: () => current,
        yieldToMain: async () => {
          current = false;
        },
      }
    );
    await expect(build).rejects.toThrow('spellcheck-reconfigured');
  });

  test('accepts a dictionary with no entries, or no trailing newline', async () => {
    const empty = await buildEngine(createEngine, { aff: AFF, dic: '0\n' });
    expect(empty.correct('walk')).toBe(false);
    const countOnly = await buildEngine(createEngine, { aff: AFF, dic: '0' });
    expect(countOnly.correct('walk')).toBe(false);
    const unterminated = await buildEngine(createEngine, { aff: AFF, dic: '1\nwalk/S' });
    expect(unterminated.correct('walks')).toBe(true);
    expect(contents(unterminated)).toEqual(contents(createEngine(AFF, '1\nwalk/S')));
  });
});

describe('yieldToMain', () => {
  test('resolves on a later task', async () => {
    let later = false;
    setTimeout(() => {
      later = true;
    }, 0);
    const order: string[] = [];
    const pause = yieldToMain().then(() => order.push('resumed'));
    order.push('synchronous');
    await pause;
    expect(order).toEqual(['synchronous', 'resumed']);
    // Not a microtask: other queued work is not starved while waiting.
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(later).toBe(true);
  });
});
