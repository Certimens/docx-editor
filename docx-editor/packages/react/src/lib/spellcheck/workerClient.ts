/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

/**
 * The page's side of the spell-check worker: requests out, replies back
 * as promises. A worker that cannot start, or that breaks, rejects
 * everything in flight — the service then reads the dictionary on the
 * page's own thread instead (`buildEngine`).
 */

import type { RankSuggestionsOptions } from './suggest';
import type { SpellWorkerLike, SpellWorkerReply, SpellWorkerRequest } from './workerProtocol';

/** A request without its id; the conditional keeps the union's members apart. */
type Outgoing = SpellWorkerRequest extends infer R
  ? R extends unknown
    ? Omit<R, 'id'>
    : never
  : never;

/**
 * Start the worker that ships beside this module. Bundlers (Vite,
 * webpack 5, Rollup, esbuild) recognise the `new URL(…, import.meta.url)`
 * form and emit the worker as a file of the same origin, so a
 * Content-Security-Policy of `worker-src 'self'` is all it needs.
 */
export function startDefaultSpellWorker(): SpellWorkerLike {
  return new Worker(new URL('./spell.worker.ts', import.meta.url), {
    type: 'module',
    name: 'spellcheck',
  }) as unknown as SpellWorkerLike;
}

export class SpellWorkerClient {
  private nextId = 1;
  private readonly waiting = new Map<
    number,
    { resolve: (reply: SpellWorkerReply) => void; reject: (error: Error) => void }
  >();
  private broken: Error | null = null;

  constructor(private readonly worker: SpellWorkerLike) {
    worker.addEventListener('message', (event) => {
      const reply = event.data;
      const entry = this.waiting.get(reply.id);
      if (!entry) return;
      this.waiting.delete(reply.id);
      if (reply.ok) entry.resolve(reply);
      else entry.reject(new Error(reply.error));
    });
    const fail = () => this.fail(new Error('spellcheck-worker-failed'));
    worker.addEventListener('error', fail);
    worker.addEventListener('messageerror', fail);
  }

  private fail(error: Error): void {
    this.broken = error;
    for (const entry of this.waiting.values()) entry.reject(error);
    this.waiting.clear();
  }

  private request(message: Outgoing): Promise<SpellWorkerReply> {
    if (this.broken) return Promise.reject(this.broken);
    const id = this.nextId++;
    return new Promise<SpellWorkerReply>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      try {
        this.worker.postMessage({ ...message, id } as SpellWorkerRequest);
      } catch (error) {
        this.waiting.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  async load(aff: string, dic: string): Promise<void> {
    await this.request({ type: 'load', aff, dic });
  }

  async accept(aff: string, dic: string): Promise<void> {
    await this.request({ type: 'accept', aff, dic });
  }

  async check(words: string[]): Promise<boolean[]> {
    const reply = await this.request({ type: 'check', words });
    return reply.ok && reply.type === 'check' ? reply.misspelled : [];
  }

  async suggest(word: string, limit: number, options: RankSuggestionsOptions): Promise<string[]> {
    const reply = await this.request({ type: 'suggest', word, limit, options });
    return reply.ok && reply.type === 'suggest' ? reply.suggestions : [];
  }

  /** Stop the worker and let go of everything it held. */
  dispose(): void {
    this.fail(new Error('spellcheck-worker-stopped'));
    try {
      this.worker.terminate();
    } catch {
      // Already gone.
    }
  }
}
