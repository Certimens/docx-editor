/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

import { afterEach, beforeEach, describe, test, expect } from 'bun:test';
import englishDictionary from 'dictionary-en';
import createEngine from 'nspell';
import {
  configureSpellCheck,
  isMisspelled,
  loadSpellChecker,
  onSpellDictionaryLoaded,
  resetSpellCheckerForTests,
  setSpellEnabled,
  suggestionsFor,
  suggestionsForAsync,
  type SpellDictionary,
} from './service';
import { createSpellWorkerHandler } from './workerCore';
import type { SpellWorkerReply, SpellWorkerRequest } from './workerProtocol';

const AFF = 'SET UTF-8\nTRY esianrtolcdugmphbyfvkwz\n';
const DICTIONARIES: Record<string, SpellDictionary> = {
  en: { aff: AFF, dic: '4\nthe\nof\ndeadline\nfeedback\n' },
  fr: { aff: AFF, dic: '3\nmais\nétude\nle\n' },
};
const loadDictionary = async (language: string) => {
  const dictionary = DICTIONARIES[language];
  if (!dictionary) throw new Error(`no dictionary for ${language}`);
  return dictionary;
};

/**
 * A worker that runs in this thread: the real handler behind the real
 * message shape, each reply delivered in a later task as a worker's is.
 */
class InProcessWorker {
  static started: InProcessWorker[] = [];
  readonly requests: SpellWorkerRequest[] = [];
  terminated = false;
  /** Set to make the worker break instead of answering `load`. */
  failOnLoad = false;
  private listeners: Record<string, Array<(event: never) => void>> = {};
  private readonly handle = createSpellWorkerHandler(async () => createEngine);

  constructor() {
    InProcessWorker.started.push(this);
  }
  addEventListener(type: string, listener: (event: never) => void) {
    (this.listeners[type] ??= []).push(listener);
  }
  private emit(type: string, event: unknown) {
    for (const listener of this.listeners[type] ?? []) listener(event as never);
  }
  postMessage(request: SpellWorkerRequest) {
    // Structured clone, as between threads: nothing is shared.
    const copy = JSON.parse(JSON.stringify(request)) as SpellWorkerRequest;
    this.requests.push(copy);
    if (this.failOnLoad && copy.type === 'load') {
      setTimeout(() => this.emit('error', new Error('boom')), 0);
      return;
    }
    void this.handle(copy).then((reply: SpellWorkerReply) =>
      setTimeout(() => {
        if (!this.terminated) this.emit('message', { data: reply });
      }, 0)
    );
  }
  terminate() {
    this.terminated = true;
  }
  count(type: SpellWorkerRequest['type']) {
    return this.requests.filter((r) => r.type === type).length;
  }
}

const inProcess = (() => new InProcessWorker()) as unknown as () => Worker;
const settle = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeEach(() => {
  resetSpellCheckerForTests();
  InProcessWorker.started = [];
});
afterEach(() => resetSpellCheckerForTests());

describe('the worker handler', () => {
  const handle = () => createSpellWorkerHandler(async () => createEngine);

  test('flags nothing before a dictionary is loaded', async () => {
    const reply = await handle()({ id: 1, type: 'check', words: ['zzz'] });
    expect(reply).toEqual({ id: 1, ok: true, type: 'check', misspelled: [false] });
  });

  test('answers in the order it was asked, with the dictionary in place', async () => {
    const h = handle();
    const replies = await Promise.all([
      h({ id: 1, type: 'load', ...DICTIONARIES.fr }),
      h({ id: 2, type: 'check', words: ['étude', 'deadline', 'Mais'] }),
      h({ id: 3, type: 'accept', ...DICTIONARIES.en }),
      h({ id: 4, type: 'check', words: ['deadline', 'dedline'] }),
    ]);
    expect(replies.map((r) => r.id)).toEqual([1, 2, 3, 4]);
    expect(replies[1]).toMatchObject({ misspelled: [false, true, false] });
    expect(replies[3]).toMatchObject({ misspelled: [false, true] });
  });

  test('a new main dictionary replaces the accepted ones too', async () => {
    const h = handle();
    await h({ id: 1, type: 'load', ...DICTIONARIES.fr });
    await h({ id: 2, type: 'accept', ...DICTIONARIES.en });
    await h({ id: 3, type: 'load', ...DICTIONARIES.fr });
    expect(await h({ id: 4, type: 'check', words: ['deadline'] })).toMatchObject({
      misspelled: [true],
    });
  });

  test('reports a failure as a reply, and keeps answering', async () => {
    const h = createSpellWorkerHandler(async () => {
      throw new Error('engine unavailable');
    });
    expect(await h({ id: 1, type: 'load', ...DICTIONARIES.fr })).toEqual({
      id: 1,
      ok: false,
      error: 'engine unavailable',
    });
    expect(await h({ id: 2, type: 'check', words: ['x'] })).toMatchObject({ ok: true });
  });
});

describe('spell-check through a worker', () => {
  test('passes a word it has not asked about, then flags it when the answer is in', async () => {
    configureSpellCheck({ language: 'fr', loadDictionary, worker: inProcess });
    await loadSpellChecker();
    setSpellEnabled(true);
    let repaints = 0;
    const off = onSpellDictionaryLoaded(() => repaints++);

    // One pass over a document: every word is asked about once.
    expect(['étude', 'deadline', 'mais', 'deadline'].map(isMisspelled)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    await settle();
    off();

    const [worker] = InProcessWorker.started;
    expect(worker.count('check')).toBe(1);
    expect(worker.requests.find((r) => r.type === 'check')).toMatchObject({
      words: ['étude', 'deadline', 'mais'],
    });
    expect(repaints).toBe(1);
    expect(['étude', 'deadline', 'mais'].map(isMisspelled)).toEqual([false, true, false]);
    // Known words are answered from the page; nothing more is sent.
    await settle();
    expect(worker.count('check')).toBe(1);
  });

  test('does not repaint when every new word is correct', async () => {
    configureSpellCheck({ language: 'fr', loadDictionary, worker: inProcess });
    await loadSpellChecker();
    setSpellEnabled(true);
    let repaints = 0;
    const off = onSpellDictionaryLoaded(() => repaints++);
    isMisspelled('étude');
    isMisspelled('le');
    await settle();
    off();
    expect(repaints).toBe(0);
  });

  test('a word of another accepted language stops being flagged when that language arrives', async () => {
    let releaseEnglish: () => void = () => {};
    const english = new Promise<void>((resolve) => (releaseEnglish = resolve));
    configureSpellCheck({
      language: 'fr',
      alsoAccept: ['en'],
      worker: inProcess,
      loadDictionary: async (language) => {
        if (language === 'en') await english;
        return loadDictionary(language);
      },
    });
    await loadSpellChecker();
    setSpellEnabled(true);
    isMisspelled('deadline');
    isMisspelled('dedline');
    await settle();
    expect(isMisspelled('deadline')).toBe(true);

    let repaints = 0;
    const off = onSpellDictionaryLoaded(() => repaints++);
    releaseEnglish();
    await settle();
    off();
    expect(repaints).toBe(1);
    expect(isMisspelled('deadline')).toBe(false);
    expect(isMisspelled('dedline')).toBe(true);
  });

  test('suggestions come from the worker', async () => {
    configureSpellCheck({ language: 'en', loadDictionary, worker: inProcess });
    await loadSpellChecker();
    expect(suggestionsFor('teh')).toEqual([]);
    expect(await suggestionsForAsync('teh')).toContain('the');
  });

  test('stops the worker when the language changes, and starts another', async () => {
    configureSpellCheck({ language: 'fr', loadDictionary, worker: inProcess });
    await loadSpellChecker();
    setSpellEnabled(true);
    configureSpellCheck({ language: 'en', loadDictionary, worker: inProcess });
    await settle();
    expect(InProcessWorker.started.length).toBe(2);
    expect(InProcessWorker.started[0].terminated).toBe(true);
    isMisspelled('étude');
    await settle();
    expect(isMisspelled('étude')).toBe(true);
  });
});

describe('without a usable worker', () => {
  test('reads the dictionary on the page when the worker breaks', async () => {
    const failing = (() => {
      const worker = new InProcessWorker();
      worker.failOnLoad = true;
      return worker;
    }) as unknown as () => Worker;
    configureSpellCheck({ language: 'fr', loadDictionary, worker: failing });
    await loadSpellChecker();
    setSpellEnabled(true);
    expect(InProcessWorker.started[0].terminated).toBe(true);
    // Answered at once: the engine is on this thread.
    expect(isMisspelled('deadline')).toBe(true);
    expect(isMisspelled('étude')).toBe(false);
  });

  test('reads the dictionary on the page when the worker cannot be started', async () => {
    const refused = () => {
      throw new Error('SecurityError');
    };
    configureSpellCheck({ language: 'fr', loadDictionary, worker: refused });
    await loadSpellChecker();
    setSpellEnabled(true);
    expect(isMisspelled('deadline')).toBe(true);
  });

  test('`worker: false` never starts one', async () => {
    configureSpellCheck({ language: 'fr', loadDictionary, worker: false });
    await loadSpellChecker();
    setSpellEnabled(true);
    expect(isMisspelled('deadline')).toBe(true);
    expect(InProcessWorker.started).toEqual([]);
  });
});

describe('the worker and the page agree', () => {
  const english: SpellDictionary = {
    aff: Buffer.from(englishDictionary.aff).toString('utf8'),
    dic: Buffer.from(englishDictionary.dic).toString('utf8'),
  };
  const WORDS = [
    'the',
    'The',
    'THE',
    'walked',
    'wlaked',
    'recieve',
    'receive',
    'colour',
    'color',
    'Paris',
    'paris',
    'teh',
    'alot',
    'definately',
    'definitely',
    "don't",
    'dont',
    'co-operate',
    'naïve',
    'xyzzy',
    'accomodate',
    'I',
    'i',
    'e-mail',
    'thier',
    'their',
    'writting',
    'zebra',
    'Zebra',
  ];
  const MISSPELT = ['wlaked', 'recieve', 'teh', 'definately', 'thier', 'writting', 'accomodate'];

  async function verdictsAndSuggestions(worker: false | (() => Worker)) {
    resetSpellCheckerForTests();
    configureSpellCheck({ language: 'en', loadDictionary: async () => english, worker });
    await loadSpellChecker();
    setSpellEnabled(true);
    WORDS.forEach(isMisspelled);
    await settle();
    const verdicts = WORDS.map(isMisspelled);
    const suggestions = await Promise.all(MISSPELT.map((word) => suggestionsForAsync(word, 6)));
    return { verdicts, suggestions };
  }

  test('same verdicts and same suggestions, in the same order, on a real dictionary', async () => {
    const onPage = await verdictsAndSuggestions(false);
    const inWorker = await verdictsAndSuggestions(inProcess);
    expect(inWorker.verdicts).toEqual(onPage.verdicts);
    expect(inWorker.suggestions).toEqual(onPage.suggestions);
    // And the comparison is not of two empty answers.
    expect(onPage.verdicts.filter(Boolean).length).toBeGreaterThan(5);
    expect(onPage.suggestions.every((list) => list.length > 0)).toBe(true);
  });
});
