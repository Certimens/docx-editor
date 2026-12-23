/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

import { afterEach, beforeEach, describe, test, expect } from 'bun:test';
import {
  addWordToDictionary,
  clearUserDictionary,
  configureSpellCheck,
  getSpellVersion,
  isMisspelled,
  loadSpellChecker,
  onSpellDictionaryLoaded,
  resetSpellCheckerForTests,
  setSpellAssetUrls,
  setSpellEnabled,
  suggestionsFor,
  type SpellDictionary,
} from './service';

const AFF = 'SET UTF-8\nTRY esianrtolcdugmphbyfvkwz\n';
const DICTIONARIES: Record<string, SpellDictionary> = {
  en: { aff: AFF, dic: '4\nthe\nof\ndeadline\nfeedback\n' },
  fr: { aff: AFF, dic: '3\nmais\nétude\nle\n' },
};

/** A loader that records what it was asked for. */
function recordingLoader() {
  const calls: string[] = [];
  const loadDictionary = async (language: string) => {
    calls.push(language);
    const dictionary = DICTIONARIES[language];
    if (!dictionary) throw new Error(`no dictionary for ${language}`);
    return dictionary;
  };
  return { calls, loadDictionary };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => resetSpellCheckerForTests());
afterEach(() => resetSpellCheckerForTests());

describe('configureSpellCheck', () => {
  test('loads nothing until the checker is asked for', async () => {
    const { calls, loadDictionary } = recordingLoader();
    configureSpellCheck({ language: 'en', loadDictionary });
    await settle();
    expect(calls).toEqual([]);

    await loadSpellChecker();
    expect(calls).toEqual(['en']);
  });

  test('loads a dictionary once, however often it is asked for', async () => {
    const { calls, loadDictionary } = recordingLoader();
    configureSpellCheck({ language: 'en', loadDictionary });
    await Promise.all([loadSpellChecker(), loadSpellChecker()]);
    await loadSpellChecker();
    // Same configuration again: not a reason to load it again either.
    configureSpellCheck({ language: 'en', loadDictionary });
    await loadSpellChecker();
    expect(calls).toEqual(['en']);
  });

  test('rejects when no dictionary has been configured', async () => {
    await expect(loadSpellChecker()).rejects.toThrow(/not configured/);
  });

  test('flags words against the configured language', async () => {
    const { loadDictionary } = recordingLoader();
    configureSpellCheck({ language: 'fr', loadDictionary });
    await loadSpellChecker();
    setSpellEnabled(true);
    expect(isMisspelled('étude')).toBe(false);
    expect(isMisspelled('deadline')).toBe(true);
  });

  test('accepts the words of the other languages once they have arrived', async () => {
    const { calls, loadDictionary } = recordingLoader();
    configureSpellCheck({ language: 'fr', loadDictionary, alsoAccept: ['en', 'fr'] });
    let arrived = 0;
    const off = onSpellDictionaryLoaded(() => arrived++);
    await loadSpellChecker();
    setSpellEnabled(true);
    await settle();
    off();

    // The main language is not loaded a second time as an "also".
    expect(calls).toEqual(['fr', 'en']);
    expect(arrived).toBe(1);
    expect(isMisspelled('deadline')).toBe(false);
    expect(isMisspelled('dedline')).toBe(true);
  });

  test('stays strict when another language cannot be loaded', async () => {
    const { loadDictionary } = recordingLoader();
    configureSpellCheck({ language: 'fr', loadDictionary, alsoAccept: ['xx'] });
    await loadSpellChecker();
    setSpellEnabled(true);
    await settle();
    expect(isMisspelled('étude')).toBe(false);
    expect(isMisspelled('deadline')).toBe(true);
  });

  test('swaps the dictionary when the language changes while switched on', async () => {
    const { calls, loadDictionary } = recordingLoader();
    configureSpellCheck({ language: 'en', loadDictionary });
    await loadSpellChecker();
    setSpellEnabled(true);
    expect(isMisspelled('étude')).toBe(true);

    const before = getSpellVersion();
    configureSpellCheck({ language: 'fr', loadDictionary });
    // In flight: nothing is flagged rather than flagged against the old language.
    expect(isMisspelled('étude')).toBe(false);
    expect(isMisspelled('the')).toBe(false);
    await settle();

    expect(calls).toEqual(['en', 'fr']);
    expect(getSpellVersion()).toBeGreaterThan(before);
    expect(isMisspelled('étude')).toBe(false);
    expect(isMisspelled('the')).toBe(true);
  });

  test('does not load the new language while switched off', async () => {
    const { calls, loadDictionary } = recordingLoader();
    configureSpellCheck({ language: 'en', loadDictionary });
    configureSpellCheck({ language: 'fr', loadDictionary });
    await settle();
    expect(calls).toEqual([]);
  });

  test('discards a load that finishes after the host moved to another language', async () => {
    let release: (d: SpellDictionary) => void = () => {};
    const slow = new Promise<SpellDictionary>((resolve) => (release = resolve));
    const loadDictionary = (language: string) =>
      language === 'en' ? slow : Promise.resolve(DICTIONARIES.fr);
    configureSpellCheck({ language: 'en', loadDictionary });
    const stale = loadSpellChecker();
    configureSpellCheck({ language: 'fr', loadDictionary });
    await loadSpellChecker();
    release(DICTIONARIES.en);
    await expect(stale).rejects.toThrow();

    setSpellEnabled(true);
    expect(isMisspelled('étude')).toBe(false);
    expect(isMisspelled('the')).toBe(true);
  });

  test('tries again after a failed load', async () => {
    let attempts = 0;
    const loadDictionary = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline');
      return DICTIONARIES.en;
    };
    configureSpellCheck({ language: 'en', loadDictionary });
    await expect(loadSpellChecker()).rejects.toThrow('offline');
    await loadSpellChecker();
    expect(attempts).toBe(2);
  });
});

describe('suggestionsFor', () => {
  test('ranks keyboard slips first and honours the limit', async () => {
    const { loadDictionary } = recordingLoader();
    configureSpellCheck({ language: 'en', loadDictionary });
    expect(suggestionsFor('teh')).toEqual([]);
    await loadSpellChecker();
    expect(suggestionsFor('teh')[0]).toBe('the');
    expect(suggestionsFor('ofthe')[0]).toBe('of the');
    expect(suggestionsFor('ofthe', 1)).toHaveLength(1);
  });
});

describe('setSpellAssetUrls', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test('fetches the two files only when the checker is loaded, and once', async () => {
    const fetched: string[] = [];
    globalThis.fetch = (async (url: string) => {
      fetched.push(url);
      return new Response(url.endsWith('.aff') ? AFF : '1\nthe\n');
    }) as unknown as typeof fetch;

    setSpellAssetUrls('/d/en.aff', '/d/en.dic');
    await settle();
    expect(fetched).toEqual([]);

    await loadSpellChecker();
    // The same pair again is not a new configuration.
    setSpellAssetUrls('/d/en.aff', '/d/en.dic');
    await loadSpellChecker();
    expect(fetched.sort()).toEqual(['/d/en.aff', '/d/en.dic']);
  });

  test('rejects when a file cannot be fetched', async () => {
    globalThis.fetch = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    setSpellAssetUrls('/d/en.aff', '/d/en.dic');
    await expect(loadSpellChecker()).rejects.toThrow('dict-fetch-failed');
  });
});

describe('clearUserDictionary', () => {
  test('forgets the words the user added, in memory', async () => {
    const { loadDictionary } = recordingLoader();
    configureSpellCheck({ language: 'en', loadDictionary });
    await loadSpellChecker();
    setSpellEnabled(true);

    addWordToDictionary('Zorglub');
    expect(isMisspelled('Zorglub')).toBe(false);
    clearUserDictionary();
    expect(isMisspelled('Zorglub')).toBe(true);
  });
});
