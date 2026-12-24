/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/**
 * Spell-check service — lazy-loaded Hunspell engine (nspell) over a
 * dictionary the host provides. Single module-level instance shared
 * across the app.
 *
 * The PM `SpellcheckExtension` lives in `@eigenpal/docx-core` and has
 * no idea how to look words up; it calls into the shared accessors
 * below, which the React package wires once the dictionary download
 * has finished and the engine has read it. Until then, `isMisspelled()`
 * returns `false` for every word — so the editor renders cleanly and
 * stays responsive while the dictionary arrives.
 *
 * Where the engine lives: in a Web Worker (`spell.worker.ts`) wherever
 * one can be started. Reading a dictionary is seconds of synchronous
 * work for a language that inflects (French: three million forms), and
 * off the page's thread it costs the writer nothing. The extension's
 * question is synchronous, though, so the page keeps the verdicts it has
 * been given: a word not yet asked about is passed as correct, sent to
 * the worker with the others of the same pass, and the views repaint
 * when the answers show a mistake among them. Without a worker — none in
 * the environment, a host that opted out, one that failed to start — the
 * engine is built on the page's thread in slices (`buildEngine`) and
 * answers directly.
 *
 * Nothing here costs anything until spell-check is switched on: the
 * engine (`nspell`) is a dynamic import and the dictionary comes from a
 * loader the host supplies, both first touched by `loadSpellChecker()`.
 *
 * Why a singleton: a casual editor only runs one document at a time,
 * the dictionary is identical for everyone, and loading it twice would
 * waste memory + bandwidth. The Tools-menu toggle flips
 * `setSpellEnabled` so the extension can early-return without throwing
 * decorations into the void.
 */

import { buildEngine } from './buildEngine';
import { Lexicons } from './lexicon';
import { SpellWorkerClient, startDefaultSpellWorker } from './workerClient';
import type { SpellWorkerLike } from './workerProtocol';

/** A Hunspell dictionary, as the text of its two files. */
export interface SpellDictionary {
  aff: string;
  dic: string;
}

/**
 * Fetch the dictionary for `language`. Called at most once per language
 * per configuration, and only once spell-check has been switched on — a
 * host can `import()` or `fetch()` megabytes here without touching the
 * editor's first load.
 */
export type SpellDictionaryLoader = (language: string) => Promise<SpellDictionary>;

export interface SpellCheckConfig {
  /**
   * The language to check against, as the host names it (typically a
   * BCP 47 tag: `'en'`, `'fr'`, `'pt-BR'`). Handed to `loadDictionary`
   * verbatim; also drives casing rules when ranking suggestions.
   */
  language: string;
  /** Where the dictionaries come from. */
  loadDictionary: SpellDictionaryLoader;
  /**
   * Other languages whose words are not mistakes. A French paper says
   * "feedback" and "deadline" on purpose; with `alsoAccept: ['en']` a
   * word either dictionary knows is left alone. Suggestions still come
   * from `language` only. Loaded with the same loader, after the main
   * dictionary and without blocking it; one that fails to load simply
   * accepts nothing.
   */
  alsoAccept?: readonly string[];
  /**
   * One-letter words of `language`, used when suggesting a split of two
   * words typed without their space. Defaults to English `['a', 'i']`.
   */
  singleLetterWords?: readonly string[];
  /**
   * Where the dictionary is read and queried. By default in a Web Worker
   * the package ships (same origin: `worker-src 'self'` is the only
   * Content-Security-Policy it needs), falling back to the page's own
   * thread when a worker cannot be started. `false` keeps everything on
   * the page's thread. A function supplies the worker itself — for a
   * bundler that needs its own worker import (`() => new SpellWorker()`).
   */
  worker?: boolean | (() => Worker);
}

let config: SpellCheckConfig | null = null;

function sameList(a: readonly string[] = [], b: readonly string[] = []): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i]);
}

function sameConfig(a: SpellCheckConfig | null, b: SpellCheckConfig | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.language === b.language &&
    a.loadDictionary === b.loadDictionary &&
    a.worker === b.worker &&
    sameList(a.alsoAccept, b.alsoAccept) &&
    sameList(a.singleLetterWords, b.singleLetterWords)
  );
}

/**
 * Tell the spell-checker which language to check and where its
 * dictionary comes from. Nothing is loaded by this call.
 *
 * Calling it again with a different language (or loader) replaces the
 * dictionary: the loaded engine is dropped and, if spell-check is on,
 * the new one is loaded straight away — so a host can follow its own
 * language switch without a reload. Passing `null` unconfigures it.
 */
export function configureSpellCheck(next: SpellCheckConfig | null): void {
  if (sameConfig(config, next)) return;
  config = next;
  assetUrlKey = null;
  dropEngines();
  generation++;
  stateVersion++;
  if (enabled && next) {
    // Already switched on: follow the new language. A failure leaves
    // the checker on with nothing flagged, like a first load in flight.
    void loadSpellChecker()
      .then(notifyLoaded)
      .catch(() => {});
  }
}

/** The active configuration, if any. */
export function getSpellCheckConfig(): SpellCheckConfig | null {
  return config;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('dict-fetch-failed');
  return res.text();
}

// The URL pair the current configuration was built from, when it came
// from `setSpellAssetUrls`: a repeat call with the same pair must not
// look like a new configuration and discard a loaded engine.
let assetUrlKey: string | null = null;

/**
 * Tell the spell-check loader where to fetch the Hunspell dictionary.
 * URLs can be absolute (CDN) or relative; the loader just `fetch()`es
 * them — when spell-check is first switched on — and treats the bodies
 * as text.
 *
 * Shorthand for `configureSpellCheck` with a single dictionary; use that
 * for a language tag, extra accepted languages, or a loader of your own.
 */
export function setSpellAssetUrls(aff: string, dic: string): void {
  const key = `${aff}\u0000${dic}`;
  if (key === assetUrlKey && config) return;
  configureSpellCheck({
    language: 'en',
    loadDictionary: async () => {
      const [affText, dicText] = await Promise.all([fetchText(aff), fetchText(dic)]);
      return { aff: affText, dic: dicText };
    },
  });
  assetUrlKey = key;
}

/** The engines, when they live on this thread. */
let local: Lexicons | null = null;
/** The worker holding them, otherwise. */
let remote: SpellWorkerClient | null = null;
/** True once the main dictionary can be asked about. */
let ready = false;
let loadPromise: Promise<void> | null = null;
// Bumps on every reconfiguration, so a load that finishes after the host
// has moved on to another language is discarded instead of installed.
let generation = 0;
// Worker mode only — what the worker has said about each word, and the
// words it has been asked about and not yet answered.
const verdicts = new Map<string, boolean>();
const asked = new Set<string>();
let unsent: string[] = [];
/** Past this many words the verdicts start over; a document has far fewer. */
const MAX_VERDICTS = 200_000;

function dropEngines(): void {
  local = null;
  remote?.dispose();
  remote = null;
  ready = false;
  loadPromise = null;
  verdicts.clear();
  asked.clear();
  unsent = [];
}

let enabled = false;
// Bumps whenever the engine's view of the world changes (toggle flipped,
// dictionary just loaded, a word was ignored). The PM extension reads
// this and rebuilds its DecorationSet when it shifts.
let stateVersion = 0;

const USER_DICT_KEY = 'casual-editor-user-dict';

// Load persisted user-dictionary entries into the ignored set so they
// survive across sessions.  We do this synchronously at module-init so
// the set is populated before the first `isMisspelled()` call.
function loadPersistedDict(): Set<string> {
  const set = new Set<string>();
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(USER_DICT_KEY) : null;
    if (raw) {
      const list = JSON.parse(raw) as unknown;
      if (Array.isArray(list)) {
        for (const w of list) if (typeof w === 'string' && w) set.add(w);
      }
    }
  } catch {
    // Corrupt storage — start fresh.
  }
  return set;
}

// `ignored` covers both the session-ignore list (transient) and the
// persisted user dictionary (permanent).
const ignored = loadPersistedDict();

/**
 * True when the user has asked for spell-check (Tools → Spell check).
 * The PM extension reads this on every transaction; flipping it off
 * removes the decoration overhead immediately.
 */
export function isSpellEnabled(): boolean {
  return enabled;
}

/**
 * Flip the runtime toggle. Returns the new value so callers can do
 * `setSpellEnabled(!isSpellEnabled())` and use the result.
 */
export function setSpellEnabled(next: boolean): boolean {
  if (enabled !== next) {
    enabled = next;
    stateVersion++;
  }
  return enabled;
}

/** Version counter exposed to the PM extension so it can detect on/off + dict-load. */
export function getSpellVersion(): number {
  return stateVersion;
}

/** A worker for this configuration, or null when there is none to be had. */
function startWorker(option: SpellCheckConfig['worker']): SpellWorkerClient | null {
  if (option === false) return null;
  try {
    if (typeof option === 'function') {
      return new SpellWorkerClient(option() as unknown as SpellWorkerLike);
    }
    // The shipped worker is started from a page; anywhere else (server
    // rendering, a test runner) the page's-thread path is the one to take.
    if (typeof Worker === 'undefined' || typeof document === 'undefined') return null;
    return new SpellWorkerClient(startDefaultSpellWorker());
  } catch {
    // No module workers here, or a policy that forbids this one.
    return null;
  }
}

/**
 * Begin downloading the dictionary (idempotent). Resolves when the
 * engine is ready. Callers can `await` this before flipping `enabled`
 * if they want the user to see "Loading…" before the first squiggles.
 */
export function loadSpellChecker(): Promise<void> {
  if (ready) return Promise.resolve();
  if (loadPromise) return loadPromise;
  if (!config) {
    return Promise.reject(
      new Error(
        'spellcheck dictionary not configured — pass the `spellCheck` prop, or call configureSpellCheck() / setSpellAssetUrls(aff, dic) before enabling it'
      )
    );
  }
  const { language, loadDictionary, alsoAccept = [], worker } = config;
  const mine = generation;
  const isCurrent = () => mine === generation;
  const promise = (async () => {
    const dictionary = await loadDictionary(language);
    if (!isCurrent()) throw new Error('spellcheck-reconfigured');

    // First choice: the worker reads the dictionary, and the page's thread
    // is never held. Whatever goes wrong there — it cannot start, it
    // breaks, the dictionary does not parse — the page's own thread takes
    // over, and a dictionary that really is unreadable fails there too.
    const client = startWorker(worker);
    let inWorker = false;
    if (client) {
      try {
        await client.load(dictionary.aff, dictionary.dic);
        inWorker = true;
      } catch {
        client.dispose();
      }
      if (!isCurrent()) {
        client.dispose();
        throw new Error('spellcheck-reconfigured');
      }
    }

    if (inWorker && client) {
      remote = client;
      ready = true;
      stateVersion++;
      for (const other of alsoAccept) {
        if (other === language) continue;
        void loadDictionary(other)
          .then((extra) => client.accept(extra.aff, extra.dic))
          .then(() => {
            if (!isCurrent()) return;
            // Words flagged so far may be words of this language.
            recheck([...verdicts].filter(([, flagged]) => flagged).map(([word]) => word));
          })
          .catch(() => {
            // Stays as strict as a single-language check.
          });
      }
      return;
    }

    // The engine and the words on this thread. Reading a dictionary into
    // the engine is seconds of work for a language that inflects:
    // `buildEngine` does it in slices, so the page keeps painting and
    // taking keystrokes while the words arrive.
    const { default: createEngine } = await import('nspell');
    const engine = await buildEngine(createEngine, dictionary, { isCurrent });
    if (!isCurrent()) throw new Error('spellcheck-reconfigured');
    const lexicons = new Lexicons();
    lexicons.main = engine;
    local = lexicons;
    ready = true;
    stateVersion++;
    // The other accepted languages follow in the background: until one
    // arrives its words are flagged as they would be without it.
    for (const other of alsoAccept) {
      if (other === language) continue;
      void loadDictionary(other)
        .then((extra) => buildEngine(createEngine, extra, { isCurrent }))
        .then((extraEngine) => {
          if (!isCurrent()) return;
          lexicons.accepted = [...lexicons.accepted, extraEngine];
          stateVersion++;
          notifyLoaded();
        })
        .catch(() => {
          // Stays as strict as a single-language check.
        });
    }
  })();
  loadPromise = promise;
  // A failed load must not settle the question for the session: the next
  // toggle tries again (a dropped connection is the usual cause).
  promise.catch(() => {
    if (loadPromise === promise) loadPromise = null;
  });
  return promise;
}

/**
 * Ask the worker about `words` and record what it says. The views are
 * told only when an answer changes what they show: a word now known to
 * be wrong, or one that no longer is.
 */
function recheck(words: string[]): void {
  const client = remote;
  if (!client || words.length === 0) return;
  const mine = generation;
  void client
    .check(words)
    .then((misspelled) => {
      if (mine !== generation) return;
      if (verdicts.size + words.length > MAX_VERDICTS) verdicts.clear();
      let changed = false;
      words.forEach((word, i) => {
        const flagged = misspelled[i] === true;
        if ((verdicts.get(word) ?? false) !== flagged) changed = true;
        verdicts.set(word, flagged);
        asked.delete(word);
      });
      if (changed) {
        stateVersion++;
        notifyLoaded();
      }
    })
    .catch(() => {
      // The worker is gone: nothing more gets flagged until a reload.
      for (const word of words) asked.delete(word);
    });
}

/** Queue a word for the worker; every word of one pass leaves together. */
function ask(word: string): void {
  if (asked.has(word)) return;
  asked.add(word);
  unsent.push(word);
  if (unsent.length > 1) return;
  queueMicrotask(() => {
    const words = unsent;
    unsent = [];
    recheck(words);
  });
}

const loadListeners = new Set<() => void>();

function notifyLoaded(): void {
  for (const listener of loadListeners) listener();
}

/**
 * Be told when what the checker knows changes outside a
 * `loadSpellChecker()` call the caller awaited — an `alsoAccept`
 * language, the reload after a reconfiguration, or the worker's verdict
 * on words it had not seen — so open views can repaint their
 * decorations. Returns the unsubscribe function.
 */
export function onSpellDictionaryLoaded(listener: () => void): () => void {
  loadListeners.add(listener);
  return () => {
    loadListeners.delete(listener);
  };
}

/**
 * True when the word is **definitely** misspelled. Unknown / not-yet-
 * loaded state returns `false` so we never flag false-positives during
 * the dictionary download. Words the user told us to ignore are
 * silently treated as correct.
 */
export function isMisspelled(word: string): boolean {
  if (!enabled || !ready) return false;
  if (ignored.has(word)) return false;
  if (local) return local.misspelled(word);
  const known = verdicts.get(word);
  if (known !== undefined) return known;
  // Not asked yet: passed for now, and the views repaint if the worker
  // says otherwise.
  ask(word);
  return false;
}

function suggestOptions() {
  return { language: config?.language, singleLetterWords: config?.singleLetterWords };
}

/**
 * Return up to `limit` suggestions for the given word, best first (see
 * `rankSuggestions`). Empty array if the dictionary hasn't loaded yet or
 * there are no suggestions.
 *
 * Synchronous, so it can only answer when the engine is on this thread;
 * with the engine in the worker it returns nothing — use
 * `suggestionsForAsync`, which answers in both cases.
 */
export function suggestionsFor(word: string, limit = 6): string[] {
  if (!local) return [];
  return local.suggest(word, limit, suggestOptions());
}

/**
 * Up to `limit` suggestions for the given word, best first, wherever the
 * engine lives. Resolves to an empty array if the dictionary hasn't
 * loaded yet or there are no suggestions.
 */
export function suggestionsForAsync(word: string, limit = 6): Promise<string[]> {
  if (local) return Promise.resolve(local.suggest(word, limit, suggestOptions()));
  if (!remote) return Promise.resolve([]);
  return remote.suggest(word, limit, suggestOptions()).catch(() => []);
}

/**
 * Mark a word as "don't flag this again" for the current session.
 */
export function ignoreWord(word: string): void {
  ignored.add(word);
  stateVersion++;
}

/**
 * Add a word to the persisted user dictionary so it is never flagged
 * again across sessions. Also works as an ignore for the current session.
 */
export function addWordToDictionary(word: string): void {
  if (!word) return;
  ignored.add(word);
  stateVersion++;
  try {
    const existing: string[] = [];
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(USER_DICT_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        for (const w of parsed) if (typeof w === 'string' && w) existing.push(w);
      }
    }
    if (!existing.includes(word)) {
      existing.push(word);
      localStorage.setItem(USER_DICT_KEY, JSON.stringify(existing));
    }
  } catch {
    // Storage quota or private-browsing restriction — session-ignore still works.
  }
}

/**
 * Forget every word the user ignored or added to the dictionary — the
 * in-memory list and the persisted one. For hosts where the person at
 * the keyboard can change without a page reload (sign-out on a shared
 * machine): the list is read once at module load, so clearing storage
 * alone would leave the previous user's words accepted in the same tab.
 */
export function clearUserDictionary(): void {
  ignored.clear();
  stateVersion++;
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(USER_DICT_KEY);
  } catch {
    // Storage denied — the in-memory list is cleared either way.
  }
}

/**
 * Bind the React-side service to the core extension. Call once at
 * editor mount; subsequent toggles flip through `setSpellEnabled`.
 */
export function getSpellCheckerImpl(): {
  isEnabled: () => boolean;
  isMisspelled: (word: string) => boolean;
  version: () => number;
} {
  return {
    isEnabled: isSpellEnabled,
    isMisspelled,
    version: getSpellVersion,
  };
}

/**
 * For tests: drop the loaded state.
 */
export function resetSpellCheckerForTests(): void {
  config = null;
  assetUrlKey = null;
  dropEngines();
  generation++;
  enabled = false;
  ignored.clear();
}
