/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatShortcut } from './platform';

describe('formatShortcut', () => {
  test('keeps the modifier names outside macOS', () => {
    // The test runtime has no Mac user agent.
    expect(formatShortcut('Ctrl+Shift+8')).toBe('Ctrl+Shift+8');
    expect(formatShortcut('CmdOrCtrl+Enter')).toBe('Ctrl+Enter');
  });
});

describe('shortcut hints are written in the portable form', () => {
  // A hint written as "⌘O" is shown as-is on Windows and Linux, where the key
  // is Ctrl. Hints go through formatShortcut, which draws the Mac glyphs
  // itself, so the sources must not carry them.
  const SOURCES = ['../components/DocxEditor.tsx', '../components/ui/ListButtons.tsx'];

  for (const file of SOURCES) {
    test(file, () => {
      const source = readFileSync(join(__dirname, file), 'utf8');
      const hardCoded = source
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => !line.startsWith('//') && !line.startsWith('*'))
        .filter((line) => /shortcut: ['"`][^'"`]*[⌘⇧⌥]|\(⌘[^)]*\)/.test(line));
      expect(hardCoded).toEqual([]);
    });
  }
});
