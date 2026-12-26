// Skipped unless MNEMO_CORPUS_DB names a copy of a profile database.

import { describe, expect, it } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorState } from 'prosemirror-state';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { parseBlock } from '../../model/wire';
import type { Block } from '../../model/types';
import { storedBlocks } from '../corpus-blocks';
import { undo } from '../history';
import { block, span } from '../mapper/fixtures';
import { splitBlockIntoColumnsTransaction } from './block-move';

const dbPath = process.env.MNEMO_CORPUS_DB;
const sqlite = dbPath ? await import('node:sqlite') : null;

const PER_NOTE = 40;

function loadNotes(path: string): { key: string; blocks: Block[] }[] {
  if (!sqlite) return [];
  const db = new sqlite.DatabaseSync(path, { readOnly: true });
  const rows = db.prepare("SELECT Key, Value FROM Storage WHERE Key LIKE 'note_%'").all() as {
    Key: string;
    Value: string;
  }[];
  const notes: { key: string; blocks: Block[] }[] = [];
  for (const row of rows) {
    if (!/^note_[0-9a-f-]{36}$/i.test(row.Key)) continue;
    const note = JSON.parse(row.Value) as { Blocks?: unknown };
    const blocks = storedBlocks(db, row.Key.slice('note_'.length), note.Blocks);
    if (blocks) notes.push({ key: row.Key, blocks: blocks.map((b) => parseBlock(b)) });
  }
  db.close();
  return notes;
}

const CRLF = /\r\n/g;
const containers = new Set(['twoColumn', 'columnGroup', 'line', 'tableRow']);

function unnamedBlocks(doc: PMNode): Set<string> {
  const ids = new Set<string>();
  doc.descendants((node) => {
    if (node.attrs.sid === '' && node.attrs.id) ids.add(String(node.attrs.id));
  });
  return ids;
}

// The identity plugin fills missing short IDs on the first edit and again on undo.
// Only those fields can differ. The original block IDs still distinguish repeated text.
function comparable(state: EditorState, unnamed: ReadonlySet<string>): PMNode {
  if (unnamed.size === 0) return state.doc;
  const tr = state.tr;
  state.doc.descendants((node, pos) => {
    if (node.attrs.sid && unnamed.has(String(node.attrs.id))) tr.setNodeMarkup(pos, undefined, { ...node.attrs, sid: '' });
  });
  return tr.doc;
}

function leaves(doc: PMNode): string[] {
  const out: string[] = [];
  doc.descendants((node) => {
    if (node.attrs.sid === undefined || containers.has(node.type.name)) return;
    const text = (node.firstChild?.textContent ?? '').replace(CRLF, '\n');
    out.push(`${String(node.attrs.id)}:${String(node.attrs.sid)}:${node.type.name}:${text}`);
  });
  return out.sort();
}

it('tracks separate legacy blocks with matching text through a split and one undo', () => {
  const built = buildNoteEditState([
    block('Text', [span('same')], { kind: 'empty' }, { sid: '' }),
    block('Text', [span('same')], { kind: 'empty' }, { sid: '' }),
    block('Text', [span('tail')]),
  ]);
  if (!built.ok) throw new Error(built.reason.message);
  const { state } = built;
  const tr = splitBlockIntoColumnsTransaction(state, 0, '', state.doc.child(0).nodeSize, '', 'left');
  if (!tr) throw new Error('Cannot split the fixture');
  const next = state.apply(tr);
  const unnamed = unnamedBlocks(state.doc);
  const before = leaves(state.doc);
  expect(unnamed.size).toBe(2);
  expect(unnamedBlocks(next.doc).size).toBe(0);
  expect(leaves(comparable(next, unnamed))).toEqual(before);
  let restored = next;
  undo(next, (step) => { restored = next.apply(step); });
  expect(comparable(restored, unnamed).eq(state.doc)).toBe(true);

  const tail = restored.doc.lastChild;
  if (!tail) throw new Error('Missing final paragraph');
  const at = restored.doc.content.size - tail.nodeSize;
  const changed = restored.apply(restored.tr.setNodeMarkup(at, undefined, { ...tail.attrs, sid: 'a1234' }));
  expect(comparable(changed, unnamed).eq(state.doc)).toBe(false);
});

describe.skipIf(!dbPath)('real corpus two-column split', () => {
  const notes = dbPath ? loadNotes(dbPath) : [];

  it('keeps every block and undoes in one step across the corpus', () => {
    let tried = 0;
    const failures: string[] = [];
    for (const [index, note] of notes.entries()) {
      const built = buildNoteEditState(note.blocks);
      if (!built.ok) {
        failures.push(`note ${String(index)}: ${built.reason.kind}`);
        continue;
      }
      const state = built.state;
      const unnamed = unnamedBlocks(state.doc);
      const before = leaves(state.doc);
      const tops: { pos: number; sid: string }[] = [];
      state.doc.forEach((node, pos) => tops.push({ pos, sid: String(node.attrs.sid) }));
      const nested: { pos: number; sid: string }[] = [];
      state.doc.descendants((node, pos) => {
        if (nested.length < PER_NOTE && state.doc.resolve(pos).depth > 0 && !containers.has(node.type.name)) {
          if (node.attrs.sid !== undefined) nested.push({ pos, sid: String(node.attrs.sid) });
        }
      });
      const pairs: [{ pos: number; sid: string }, { pos: number; sid: string }][] = [];
      for (let i = 0; i + 1 < tops.length && pairs.length < PER_NOTE; i++) {
        pairs.push([tops[i], tops[i + 1]], [tops[i + 1], tops[i]]);
      }
      if (tops.length > 0) for (const source of nested) pairs.push([source, tops[tops.length - 1]]);

      for (const [source, target] of pairs) {
        const tr = splitBlockIntoColumnsTransaction(state, source.pos, source.sid, target.pos, target.sid, 'left');
        if (!tr) continue;
        tried += 1;
        const next = state.apply(tr);
        next.doc.check();
        const after = leaves(comparable(next, unnamed));
        const remaining = new Set(before);
        const extra = after.filter((entry) => !remaining.delete(entry));
        // Moving the last block out of a column can seed one empty paragraph.
        if (remaining.size || extra.length > 1 || extra.some((entry) => !entry.endsWith(':paragraph:')) || after.length < before.length) {
          failures.push(`note ${String(index)} split ${String(tried)} lost=${String(remaining.size)} extra=${String(extra.length)}`);
        }
        let restored = next;
        undo(next, (undoTr) => {
          restored = next.apply(undoTr);
        });
        if (!comparable(restored, unnamed).eq(state.doc)) failures.push(`note ${String(index)} split ${String(tried)} undo`);
      }
    }
    console.log(`corpus split: ${String(notes.length)} notes, ${String(tried)} splits`);
    expect(tried).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  }, 300_000);
});
