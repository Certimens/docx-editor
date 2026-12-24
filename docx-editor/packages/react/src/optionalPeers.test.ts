/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

import { describe, test, expect } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import manifest from '../package.json';

/**
 * The `./react` and `./spellcheck` entry points are what a host imports
 * to embed the editor without collaboration or on-device AI. They must
 * build in an app that installed none of the optional peers, so no
 * module they reach may import one statically: a bundler that checks
 * named imports (Vite / Rolldown) fails the whole build on the stub it
 * substitutes for a missing optional peer. A dynamic `import()` is fine —
 * it is only evaluated by the code path that needs the peer.
 */

const SRC = __dirname;
const OPTIONAL_PEERS = Object.entries(manifest.peerDependenciesMeta)
  .filter(([name, meta]) => meta.optional && name !== 'react' && name !== 'react-dom')
  .map(([name]) => name);

// `import … from 'x'`, `export … from 'x'` and `import 'x'` — not
// `import type`, which leaves no trace in the output, nor `import('x')`.
const STATIC_IMPORT =
  /^\s*(?:import|export)\s+(?!type\b)(?:[^'"()]*?\s+from\s+)?['"]([^'"]+)['"]/gm;

function resolveModule(from: string, specifier: string): string | null {
  const base = resolve(dirname(from), specifier);
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ]) {
    if (/\.tsx?$/.test(candidate) && existsSync(candidate)) return candidate;
  }
  return null;
}

/** Every bare specifier statically imported by the modules reachable from `entry`. */
function staticImports(entry: string): Map<string, string> {
  const found = new Map<string, string>();
  const seen = new Set<string>();
  const queue = [join(SRC, entry)];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, specifier] of readFileSync(file, 'utf8').matchAll(STATIC_IMPORT)) {
      if (specifier.startsWith('.')) {
        const next = resolveModule(file, specifier);
        if (next) queue.push(next);
      } else if (!found.has(specifier)) {
        found.set(specifier, file.slice(SRC.length + 1));
      }
    }
  }
  return found;
}

describe('optional peers', () => {
  test('the list is the one the manifest declares', () => {
    expect(OPTIONAL_PEERS.sort()).toEqual([
      '@hocuspocus/provider',
      '@huggingface/transformers',
      '@mlc-ai/web-llm',
      'y-prosemirror',
      'y-websocket',
      'yjs',
    ]);
  });

  for (const entry of ['react.ts', 'spellcheck.ts']) {
    test(`${entry} reaches none of them through a static import`, () => {
      const imports = staticImports(entry);
      const offenders = OPTIONAL_PEERS.filter((peer) =>
        [...imports.keys()].some(
          (specifier) => specifier === peer || specifier.startsWith(`${peer}/`)
        )
      ).map((peer) => `${peer} (imported by ${imports.get(peer)})`);
      expect(offenders).toEqual([]);
    });
  }
});
