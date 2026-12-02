// @vitest-environment jsdom

/**
 * The two database slash rows: what each creates, what it inserts once the create returns, and what
 * it leaves alone when the create is refused or the caret has moved somewhere a database cannot go.
 */

import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { useToastStore } from '@/stores/toast';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { undo } from '../history';
import { block, span } from '../mapper/fixtures';
import type { DatabaseCreateServices, EditorServices, SlashInsertContext } from '../registry/types';
import { createEditorSchema } from '../schema';
import { createTable } from '../table/model';
import { resolveServices } from '../view/nodeviews';
import { slashMenuKey } from '../slash/slash-menu';
import { insertDatabaseInline, insertDatabasePage } from './slash-insert';

const { schema } = createEditorSchema();
const views: EditorView[] = [];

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

function creation(overrides: Partial<DatabaseCreateServices> = {}): DatabaseCreateServices & {
  createInline: ReturnType<typeof vi.fn>;
  createPage: ReturnType<typeof vi.fn>;
} {
  return {
    creationAllowed: () => true,
    createInline: vi.fn(() => Promise.resolve('db-new')),
    createPage: vi.fn(() => Promise.resolve('note-new')),
    ...overrides,
  } as never;
}

function withServices(databaseCreation: DatabaseCreateServices): EditorServices {
  return resolveServices({ databaseCreation });
}

/** One paragraph holding `text` and a state with the caret at its end: the state a row is picked in. */
function picked(text = '') {
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, schema.nodes.line.create(null, text ? schema.text(text) : null)),
  ]);
  let state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, 2 + text.length) });
  const dispatched: Transaction[] = [];
  return {
    get state() {
      return state;
    },
    dispatched,
    dispatch(tr: Transaction) {
      dispatched.push(tr);
      state = state.apply(tr);
    },
  };
}

function typesOf(state: EditorState): string[] {
  const out: string[] = [];
  state.doc.forEach((node) => out.push(node.type.name));
  return out;
}

describe('the inline database row', () => {
  it('creates once and inserts one database block with the id it was given', async () => {
    const picker = picked();
    const services = creation();
    const context: SlashInsertContext = { services: withServices(services), currentState: () => picker.state };

    await insertDatabaseInline(picker.state, picker.dispatch, context);

    expect(services.createInline).toHaveBeenCalledTimes(1);
    expect(services.createPage).not.toHaveBeenCalled();
    expect(typesOf(picker.state)).toEqual(['database', 'paragraph']);
    expect(picker.state.doc.firstChild!.attrs.databaseId).toBe('db-new');
    expect(picker.dispatched).toHaveLength(1);
  });

  it('puts the block after a line that has text', async () => {
    const picker = picked('keep me');
    const context: SlashInsertContext = { services: withServices(creation()), currentState: () => picker.state };
    await insertDatabaseInline(picker.state, picker.dispatch, context);
    expect(typesOf(picker.state)).toEqual(['paragraph', 'database', 'paragraph']);
    expect(picker.state.doc.firstChild!.textContent).toBe('keep me');
  });

  it('inserts nothing when the create is refused', async () => {
    const picker = picked();
    const services = creation({ createInline: vi.fn(() => Promise.reject(new Error('refused'))) });
    const context: SlashInsertContext = { services: withServices(services), currentState: () => picker.state };
    await insertDatabaseInline(picker.state, picker.dispatch, context);
    expect(picker.dispatched).toHaveLength(0);
    expect(typesOf(picker.state)).toEqual(['paragraph']);
  });

  it('does nothing when no creation service is mounted', async () => {
    const picker = picked();
    await insertDatabaseInline(picker.state, picker.dispatch, { services: resolveServices(), currentState: () => picker.state });
    await insertDatabaseInline(picker.state, picker.dispatch, undefined);
    expect(picker.dispatched).toHaveLength(0);
  });

  it('inserts nothing when the caret has moved into a table cell while the create was in flight', async () => {
    const built = buildNoteEditState([block('Text', [span('')])]);
    if (!built.ok) throw new Error('fixture did not build');
    const root = document.createElement('div');
    document.body.appendChild(root);
    const view = new EditorView(root, { state: built.state });
    views.push(view);

    let release: (id: string) => void = () => {};
    const services = creation({ createInline: vi.fn(() => new Promise<string>((resolve) => (release = resolve))) });
    const context: SlashInsertContext = { services: withServices(services), currentState: () => view.state };
    const pending = insertDatabaseInline(view.state, (tr) => view.dispatch(tr), context);

    // While the request runs the caret goes into a table in the second block.
    const table = createTable(schema);
    const at = view.state.doc.content.size;
    view.dispatch(view.state.tr.insert(at, table));
    let cellPos = -1;
    view.state.doc.descendants((node, pos) => {
      if (cellPos < 0 && node.type.name === 'tableCell') cellPos = pos;
      return cellPos < 0;
    });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, cellPos + 2)));
    const before = view.state.doc;

    release('db-late');
    await pending;
    expect(view.state.doc.eq(before)).toBe(true);
    expect(JSON.stringify(view.state.doc.toJSON())).not.toContain('db-late');
  });

  it('inserts nothing when the caret starts in a table cell, and never creates', async () => {
    const doc = schema.nodes.doc.create(null, [createTable(schema)]);
    let cellPos = -1;
    doc.descendants((node, pos) => {
      if (cellPos < 0 && node.type.name === 'tableCell') cellPos = pos;
      return cellPos < 0;
    });
    const state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, cellPos + 2) });
    const services = creation();
    const dispatch = vi.fn();
    await insertDatabaseInline(state, dispatch, { services: withServices(services), currentState: () => state });
    expect(services.createInline).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('the database page row', () => {
  it('creates a page database and inserts a Page block that points at the new note', async () => {
    const picker = picked();
    const services = creation();
    const context: SlashInsertContext = { services: withServices(services), currentState: () => picker.state };

    await insertDatabasePage(picker.state, picker.dispatch, context);

    expect(services.createPage).toHaveBeenCalledTimes(1);
    expect(services.createInline).not.toHaveBeenCalled();
    expect(typesOf(picker.state)).toEqual(['page', 'paragraph']);
    expect(picker.state.doc.firstChild!.attrs.referenceNoteId).toBe('note-new');
  });

  it('inserts nothing when the create is refused', async () => {
    const picker = picked();
    const services = creation({ createPage: vi.fn(() => Promise.reject(new Error('refused'))) });
    await insertDatabasePage(picker.state, picker.dispatch, { services: withServices(services), currentState: () => picker.state });
    expect(picker.dispatched).toHaveLength(0);
  });
});

describe('through the slash menu of a real editor', () => {
  function mount(services: DatabaseCreateServices) {
    const built = buildNoteEditState([block('Text', [span('')])], { databaseCreation: services });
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

  function press(view: EditorView, key: string): void {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    view.someProp('handleKeyDown', (handler) => handler(view, event));
  }

  /** Types the query after a slash, moves down to the named row, and picks it. */
  function pickByKey(view: EditorView, query: string, row: string): void {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    type(view, `/${query}`);
    const keys = [...document.querySelectorAll<HTMLElement>('.notes-slash-menu-row')].map((el) => el.dataset.row);
    const at = keys.indexOf(row);
    if (at < 0) throw new Error(`no row ${row} in ${keys.join(', ')}`);
    for (let i = 0; i < at; i += 1) press(view, 'ArrowDown');
    press(view, 'Enter');
  }

  it('is picked once and inserts one database block, which one undo takes away', async () => {
    const services = creation();
    const view = mount(services);
    expect(slashMenuKey.getState(view.state)).toBeNull();

    pickByKey(view, 'database', 'DatabaseInline');
    await vi.waitFor(() => expect(typesOf(view.state)).toContain('database'));

    expect(services.createInline).toHaveBeenCalledTimes(1);
    expect(typesOf(view.state).filter((name) => name === 'database')).toHaveLength(1);
    expect(view.state.doc.child(0).textContent).toBe('');
    expect(view.state.doc.child(0).attrs.databaseId).toBe('db-new');

    // Before autosave has run, one undo takes the block away.
    undo(view.state, view.dispatch);
    expect(typesOf(view.state)).not.toContain('database');
  });

  it('inserts nothing and throws nothing when the create finishes after the note was closed', async () => {
    let release: (id: string) => void = () => {};
    const services = creation({ createInline: vi.fn(() => new Promise<string>((resolve) => (release = resolve))) });
    const view = mount(services);
    const unhandled: unknown[] = [];
    const record = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', record);
    try {
      pickByKey(view, 'database', 'DatabaseInline');
      expect(services.createInline).toHaveBeenCalledTimes(1);

      view.destroy();
      release('db-late');
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      process.off('unhandledRejection', record);
    }

    expect(unhandled).toEqual([]);
    expect(JSON.stringify(view.state.doc.toJSON())).not.toContain('db-late');
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('inserts a Page block under the current note for the database page row', async () => {
    const services = creation();
    const view = mount(services);
    pickByKey(view, 'database', 'DatabasePage');
    await vi.waitFor(() => expect(typesOf(view.state)).toContain('page'));
    expect(services.createPage).toHaveBeenCalledTimes(1);
    expect(view.state.doc.child(0).attrs.referenceNoteId).toBe('note-new');
  });
});
