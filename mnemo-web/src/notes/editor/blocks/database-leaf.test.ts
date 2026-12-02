// @vitest-environment node

/**
 * A database block draws from its id and has no content of its own, so it never holds block children:
 * a child would sit in the document with nothing drawing it, selected and deleted along with the block.
 */

import { history, undo } from 'prosemirror-history';
import { EditorState, TextSelection } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';

import { sidsWithin } from '../../selection/block-selection';
import { block, span } from '../mapper/fixtures';
import { createDocumentMapper } from '../mapper/document';
import { createEditorSchema } from '../schema';
import { insertAtomicBlock } from './slash-insert';

const { schema, registry } = createEditorSchema();
const mapper = createDocumentMapper(schema, registry);

function names(node: { forEach(f: (child: { type: { name: string } }) => void): void }): string[] {
  const out: string[] = [];
  node.forEach((child) => out.push(child.type.name));
  return out;
}

describe('a stored database block that holds a child', () => {
  const stored = () => [
    block('Text', [span('above')]),
    block('Database', [], { kind: 'database', databaseId: 'db-1' }, { children: [block('Text', [span('kept')])] }),
    block('Text', [span('below')]),
  ];

  it('opens, with the child kept as the sibling that follows it', () => {
    const result = mapper.toDoc(stored());
    if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);

    expect(names(result.doc)).toEqual(['paragraph', 'database', 'paragraph', 'paragraph']);
    expect(result.doc.child(1).childCount).toBe(1);
    expect(result.doc.child(2).textContent).toBe('kept');
    expect(result.doc.child(3).textContent).toBe('below');
  });

  it('is written back without the child under the database', () => {
    const result = mapper.toDoc(stored());
    if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);

    const saved = mapper.fromDoc(result.doc);
    expect(saved.map((b) => b.type)).toEqual(['Text', 'Database', 'Text', 'Text']);
    expect(saved[1].children).toBeNull();
  });

  it('keeps a child found inside a list item as the sibling after the database', () => {
    const result = mapper.toDoc([
      block('BulletList', [span('item')], undefined, {
        children: [
          block('Database', [], { kind: 'database', databaseId: 'db-1' }, { children: [block('Text', [span('kept')])] }),
        ],
      }),
    ]);
    if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);

    expect(names(result.doc.child(0))).toEqual(['line', 'database', 'paragraph']);
  });

  it('is one block to the grip', () => {
    const result = mapper.toDoc(stored());
    if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);
    const database = result.doc.child(1);
    const pos = result.doc.child(0).nodeSize;

    expect(sidsWithin(result.doc, registry, pos, database)).toEqual([database.attrs.sid]);
  });
});

describe('the database slash row on a block that holds a list', () => {
  function open() {
    const opened = mapper.toDoc([
      block('BulletList', [span('')], undefined, { children: [block('BulletList', [span('nested')])] }),
    ]);
    if (!opened.ok) throw new Error(`quarantined: ${opened.reason.message}`);
    return EditorState.create({
      schema,
      doc: opened.doc,
      selection: TextSelection.create(opened.doc, 2),
      plugins: [history()],
    });
  }

  function insert(state: EditorState): EditorState {
    let next = state;
    insertAtomicBlock('database', { databaseId: 'db-new' })(state, (tr) => {
      next = state.apply(tr);
    });
    return next;
  }

  /** The nested item before the row ran: its ids, and the block that holds it. */
  function nestedBefore(state: EditorState) {
    const child = state.doc.child(0).child(1);
    return { id: child.attrs.id, sid: child.attrs.sid };
  }

  it('leaves the database without children and keeps them after it', () => {
    const next = insert(open());

    expect(() => next.doc.check()).not.toThrow();
    const database = next.doc.child(0);
    expect(database.type.name).toBe('database');
    expect(database.attrs.databaseId).toBe('db-new');
    expect(database.childCount).toBe(1);
    expect(next.doc.textContent).toContain('nested');
  });

  it('keeps the moved child id and sid, puts the caret in its line and undoes in one step', () => {
    const state = open();
    const before = nestedBefore(state);
    const next = insert(state);

    const moved = next.doc.child(1);
    expect(moved.textContent).toBe('nested');
    expect(moved.attrs.id).toBe(before.id);
    expect(moved.attrs.sid).toBe(before.sid);

    const { $from, empty } = next.selection;
    expect(empty).toBe(true);
    expect($from.parent.type.name).toBe('line');
    expect($from.node($from.depth - 1)).toBe(moved);

    let undone = next;
    expect(undo(next, (tr) => {
      undone = next.apply(tr);
    })).toBe(true);
    expect(undone.doc.eq(state.doc)).toBe(true);
    expect(undone.doc.child(0).child(1).attrs.id).toBe(before.id);
    expect(undone.doc.child(0).child(1).attrs.sid).toBe(before.sid);
    expect(undone.doc.childCount).toBe(1);
  });
});
