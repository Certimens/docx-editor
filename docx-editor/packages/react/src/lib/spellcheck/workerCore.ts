/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/**
 * The spell-check worker, minus the worker: a function from request to
 * reply. `spell.worker.ts` plugs it onto `self`; the tests call it
 * directly.
 *
 * Reading a dictionary here is one synchronous call — the seconds it
 * takes for a language that inflects are the reason this runs off the
 * page's thread, where nothing is waiting on it.
 */

import type { CreateEngine } from './buildEngine';
import { Lexicons } from './lexicon';
import type { SpellWorkerReply, SpellWorkerRequest } from './workerProtocol';

export type SpellWorkerHandler = (request: SpellWorkerRequest) => Promise<SpellWorkerReply>;

export function createSpellWorkerHandler(
  loadEngineFactory: () => Promise<CreateEngine>
): SpellWorkerHandler {
  const lexicons = new Lexicons();
  let factory: Promise<CreateEngine> | null = null;
  // One request at a time, in arrival order: a check sent right after a
  // dictionary must be answered with that dictionary in place.
  let queue: Promise<unknown> = Promise.resolve();

  const answer = async (request: SpellWorkerRequest): Promise<SpellWorkerReply> => {
    switch (request.type) {
      case 'load': {
        const createEngine = await (factory ??= loadEngineFactory());
        lexicons.main = null;
        lexicons.accepted = [];
        lexicons.main = createEngine(request.aff, request.dic);
        return { id: request.id, ok: true, type: 'load' };
      }
      case 'accept': {
        const createEngine = await (factory ??= loadEngineFactory());
        lexicons.accepted = [...lexicons.accepted, createEngine(request.aff, request.dic)];
        return { id: request.id, ok: true, type: 'accept' };
      }
      case 'check':
        return {
          id: request.id,
          ok: true,
          type: 'check',
          misspelled: request.words.map((word) => lexicons.misspelled(word)),
        };
      case 'suggest':
        return {
          id: request.id,
          ok: true,
          type: 'suggest',
          suggestions: lexicons.suggest(request.word, request.limit, request.options),
        };
    }
  };

  return (request) => {
    const reply = queue.then(() =>
      answer(request).catch(
        (error: unknown): SpellWorkerReply => ({
          id: request.id,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        })
      )
    );
    queue = reply;
    return reply;
  };
}
