// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { createNoteSession } from '../../edit/session';
import { selectAll, orderedSids } from '../../selection/block-selection';
import { setBlockSelection } from '../../selection/block-selection-plugin';
import { useKeybindStore } from '@/keybinds/store';
import type { BlockMenuVerb } from '../chrome/block-menu-items';
import { blockMenuItems, runBlockVerb } from '../chrome/block-menu-items';
import { locateBlock } from '../chrome/block-commands';
import { undo } from '../history';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import type { BlockRegistry } from '../registry/build';
import type { DatabaseBlockServices } from '../registry/types';

type Blocks = Parameters<typeof buildNoteEditState>[0];

const confirmDelete = vi.fn<DatabaseBlockServices['confirmDelete']>();
const moveToTrash = vi.fn<DatabaseBlockServices['moveToTrash']>();
const copy = vi.fn<DatabaseBlockServices['copy']>();
const returned = vi.fn<DatabaseBlockServices['returned']>();
const views: EditorView[] = [];

beforeEach(() => {
  resetFixtureIds();
  useKeybindStore.getState().setKeybinds([]);
  confirmDelete.mockReset().mockResolvedValue(true);
  moveToTrash.mockReset().mockResolvedValue(undefined);
  returned.mockReset().mockResolvedValue(undefined);
  copy.mockReset().mockImplementation((ids) => Promise.resolve(new Map(ids.map((id) => [id, `${id}-copy`]))));
});

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

const text = (value: string): Blocks[number] => block('Text', [span(value)]);
const database = (id: string): Blocks[number] => block('Database', [span('')], { kind: 'database', databaseId: id });

function mount(...blocks: Blocks): { view: EditorView; registry: BlockRegistry } {
  const built = buildNoteEditState(blocks, { databaseBlocks: { confirmDelete, moveToTrash, copy, returned } });
  if (!built.ok) throw new Error('fixture did not build');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const view = new EditorView(container, { state: built.state });
  views.push(view);
  return { view, registry: built.registry };
}

/** Text blocks by their text, database blocks by `#` and the id. */
const shape = (view: EditorView) => shapeOf(view.state.doc);

function shapeOf(doc: PMNode): string[] {
  const out: string[] = [];
  doc.descendants((node) => {
    if (node.type.name === 'database') out.push(`#${String(node.attrs.databaseId)}`);
    else if (node.isTextblock && node.textContent !== '') out.push(node.textContent);
  });
  return out;
}

function press(view: EditorView, init: KeyboardEventInit): boolean {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  return view.someProp('handleKeyDown', (f) => f(view, event)) === true;
}

function run({ view, registry }: ReturnType<typeof mount>, index: number, id: string, done?: () => void): boolean {
  let pos = 0;
  for (let i = 0; i < index; i++) pos += view.state.doc.child(i).nodeSize;
  const node: PMNode = view.state.doc.child(index);
  const sid = String(node.attrs.sid);
  const entries = blockMenuItems({
    state: view.state,
    registry,
    node,
    location: locateBlock(view.state, registry, pos, sid),
    t: (_ns, key) => key,
  });
  const verb = entries.find((entry): entry is BlockMenuVerb => entry.kind === 'verb' && entry.id === id);
  if (!verb) throw new Error(`no ${id}`);
  return runBlockVerb(view, registry, { pos, sid }, verb, done);
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const typeAtStart = (view: EditorView, value: string) => view.dispatch(view.state.tr.insertText(value, 2));

describe('deleting a block that shows a database', () => {
  it('asks first and leaves the note alone when the answer is no', async () => {
    confirmDelete.mockResolvedValue(false);
    const mounted = mount(text('a'), database('db'));
    const done = vi.fn();
    expect(run(mounted, 1, 'delete', done)).toBe(true);
    expect(shape(mounted.view)).toEqual(['a', '#db']);
    await settled();
    expect(confirmDelete).toHaveBeenCalledWith(['db']);
    expect(shape(mounted.view)).toEqual(['a', '#db']);
    expect(moveToTrash).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
  });

  it('deletes the block after a yes and then moves the database', async () => {
    const mounted = mount(text('a'), database('db'));
    const done = vi.fn();
    moveToTrash.mockImplementation(() => {
      expect(shape(mounted.view)).toEqual(['a']);
      return Promise.resolve();
    });
    run(mounted, 1, 'delete', done);
    await settled();
    expect(moveToTrash).toHaveBeenCalledWith(['db'], expect.anything());
    expect(done).toHaveBeenCalledOnce();
  });

  it('asks for the key on a block selection too, and for every database in it', async () => {
    const { view, registry } = mount(text('a'), database('one'), text('b'), database('two'));
    setBlockSelection(view, selectAll(orderedSids(view.state.doc, registry)));
    expect(press(view, { key: 'Backspace' })).toBe(true);
    expect(shape(view)).toHaveLength(4);
    await settled();
    expect(confirmDelete).toHaveBeenCalledWith(['one', 'two']);
    expect(shape(view)).toEqual([]);
  });

  it('does not ask when another block still shows the database, or when no database is taken', () => {
    const twice = mount(text('a'), database('db'), database('db'));
    run(twice, 2, 'delete');
    expect(shape(twice.view)).toEqual(['a', '#db']);
    run(twice, 0, 'delete');
    expect(shape(twice.view)).toEqual(['#db']);
    expect(confirmDelete).not.toHaveBeenCalled();
  });

  it('deletes the block that is there when the answer comes, after edits above it', async () => {
    const mounted = mount(text('a'), database('db'), text('b'));
    run(mounted, 1, 'delete');
    typeAtStart(mounted.view, 'more ');
    await settled();
    expect(shape(mounted.view)).toEqual(['more a', 'b']);
  });

  it('takes what was selected at the key press when a copy lands while the question is open', async () => {
    let land = () => {};
    copy.mockImplementation(() => new Promise((resolve) => (land = () => resolve(new Map([['db', 'db-copy']])))));
    let answer: (yes: boolean) => void = () => {};
    confirmDelete.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { view, registry } = mount(text('a'), text('b'), database('db'));
    setBlockSelection(view, selectAll(orderedSids(view.state.doc, registry).slice(1, 3)));
    press(view, { key: 'd', ctrlKey: true });
    press(view, { key: 'Delete' });
    land();
    await settled();
    expect(shape(view)).toEqual(['a', 'b', '#db', 'b', '#db-copy']);
    answer(true);
    await settled();
    expect(shape(view)).toEqual(['a', 'b', '#db-copy']);
    expect(moveToTrash).toHaveBeenCalledWith(['db'], expect.anything());
  });

  it('asks once while the key is held, and again for a later delete', async () => {
    confirmDelete.mockResolvedValue(false);
    const { view, registry } = mount(text('a'), database('db'));
    setBlockSelection(view, selectAll(orderedSids(view.state.doc, registry).slice(1)));
    for (let i = 0; i < 3; i++) expect(press(view, { key: 'Delete', repeat: i > 0 })).toBe(true);
    await settled();
    expect(confirmDelete).toHaveBeenCalledOnce();
    press(view, { key: 'Delete' });
    await settled();
    expect(confirmDelete).toHaveBeenCalledTimes(2);
  });

  it('does nothing in a note closed while the question was open', async () => {
    const mounted = mount(text('a'), database('db'));
    run(mounted, 1, 'delete');
    mounted.view.destroy();
    await settled();
    expect(moveToTrash).not.toHaveBeenCalled();
  });
});

describe('putting the blocks back', () => {
  async function deleted(...blocks: Blocks) {
    const mounted = mount(...blocks);
    setBlockSelection(mounted.view, selectAll(orderedSids(mounted.view.state.doc, mounted.registry).slice(1, 3)));
    press(mounted.view, { key: 'Delete' });
    await settled();
    return { ...mounted, ...moveToTrash.mock.calls[0][1] };
  }

  it('returns everything the delete took when nothing was edited since', async () => {
    const { view, putBack } = await deleted(text('a'), text('b'), database('db'), text('c'));
    expect(shape(view)).toEqual(['a', 'c']);
    expect(putBack()).toBe(true);
    expect(shape(view)).toEqual(['a', 'b', '#db', 'c']);
  });

  it('returns the database below the block it followed after an edit, and keeps the edit', async () => {
    const { view, putBack } = await deleted(text('a'), database('one'), database('two'), text('c'));
    typeAtStart(view, 'new ');
    expect(putBack()).toBe(true);
    expect(shape(view)).toEqual(['new a', '#one', '#two', 'c']);
  });

  it('adds no second block when an undo in the note already returned it', async () => {
    const { view, putBack } = await deleted(text('a'), text('b'), database('db'), text('c'));
    undo(view.state, view.dispatch);
    typeAtStart(view, 'x');
    expect(putBack()).toBe(true);
    expect(shape(view)).toEqual(['xa', 'b', '#db', 'c']);
  });

  it('tells the app once when an undo returns the block, and not for other edits', async () => {
    const { view, isBack } = await deleted(text('a'), text('b'), database('db'), text('c'));
    typeAtStart(view, 'x');
    await Promise.resolve();
    expect([isBack('db'), returned.mock.calls.length]).toEqual([false, 0]);
    undo(view.state, view.dispatch);
    undo(view.state, view.dispatch);
    expect(shape(view)).toEqual(['a', 'b', '#db', 'c']);
    typeAtStart(view, 'y');
    await Promise.resolve();
    expect([isBack('db'), returned.mock.calls.length]).toEqual([true, 1]);
  });

  it('saves the note again when the undo comes after the save', async () => {
    const built = buildNoteEditState([text('a'), database('db')], { databaseBlocks: { confirmDelete, moveToTrash, copy, returned } });
    if (!built.ok) throw new Error('fixture did not build');
    const saved: string[][] = [];
    const session = createNoteSession({
      mount: document.body.appendChild(document.createElement('div')),
      noteId: 'note-1',
      sid: 'n0001',
      ver: 1,
      state: built.state,
      registry: built.registry,
      persist: (snapshot) => {
        saved.push(shapeOf(snapshot.doc));
        return Promise.resolve({ status: 'applied', ver: snapshot.ver + 1 });
      },
      autosave: { debounceMs: 60_000, maxWaitMs: 60_000 },
    });
    const save = async () => void (await session.flush());
    moveToTrash.mockImplementation(save);
    returned.mockImplementation(save);

    run({ view: session.view, registry: built.registry }, 1, 'delete');
    await settled();
    expect(saved).toEqual([['a']]);
    undo(session.view.state, session.view.dispatch);
    await settled();
    expect(saved).toEqual([['a'], ['a', '#db']]);
    await session.close();
  });

  it('says so when the note is closed', async () => {
    const { view, putBack } = await deleted(text('a'), text('b'), database('db'));
    view.destroy();
    expect(putBack()).toBe(false);
  });
});

describe('duplicating a block that shows a database', () => {
  it('inserts a block for the copy, not a second one for the same database', async () => {
    const mounted = mount(text('a'), database('db'), text('b'));
    const done = vi.fn();
    run(mounted, 1, 'duplicate', done);
    expect(done).not.toHaveBeenCalled();
    typeAtStart(mounted.view, 'more ');
    await settled();
    expect(shape(mounted.view)).toEqual(['more a', '#db', '#db-copy', 'b']);
    expect(done).toHaveBeenCalledOnce();
    expect(new Set(orderedSids(mounted.view.state.doc, mounted.registry)).size).toBe(4);
  });

  it('copies every database in a marked run once for the key', async () => {
    const { view, registry } = mount(text('a'), database('one'), database('two'), text('b'));
    setBlockSelection(view, selectAll(orderedSids(view.state.doc, registry).slice(0, 3)));
    expect(press(view, { key: 'd', ctrlKey: true })).toBe(true);
    await settled();
    expect(copy).toHaveBeenCalledExactlyOnceWith(['one', 'two']);
    expect(shape(view)).toEqual(['a', '#one', '#two', 'a', '#one-copy', '#two-copy', 'b']);
  });

  it('inserts nothing when a copy fails', async () => {
    copy.mockRejectedValue(new Error('refused'));
    const mounted = mount(text('a'), database('db'));
    run(mounted, 1, 'duplicate');
    await settled();
    expect(shape(mounted.view)).toEqual(['a', '#db']);
  });

  it('runs at once for a block with no database', () => {
    const { view } = mount(text('a'), database('db'));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    press(view, { key: 'd', ctrlKey: true });
    expect(shape(view)).toEqual(['a', 'a', '#db']);
    expect(copy).not.toHaveBeenCalled();
  });
});
