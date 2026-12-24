/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/// <reference lib="webworker" />

/**
 * Spell-check worker. Holds the Hunspell engines — for French, a table of
 * three million word forms that takes seconds to build — so that neither
 * building nor querying them ever occupies the page's thread.
 *
 * Started by `workerClient.ts` through
 * `new Worker(new URL('./spell.worker.ts', import.meta.url), { type: 'module' })`,
 * which bundlers resolve to this file's compiled sibling.
 */

import { createSpellWorkerHandler } from './workerCore';
import type { SpellWorkerRequest } from './workerProtocol';

declare const self: DedicatedWorkerGlobalScope;

const handle = createSpellWorkerHandler(async () => (await import('nspell')).default);

self.addEventListener('message', (event: MessageEvent<SpellWorkerRequest>) => {
  void handle(event.data).then((reply) => self.postMessage(reply));
});
