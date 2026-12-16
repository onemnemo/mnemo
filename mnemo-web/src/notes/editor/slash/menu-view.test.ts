// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';

import { useSettingsStore } from '@/settings/store';

import { createMenuView, PREVIEW_SETTING, type MenuRow } from './menu-view';

const rows: MenuRow[] = [
  { key: 'Quote', group: 'Basic', tile: { icon: 'notes/quote' }, label: 'Quote', aside: '>' },
  { key: 'Text', group: 'Basic', tile: { icon: 'notes/text' }, label: 'Text' },
];

afterEach(() => {
  document.body.replaceChildren();
  useSettingsStore.setState({ values: {} });
});

function draw(options?: Parameters<typeof createMenuView>[2]): HTMLElement {
  const view = createMenuView((key) => key, 'List', options);
  view.render(rows, 0, () => undefined, () => undefined);
  return view.root;
}

describe('the menu view', () => {
  it('previews the current block and clears the panel when filtering leaves no rows', () => {
    const view = createMenuView((key) => key, 'List');
    const blocks = rows.map((row) => ({ ...row, description: row.label }));
    view.render(blocks, 0, () => undefined, () => undefined);
    expect(view.root.querySelector('[data-block="Quote"]')).toBeTruthy();
    view.select(1);
    expect(view.root.querySelector('.notes-slash-menu-caption')?.textContent).toBe('Text');
    view.render([], 0, () => undefined, () => undefined);
    expect(view.root.hasAttribute('data-preview')).toBe(false);
    expect(draw({ variant: 'symbols' }).querySelector('.notes-slash-menu-preview')).toBeNull();
  });

  it('draws the preview without a title, and hides it while the setting is off', () => {
    const view = createMenuView((key) => key, 'List');
    const blocks = rows.map((row) => ({ ...row, description: row.label }));
    view.render(blocks, 0, () => undefined, () => undefined);
    expect(view.root.hasAttribute('data-preview')).toBe(true);
    expect(view.root.querySelector('.notes-slash-menu-preview')?.textContent).toBe('Quote');

    useSettingsStore.setState({ values: { [PREVIEW_SETTING]: false } });
    view.select(1);
    expect(view.root.hasAttribute('data-preview')).toBe(false);

    useSettingsStore.setState({ values: { [PREVIEW_SETTING]: true } });
    view.select(1);
    expect(view.root.hasAttribute('data-preview')).toBe(true);
    expect(view.root.querySelector('[data-block="Text"]')).toBeTruthy();
  });

  it('draws the aside only on the row that has one', () => {
    const asides = [...draw().querySelectorAll('.notes-slash-menu-row-aside')].map((el) => el.textContent);
    expect(asides).toEqual(['>']);
  });

  it('adds a search field only when asked', () => {
    expect(createMenuView((key) => key, 'List').input).toBeNull();
    expect(createMenuView((key) => key, 'List', { search: { label: 'Search' } }).input?.placeholder).toBe('Search');
  });
});
