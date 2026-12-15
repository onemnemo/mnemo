// @vitest-environment jsdom

/**
 * The database rows are offered only while creation is allowed, and both menus ask again each time
 * they open, so a settings change shows at the next menu without reopening the note.
 */

import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, span } from '../mapper/fixtures';
import type { EditorServices } from '../registry/types';
import { openInsertMenu } from './insert-menu';

const views: EditorView[] = [];
const anchor = { top: 100, bottom: 124, left: 40, right: 64 };

beforeAll(() => {
  (document as Document & { elementFromPoint: () => Element | null }).elementFromPoint = () => null;
  Element.prototype.scrollIntoView = function scrollIntoView(): void {
    // no layout to scroll
  };
});

afterEach(() => {
  while (views.length > 0) views.pop()!.destroy();
  document.body.replaceChildren();
});

function mount(creation: boolean): EditorView {
  const services: Partial<EditorServices> | undefined = creation
    ? {
        databaseCreation: {
          createInline: () => Promise.resolve('db'),
          createPage: () => Promise.resolve('note'),
        },
      }
    : undefined;
  const built = buildNoteEditState([block('Text', [span('')])], services);
  if (!built.ok) throw new Error('fixture did not build');
  const root = document.createElement('div');
  document.body.appendChild(root);
  const view = new EditorView(root, { state: built.state });
  views.push(view);
  return view;
}

function type(view: EditorView, text: string): void {
  for (const character of text) {
    const { from, to } = view.state.selection;
    const handled = view.someProp('handleTextInput', (handler) => handler(view, from, to, character, () => view.state.tr));
    if (!handled) view.dispatch(view.state.tr.insertText(character, from, to));
  }
}

function rowKeys(): string[] {
  return [...document.querySelectorAll<HTMLElement>('.notes-slash-menu:not([data-hidden]) .notes-slash-menu-row')].map(
    (row) => row.dataset.row ?? '',
  );
}

function openSlash(view: EditorView, query: string): string[] {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
  type(view, `/${query}`);
  return rowKeys();
}

function closeSlash(view: EditorView): void {
  view.dispatch(view.state.tr.delete(2, view.state.doc.child(0).nodeSize - 2));
}

function openGutter(view: EditorView, query: string): string[] {
  openInsertMenu(view, anchor, 0);
  const input = document.querySelector<HTMLInputElement>('.notes-slash-menu:not([data-hidden]) input')!;
  input.value = query;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const keys = rowKeys();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  return keys;
}

describe('the slash menu', () => {
  it('offers the inline row first and then the page row', () => {
    const view = mount(true);
    const keys = openSlash(view, 'database');
    expect(keys).toEqual(['DatabaseInline', 'DatabasePage']);
  });

  it('finds both rows from /table, beside the table row', () => {
    const view = mount(true);
    const keys = openSlash(view, 'table');
    expect(keys).toContain('Table');
    expect(keys).toContain('DatabaseInline');
    expect(keys).toContain('DatabasePage');
  });

  it('offers the rows again each time the menu opens', () => {
    const view = mount(true);
    expect(openSlash(view, 'database')).toEqual(['DatabaseInline', 'DatabasePage']);
    closeSlash(view);
    expect(openSlash(view, 'database')).toEqual(['DatabaseInline', 'DatabasePage']);
  });

  it('offers neither row where no creation service is mounted', () => {
    const view = mount(false);
    expect(openSlash(view, 'database')).toEqual([]);
  });
});

describe('the gutter insert menu', () => {
  it('offers both rows where a creation service is mounted', () => {
    const view = mount(true);
    expect(openGutter(view, 'database')).toEqual(['DatabaseInline', 'DatabasePage']);
  });

  it('offers neither row where no creation service is mounted', () => {
    const view = mount(false);
    expect(openGutter(view, 'database')).toEqual([]);
  });

  it('finds the rows from table too', () => {
    const view = mount(true);
    const keys = openGutter(view, 'table');
    expect(keys).toEqual(expect.arrayContaining(['Table', 'DatabaseInline', 'DatabasePage']));
  });
});
