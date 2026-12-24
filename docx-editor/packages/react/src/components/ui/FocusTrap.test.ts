/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { canTakeFocusBack, findEditingSurface } from './FocusTrap';

beforeAll(() => {
  GlobalRegistrator.register();
});
afterAll(async () => {
  await GlobalRegistrator.unregister();
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('FocusTrap — where focus returns', () => {
  test('an element still in the page takes focus back', () => {
    const button = document.createElement('button');
    document.body.appendChild(button);
    expect(canTakeFocusBack(button)).toBe(true);
  });

  test('a removed element, the body and nothing at all do not', () => {
    const item = document.createElement('button');
    document.body.appendChild(item);
    item.remove();
    expect(canTakeFocusBack(item)).toBe(false);
    expect(canTakeFocusBack(document.body)).toBe(false);
    expect(canTakeFocusBack(null)).toBe(false);
  });

  test('the fallback is the editable surface of the editor the trap sits in', () => {
    document.body.innerHTML = `
      <div id="other"><div contenteditable="true" id="other-surface"></div></div>
      <div id="editor">
        <div class="pages"><div contenteditable="true" id="surface"></div></div>
        <div class="dialogs"><div id="trap"><input /></div></div>
      </div>`;
    const trap = document.getElementById('trap') as HTMLElement;
    expect(findEditingSurface(trap)?.id).toBe('surface');
  });

  test('an editable inside the trap itself is not a fallback', () => {
    document.body.innerHTML = `<div id="trap"><div contenteditable="true"></div></div>`;
    expect(findEditingSurface(document.getElementById('trap') as HTMLElement)).toBeNull();
  });
});

describe('every dialog is keyboard-contained', () => {
  // A component that renders role="dialog" must either sit on the shared
  // <Dialog> shell or wrap itself in <FocusTrap>: otherwise focus stays in the
  // document behind it and Tab never reaches its controls. The listed
  // exception is deliberately non-modal — it works alongside the text.
  const NON_MODAL = new Set(['FindReplaceDialog.tsx']);
  const dir = join(__dirname, '..', 'dialogs');

  for (const file of readdirSync(dir).filter((f) => f.endsWith('Dialog.tsx'))) {
    test(file, () => {
      const source = readFileSync(join(dir, file), 'utf8');
      if (!/role="dialog"/.test(source) || NON_MODAL.has(file)) return;
      expect(/<FocusTrap[\s>]/.test(source)).toBe(true);
    });
  }
});
