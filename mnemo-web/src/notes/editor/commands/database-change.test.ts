// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { clearStashedSlice } from '../../clipboard/internal-buffer';
import { createNoteSession } from '../../edit/session';
import { selectAll, orderedSids } from '../../selection/block-selection';
import { getBlockSelection, setBlockSelection } from '../../selection/block-selection-plugin';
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
const shownElsewhere = vi.fn<DatabaseBlockServices['shownElsewhere']>();
const returned = vi.fn<DatabaseBlockServices['returned']>();
const views: EditorView[] = [];

beforeEach(() => {
  resetFixtureIds();
  useKeybindStore.getState().setKeybinds([]);
  confirmDelete.mockReset().mockResolvedValue(true);
  moveToTrash.mockReset().mockResolvedValue(undefined);
  returned.mockReset().mockResolvedValue(undefined);
  shownElsewhere.mockReset().mockResolvedValue(new Set());
  copy.mockReset().mockImplementation((ids) => Promise.resolve(new Map(ids.map((id) => [id, `${id}-copy`]))));
});

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

const text = (value: string): Blocks[number] => block('Text', [span(value)]);
const database = (id: string): Blocks[number] => block('Database', [span('')], { kind: 'database', databaseId: id });

function mount(...blocks: Blocks): { view: EditorView; registry: BlockRegistry } {
  const built = buildNoteEditState(blocks, { databaseBlocks: { confirmDelete, moveToTrash, shownElsewhere, copy, returned } });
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

function openSession(...blocks: Blocks) {
  const built = buildNoteEditState(blocks, { databaseBlocks: { confirmDelete, moveToTrash, shownElsewhere, copy, returned } });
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
  return { session, saved, view: session.view, registry: built.registry };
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
    const { session, saved, view, registry } = openSession(text('a'), database('db'));
    const save = async () => void (await session.flush());
    moveToTrash.mockImplementation(save);
    returned.mockImplementation(save);

    run({ view, registry }, 1, 'delete');
    await settled();
    expect(saved).toEqual([['a']]);
    undo(view.state, view.dispatch);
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

describe('editing the end of a note after a database went to Trash', () => {
  const caretAtEnd = (view: EditorView) => view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));

  it.each<[string, Blocks, (view: EditorView, registry: BlockRegistry) => void]>([
    [
      'the last block is deleted',
      [text('a'), database('db'), text('b'), text('c')],
      (view, registry) => {
        setBlockSelection(view, selectAll(orderedSids(view.state.doc, registry).slice(-1)));
        press(view, { key: 'Delete' });
      },
    ],
    [
      'Backspace removes an empty last line',
      [text('a'), database('db'), text('b'), text('')],
      (view) => {
        caretAtEnd(view);
        press(view, { key: 'Backspace' });
      },
    ],
    [
      'an Enter in the last line is undone',
      [text('a'), database('db'), text('b')],
      (view) => {
        caretAtEnd(view);
        press(view, { key: 'Enter' });
        expect(view.state.doc.childCount).toBe(3);
        undo(view.state, view.dispatch);
      },
    ],
  ])('saves the note after %s', async (_name, blocks, edit) => {
    const { session, view, registry } = openSession(...blocks);
    run({ view, registry }, 1, 'delete');
    await settled();
    await session.flush();
    const { rev } = session.authority.status();

    edit(view, registry);
    expect(view.state.doc.childCount).toBe(2);
    expect(session.authority.status().rev).toBeGreaterThan(rev);
    expect(await session.close()).toMatchObject({ status: 'saved' });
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

describe('pasting a block that shows a database', () => {
  type Mounted = ReturnType<typeof mount>;

  beforeEach(() => clearStashedSlice());

  function clipboard(): DataTransfer {
    const store = new Map<string, string>();
    return {
      getData: (type: string) => store.get(type) ?? '',
      setData: (type: string, value: string) => void store.set(type, value),
      files: [],
      items: [],
      types: [],
    } as unknown as DataTransfer;
  }

  /** Copies or cuts top-level blocks as the key does. */
  function take(verb: 'copy' | 'cut', { view, registry }: Mounted, from: number, to = from + 1): DataTransfer {
    setBlockSelection(view, selectAll(orderedSids(view.state.doc, registry).slice(from, to)));
    const data = clipboard();
    const event = new Event(verb, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    view.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    return data;
  }

  function paste({ view }: Mounted, data: DataTransfer): void {
    const event = { clipboardData: data, preventDefault: () => {} } as unknown as ClipboardEvent;
    expect(view.someProp('handlePaste', (f) => f(view, event, view.state.doc.slice(0, 0)))).toBe(true);
  }

  function caretAtEndOf({ view }: Mounted, value: string): void {
    let at = 0;
    view.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === value) at = pos + 1 + value.length;
    });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
  }

  const count = (view: EditorView, name: string) => shape(view).filter((entry) => entry === name).length;

  it('pastes a copy while the original is still in the note', async () => {
    const note = mount(text('a'), database('db'), text('b'));
    const data = take('copy', note, 1);
    caretAtEndOf(note, 'b');
    paste(note, data);
    await settled();
    expect(shape(note.view)).toEqual(['a', '#db', 'b', '#db-copy']);
    expect(copy).toHaveBeenCalledExactlyOnceWith(['db']);
    expect(shownElsewhere).not.toHaveBeenCalled();
    undo(note.view.state, note.view.dispatch);
    expect(shape(note.view)).toEqual(['a', '#db', 'b']);
  });

  it('moves a database that was cut, and copies it for the next paste', async () => {
    const note = mount(text('a'), database('db'), text('b'));
    const data = take('cut', note, 1);
    expect(shape(note.view)).toEqual(['a', 'b']);
    expect(confirmDelete).not.toHaveBeenCalled();
    caretAtEndOf(note, 'b');
    paste(note, data);
    await settled();
    expect(shape(note.view)).toEqual(['a', 'b', '#db']);
    expect(copy).not.toHaveBeenCalled();
    expect(returned).toHaveBeenCalledOnce();

    caretAtEndOf(note, 'a');
    paste(note, data);
    await settled();
    expect(shape(note.view)).toEqual(['a', '#db-copy', 'b', '#db']);
  });

  it('moves a cut database once when two pastes follow each other without a pause', async () => {
    const from = mount(text('a'), database('db'));
    const to = mount(text('x'));
    const data = take('cut', from, 1);
    // The second note asks after the first paste is stored, and the first note then shows the database.
    returned.mockImplementation(() => {
      shownElsewhere.mockResolvedValue(new Set(['db']));
      return Promise.resolve();
    });
    caretAtEndOf(from, 'a');
    caretAtEndOf(to, 'x');
    paste(from, data);
    paste(from, data);
    paste(to, data);
    await settled();
    expect([count(from.view, '#db'), count(from.view, '#db-copy')]).toEqual([1, 1]);
    expect(shape(to.view)).toEqual(['x', '#db-copy']);
  });

  it('copies a database another note still shows', async () => {
    shownElsewhere.mockResolvedValue(new Set(['one']));
    const data = take('copy', mount(text('a'), database('one'), database('two')), 0, 3);
    const to = mount(text('x'));
    caretAtEndOf(to, 'x');
    paste(to, data);
    await settled();
    expect(shownElsewhere).toHaveBeenCalledExactlyOnceWith(['one', 'two']);
    expect(copy).toHaveBeenCalledExactlyOnceWith(['one']);
    expect(shape(to.view)).toEqual(['x', 'a', '#one-copy', '#two']);
  });

  it('copies after all when an undo returns the cut block during the wait', async () => {
    const note = mount(text('a'), database('db'), text('b'));
    const data = take('cut', note, 1);
    shownElsewhere.mockImplementation(() => {
      undo(note.view.state, note.view.dispatch);
      return Promise.resolve(new Set());
    });
    paste(note, data);
    await settled();
    expect([count(note.view, '#db'), count(note.view, '#db-copy')]).toEqual([1, 1]);
  });

  it('inserts nothing when the copy fails, and the next paste works', async () => {
    copy.mockRejectedValueOnce(new Error('refused'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const note = mount(text('a'), database('db'), text('b'));
    const data = take('copy', note, 1);
    caretAtEndOf(note, 'b');
    paste(note, data);
    await settled();
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
    expect(shape(note.view)).toEqual(['a', '#db', 'b']);
    paste(note, data);
    await settled();
    expect(shape(note.view)).toEqual(['a', '#db', 'b', '#db-copy']);
  });

  it('copies when only the HTML of an earlier run is on the clipboard', async () => {
    const note = mount(text('a'), database('db'), text('b'));
    const html = take('copy', note, 1).getData('text/html');
    clearStashedSlice();
    const data = clipboard();
    data.setData('text/html', html);
    caretAtEndOf(note, 'b');
    paste(note, data);
    await settled();
    expect(shape(note.view)).toEqual(['a', '#db', 'b', '#db-copy']);
  });

  it('keeps the database when the paste replaces its own block', () => {
    const note = mount(text('a'), database('db'), text('b'));
    paste(note, take('copy', note, 1));
    expect(shape(note.view)).toEqual(['a', '#db', 'b']);
    expect(copy).not.toHaveBeenCalled();
  });

  describe('while the copy is made', () => {
    let land = () => {};

    /** Copies the database and pastes it after `b`. The copy is ready when `land` is called. */
    function waiting(...blocks: Blocks): Mounted {
      copy.mockImplementation((ids) => new Promise((resolve) => (land = () => resolve(new Map(ids.map((id) => [id, `${id}-copy`]))))));
      const note = mount(...blocks);
      const data = take('copy', note, blocks.findIndex((entry) => entry.type === 'Database'));
      caretAtEndOf(note, 'b');
      paste(note, data);
      return note;
    }

    async function landed(): Promise<void> {
      await settled();
      land();
      await settled();
    }

    it('keeps text that was selected in the meantime', async () => {
      const note = waiting(text('a'), database('db'), text('b'), text('typed since'));
      caretAtEndOf(note, 'typed since');
      const { to } = note.view.state.selection;
      note.view.dispatch(note.view.state.tr.setSelection(TextSelection.create(note.view.state.doc, to - 5, to)));
      await landed();
      expect(shape(note.view)).toEqual(['a', '#db', 'b', '#db-copy', 'typed since']);
      const { from, to: end } = note.view.state.selection;
      expect(note.view.state.doc.textBetween(from, end)).toBe('since');
    });

    it('keeps blocks that were selected in the meantime, and their selection', async () => {
      const note = waiting(text('a'), database('db'), text('b'), database('other'));
      const all = selectAll(orderedSids(note.view.state.doc, note.registry));
      setBlockSelection(note.view, all);
      await landed();
      expect(shape(note.view)).toEqual(['a', '#db', 'b', '#db-copy', '#other']);
      expect(getBlockSelection(note.view.state).selected).toEqual(all.selected);
    });

    it('does not split what is typed on through it', async () => {
      const note = waiting(text('a'), database('db'), text('b'), text('next'));
      note.view.dispatch(note.view.state.tr.insertText(' hel'));
      await landed();
      note.view.dispatch(note.view.state.tr.insertText('lo'));
      expect(shape(note.view)).toEqual(['a', '#db', 'b hello', '#db-copy', 'next']);
    });

    it('lands where it was made after edits above it', async () => {
      const note = waiting(text('a'), database('db'), text('b'), text('c'));
      typeAtStart(note.view, 'more ');
      await landed();
      expect(shape(note.view)).toEqual(['more a', '#db', 'b', '#db-copy', 'c']);
    });

    it('keeps the caret when it lands in the middle of the line that is typed in', async () => {
      const note = waiting(text('a'), database('db'), text('b'), text('next'));
      note.view.dispatch(note.view.state.tr.insertText('efore after'));
      await landed();
      const data = take('copy', note, 1);
      caretAtEndOf(note, 'before after');
      const middle = note.view.state.selection.from - ' after'.length;
      note.view.dispatch(note.view.state.tr.setSelection(TextSelection.create(note.view.state.doc, middle)));
      paste(note, data);
      note.view.dispatch(note.view.state.tr.insertText(' it'));
      await landed();
      note.view.dispatch(note.view.state.tr.insertText('s end'));
      expect(shape(note.view)).toEqual(['a', '#db', 'before its end', '#db-copy', ' after', '#db-copy', 'next']);
    });

    it('lands between the blocks around it when its own block was deleted', async () => {
      const note = waiting(text('a'), database('db'), database('two'), text('b'), text('c'));
      const { $from } = note.view.state.selection;
      note.view.dispatch(note.view.state.tr.delete($from.before(1), $from.after(1)));
      caretAtEndOf(note, 'c');
      note.view.dispatch(note.view.state.tr.insertText('x'));
      await landed();
      expect(shape(note.view)).toEqual(['a', '#db', '#two', '#db-copy', 'cx']);
    });

    it('lands below the blocks that were selected for it', async () => {
      const note = mount(text('a'), database('db'), text('b'), text('c'), text('d'));
      const data = take('copy', note, 1);
      caretAtEndOf(note, 'a');
      setBlockSelection(note.view, selectAll(orderedSids(note.view.state.doc, note.registry).slice(3, 4)));
      paste(note, data);
      caretAtEndOf(note, 'b');
      note.view.dispatch(note.view.state.tr.insertText('x'));
      await settled();
      expect(shape(note.view)).toEqual(['a', '#db', 'bx', 'c', '#db-copy', 'd']);
    });
  });

  describe('two pastes in a row', () => {
    beforeEach(() => {
      copy.mockImplementationOnce((ids) => Promise.resolve(new Map(ids.map((id) => [id, 'first']))));
      copy.mockImplementationOnce((ids) => Promise.resolve(new Map(ids.map((id) => [id, 'second']))));
    });

    const type = ({ view }: Mounted, value: string) => view.dispatch(view.state.tr.insertText(value));

    it('stay in order when something is typed between them', async () => {
      const note = mount(text('a'), database('db'), text('b'), text('c'));
      const data = take('copy', note, 1);
      caretAtEndOf(note, 'b');
      paste(note, data);
      type(note, 'x');
      paste(note, data);
      await settled();
      type(note, 'y');
      expect(shape(note.view)).toEqual(['a', '#db', 'bxy', '#first', '#second', 'c']);
    });

    it('stay in order when something is typed after both', async () => {
      const note = mount(text('a'), database('db'), text('b'), text('c'));
      const data = take('copy', note, 1);
      caretAtEndOf(note, 'b');
      paste(note, data);
      paste(note, data);
      type(note, 'x');
      await settled();
      expect(shape(note.view)).toEqual(['a', '#db', 'bx', '#first', '#second', 'c']);
    });

    it('stay in order in the middle of a line', async () => {
      const note = mount(text('a'), database('db'), text('hello world'), text('c'));
      const data = take('copy', note, 1);
      caretAtEndOf(note, 'hello world');
      const middle = note.view.state.selection.from - ' world'.length;
      note.view.dispatch(note.view.state.tr.setSelection(TextSelection.create(note.view.state.doc, middle)));
      paste(note, data);
      type(note, 'x');
      paste(note, data);
      await settled();
      type(note, 'y');
      expect(shape(note.view)).toEqual(['a', '#db', 'helloxy', '#first', '#second', ' world', 'c']);
    });

    it('land where each was made', async () => {
      const note = mount(text('a'), database('db'), text('b'), text('c'));
      const data = take('copy', note, 1);
      caretAtEndOf(note, 'b');
      paste(note, data);
      caretAtEndOf(note, 'c');
      paste(note, data);
      caretAtEndOf(note, 'b');
      await settled();
      expect(shape(note.view)).toEqual(['a', '#db', 'b', '#first', 'c', '#second']);
    });

    it('come one after the other, with the caret after both', async () => {
      const note = mount(text('a'), database('db'), text('b'), text('c'));
      const data = take('copy', note, 0, 2);
      caretAtEndOf(note, 'b');
      paste(note, data);
      paste(note, data);
      await settled();
      expect(shape(note.view)).toEqual(['a', '#db', 'b', 'a', '#first', 'a', '#second', 'c']);
      expect(note.view.state.selection.from).toBeGreaterThan(note.view.state.doc.content.size - 8);
    });
  });

  it('puts nothing in a note closed during the wait', async () => {
    const note = mount(text('a'), database('db'));
    const data = take('cut', note, 1);
    paste(note, data);
    note.view.destroy();
    await settled();
    expect(returned).not.toHaveBeenCalled();
  });
});
