/*
 * Copyright (c) 2026 Casual Office. All rights reserved.
 */

import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { PAGE_CLASS_NAMES, renderPage, type HeaderFooterContent } from '../renderPage';
import type { Page } from '../../layout-engine/types';

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

const page: Page = {
  number: 1,
  fragments: [],
  margins: { top: 96, right: 96, bottom: 96, left: 96, header: 48, footer: 48 },
  size: { w: 816, h: 1056 },
};
const empty: HeaderFooterContent = { blocks: [], measures: [], height: 20 };
const footnoteArea = [{ id: 1, displayNumber: '1', text: 'A note.' }];

function titles(options: Parameters<typeof renderPage>[2]) {
  const el = renderPage(page, { pageNumber: 1, totalPages: 1, section: 'body' }, options);
  return {
    header: el.querySelector(`.${PAGE_CLASS_NAMES.header}`)?.getAttribute('title'),
    footer: el.querySelector(`.${PAGE_CLASS_NAMES.footer}`)?.getAttribute('title'),
    footnote: el.querySelector('.layout-footnote-area [title]')?.getAttribute('title'),
  };
}

describe('edit hints on the page regions', () => {
  const content = { headerContent: empty, footerContent: empty, footnoteArea };

  test('are English when the caller passes none', () => {
    expect(titles({ ...content, document })).toEqual({
      header: 'Double-click to edit header',
      footer: 'Double-click to edit footer',
      footnote: 'Double-click to edit footnote',
    });
  });

  test("are the caller's strings when given", () => {
    const editHints = { header: 'En-tête', footer: 'Pied de page', footnote: 'Note' };
    expect(titles({ ...content, document, editHints })).toEqual(editHints);
  });

  test('fall back one by one', () => {
    expect(titles({ ...content, document, editHints: { footer: 'Pied de page' } })).toEqual({
      header: 'Double-click to edit header',
      footer: 'Pied de page',
      footnote: 'Double-click to edit footnote',
    });
  });
});
