/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

import { describe, test, expect } from 'bun:test';
import { getDefaultShortcuts, withoutDisabledFeatures } from './KeyboardShortcutsDialog';
import { DOCX_FEATURE_IDS, disabledFeatureSet } from '../features';
import en from '../../../i18n/en.json';

const ids = (features?: Record<string, boolean>) =>
  withoutDisabledFeatures(getDefaultShortcuts(), disabledFeatureSet(features)).map((s) => s.id);

describe('keyboard shortcuts dialog — feature gating', () => {
  test('lists every shortcut when the host disables nothing', () => {
    expect(ids()).toEqual(getDefaultShortcuts().map((s) => s.id));
    expect(ids()).toContain('dictionary');
    expect(ids()).toContain('document-outline');
  });

  test('drops the Dictionary shortcut with online lookups', () => {
    const listed = ids({ onlineLookups: false });
    expect(listed).not.toContain('dictionary');
    expect(listed.length).toBe(getDefaultShortcuts().length - 1);
  });

  test('drops the outline shortcut with the outline', () => {
    expect(ids({ outline: false })).not.toContain('document-outline');
  });

  test('a feature left on, or an unrelated one switched off, hides nothing', () => {
    expect(ids({ onlineLookups: true })).toContain('dictionary');
    expect(ids({ reportIssue: false }).length).toBe(getDefaultShortcuts().length);
  });

  test('host shortcuts can be bound to a feature too', () => {
    const custom = [
      { id: 'x', name: 'X', description: '', keys: 'Ctrl+J', category: 'other' as const },
      {
        id: 'y',
        name: 'Y',
        description: '',
        keys: 'Ctrl+L',
        category: 'other' as const,
        feature: 'ruler' as const,
      },
    ];
    expect(withoutDisabledFeatures(custom, new Set(['ruler'])).map((s) => s.id)).toEqual(['x']);
  });

  test('every feature a shortcut names is a declared feature id', () => {
    for (const s of getDefaultShortcuts()) {
      if (s.feature) expect(DOCX_FEATURE_IDS).toContain(s.feature);
    }
  });
});

describe('keyboard shortcuts dialog — translations', () => {
  const lookup = (key: string) =>
    key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], en);

  test('every default shortcut has a name and a description key present in en.json', () => {
    for (const s of getDefaultShortcuts()) {
      expect(typeof lookup(s.nameKey as string)).toBe('string');
      expect(typeof lookup(s.descriptionKey as string)).toBe('string');
    }
  });
});
