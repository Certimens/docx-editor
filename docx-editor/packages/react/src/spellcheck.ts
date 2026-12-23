/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/**
 * @casualoffice/docs/spellcheck
 *
 * Spell-check configuration and helpers, without the editor: no React, no
 * collaboration peers. For the module that wires a host's dictionaries —
 * typically loaded long before, or apart from, the editor itself.
 *
 * @example
 * ```ts
 * import { addReplacementRules, FRENCH_ELISION_RULES } from '@casualoffice/docs/spellcheck';
 * import type { SpellCheckConfig } from '@casualoffice/docs/spellcheck';
 *
 * const spellCheck: SpellCheckConfig = {
 *   language: 'fr',
 *   alsoAccept: ['en'],
 *   loadDictionary: async (language) => {
 *     const [aff, dic] = await Promise.all([
 *       fetch(`/dict/${language}.aff`).then((r) => r.text()),
 *       fetch(`/dict/${language}.dic`).then((r) => r.text()),
 *     ]);
 *     return language === 'fr' ? { aff: addReplacementRules(aff, FRENCH_ELISION_RULES), dic } : { aff, dic };
 *   },
 * };
 * // <DocxEditor spellCheck={spellCheck} />
 * ```
 */

export {
  setSpellAssetUrls,
  configureSpellCheck,
  getSpellCheckConfig,
  clearUserDictionary,
  type SpellCheckConfig,
  type SpellDictionary,
  type SpellDictionaryLoader,
} from './lib/spellcheck/service';
export {
  rankSuggestions,
  type SpellLexicon,
  type RankSuggestionsOptions,
} from './lib/spellcheck/suggest';
export {
  addReplacementRules,
  FRENCH_ELISION_RULES,
  type ReplacementRule,
} from './lib/spellcheck/affix';
