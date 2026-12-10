// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';

import { createDocumentMapper } from '../mapper/document';
import { createEditorSchema } from '../schema';
import { defaultTextStyle, type Block } from '../../model/types';
import { createTable } from '../table/model';
import { blockIdentityPlugin, type BlockIdentityDeps } from './block-identity';

const { schema, registry } = createEditorSchema();
const mapper = createDocumentMapper(schema, registry);

function countingDeps(): BlockIdentityDeps {
  let sids = 0;
  let ids = 0;
  return {
    mintBlockSid: () => `mint${String(++sids)}`,
    newBlockId: () => `uuid-${String(++ids)}`,
  };
}

function blockOf(text: string, index: number): Block {
  return {
    id: `id-${String(index)}`,
    sid: `s${String(index).padStart(4, '0')}`,
    type: 'Text',
    spans: [{ kind: 'text', text, style: { ...defaultTextStyle } }],
    payload: { kind: 'empty' },
    meta: {},
    order: index,
    children: null,
  };
}

function stateOf(texts: readonly string[], deps = countingDeps()): EditorState {
  const result = mapper.toDoc(texts.map(blockOf));
  if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);
  return EditorState.create({
    doc: result.doc,
    schema,
    plugins: [blockIdentityPlugin(registry, deps)],
  });
}

function identities(doc: PMNode): { sid: string; id: string }[] {
  const out: { sid: string; id: string }[] = [];
  doc.forEach((node) => out.push({ sid: String(node.attrs.sid), id: String(node.attrs.id) }));
  return out;
}

function insertBareBlock(state: EditorState, at: number): EditorState {
  const bare = schema.nodes.paragraph.create(null, schema.nodes.line.create());
  return state.apply(state.tr.insert(at, bare));
}

describe('minting', () => {
  it('gives a block created with schema defaults both identifiers', () => {
    const state = stateOf(['hello']);
    const next = insertBareBlock(state, state.doc.content.size);

    expect(identities(next.doc)).toEqual([
      { sid: 's0000', id: 'id-0' },
      { sid: 'mint1', id: 'uuid-1' },
    ]);
  });

  it('leaves an existing block untouched', () => {
    const state = stateOf(['a', 'b']);
    const next = insertBareBlock(state, state.doc.content.size);
    expect(identities(next.doc).slice(0, 2)).toEqual([
      { sid: 's0000', id: 'id-0' },
      { sid: 's0001', id: 'id-1' },
    ]);
  });

  it('gives two blocks created in one transaction different sids', () => {
    const state = stateOf(['hello']);
    const bare = () => schema.nodes.paragraph.create(null, schema.nodes.line.create());
    const end = state.doc.content.size;
    const next = state.apply(state.tr.insert(end, bare()).insert(end, bare()));

    const sids = identities(next.doc).map((each) => each.sid);
    expect(new Set(sids).size).toBe(sids.length);
  });

  it('mints a whole run of new blocks with distinct ids, leaving the rest alone', () => {
    const state = stateOf(['keep']);
    const bare = () => schema.nodes.paragraph.create(null, schema.nodes.line.create());
    let tr = state.tr;
    const end = state.doc.content.size;
    for (let i = 0; i < 6; i++) tr = tr.insert(end, bare());
    const next = state.apply(tr);

    const all = identities(next.doc);
    expect(all[0]).toEqual({ sid: 's0000', id: 'id-0' });
    const minted = all.slice(1);
    expect(minted).toHaveLength(6);
    for (const each of minted) {
      expect(each.sid).not.toBe('');
      expect(each.id).not.toBe('');
    }
    const sids = minted.map((each) => each.sid);
    expect(new Set(sids).size).toBe(sids.length);
  });

  it('hands the mint every sid the document already holds', () => {
    let seen: ReadonlySet<string> | null = null;
    const deps: BlockIdentityDeps = {
      mintBlockSid: (taken) => {
        seen = new Set(['s0000', 's0001', 's0002', 'other'].filter((sid) => taken.has(sid)));
        return 'fresh';
      },
      newBlockId: () => 'uuid',
    };
    const state = stateOf(['a', 'b'], deps);
    insertBareBlock(state, state.doc.content.size);
    expect(seen === null ? [] : [...seen].sort()).toEqual(['s0000', 's0001']);
  });

  it('mints for any block type, not only the one a split makes', () => {
    const state = stateOf(['hello']);
    const bullet = schema.nodes.bulletItem.create(null, schema.nodes.line.create());
    const next = state.apply(state.tr.insert(state.doc.content.size, bullet));
    const created = next.doc.child(next.doc.childCount - 1);
    expect(String(created.attrs.sid)).toBe('mint1');
  });
});

describe('the caller\'s selection', () => {
  it('stays inside the block being identified, not in the one after it', () => {
    const state = stateOf(['hello', 'world']);
    const at = state.doc.child(0).nodeSize;
    const bare = schema.nodes.paragraph.create(null, schema.nodes.line.create());
    const tr = state.tr.insert(at, bare);
    tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)));
    const placed = tr.selection.from;

    const next = state.apply(tr);

    expect(next.selection.from).toBe(placed);
    expect(next.selection.$head.parent.textContent).toBe('');
  });
});

describe('when it stays out of the way', () => {
  it('appends nothing for a keystroke that only edits text', () => {
    const state = stateOf(['hello']);
    let appended = 0;
    const watched = EditorState.create({
      doc: state.doc,
      schema,
      plugins: [
        blockIdentityPlugin(registry, {
          mintBlockSid: () => {
            appended += 1;
            return 'x';
          },
          newBlockId: () => 'y',
        }),
      ],
    });
    watched.apply(watched.tr.insertText('!', 2));
    expect(appended).toBe(0);
  });

  it('appends nothing for a selection move', () => {
    const state = stateOf(['hello']);
    const next = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2)));
    expect(identities(next.doc)).toEqual([{ sid: 's0000', id: 'id-0' }]);
  });

  it('settles in one round rather than appending forever', () => {
    const state = stateOf(['hello']);
    const next = insertBareBlock(state, state.doc.content.size);
    const after = next.apply(next.tr.insertText('x', 2));
    expect(identities(after.doc)).toEqual([
      { sid: 's0000', id: 'id-0' },
      { sid: 'mint1', id: 'uuid-1' },
    ]);
  });
});


function docWith(...blocks: { sid: string; id: string; text?: string }[]): PMNode {
  return schema.nodes.doc.create(
    null,
    blocks.map((each) =>
      schema.nodes.paragraph.create(
        { sid: each.sid, id: each.id },
        schema.nodes.line.create(null, each.text ? schema.text(each.text) : null),
      ),
    ),
  );
}

function stateOfDoc(document: PMNode, deps = countingDeps()): EditorState {
  return EditorState.create({
    doc: document,
    schema,
    plugins: [blockIdentityPlugin(registry, deps)],
  });
}

function allSids(doc: PMNode): string[] {
  const out: string[] = [];
  doc.descendants((node) => {
    if (!registry.byNodeName.has(node.type.name)) return true;
    out.push(String(node.attrs.sid));
    return true;
  });
  return out;
}

describe('two blocks answering to one name', () => {
  it('leaves the first alone and re-mints the later one', () => {
    const state = stateOfDoc(
      docWith({ sid: 'aaaaa', id: 'one', text: 'first' }, { sid: 'aaaaa', id: 'two', text: 'second' }),
    );
    const next = insertBareBlock(state, state.doc.content.size);

    expect(identities(next.doc)).toEqual([
      { sid: 'aaaaa', id: 'one' },
      { sid: 'mint1', id: 'two' },
      { sid: 'mint2', id: 'uuid-1' },
    ]);
  });

  it('re-mints only the identifier that repeats', () => {
    const state = stateOfDoc(
      docWith({ sid: 'aaaaa', id: 'same', text: 'first' }, { sid: 'bbbbb', id: 'same', text: 'second' }),
    );
    const next = insertBareBlock(state, state.doc.content.size);

    expect(identities(next.doc)[1]).toEqual({ sid: 'bbbbb', id: 'uuid-1' });
  });

  it('repairs the copy even where the change never touched it', () => {
    const state = stateOfDoc(
      docWith(
        { sid: 'aaaaa', id: 'one', text: 'first' },
        { sid: 'aaaaa', id: 'two', text: 'second' },
        { sid: 'ccccc', id: 'three', text: 'third' },
      ),
    );
    const next = insertBareBlock(state, state.doc.content.size);
    expect(identities(next.doc)[1].sid).toBe('mint1');
  });

  it('is what a container split leaves behind, and the pass clears it', () => {
    const cell = (sid: string, ...children: PMNode[]) =>
      schema.nodes.columnGroup.create({ sid, id: `id-${sid}` }, [
        schema.nodes.line.create(),
        ...children,
      ]);
    const para = (sid: string, text: string) =>
      schema.nodes.paragraph.create(
        { sid, id: `id-${sid}` },
        schema.nodes.line.create(null, schema.text(text)),
      );
    const split = schema.nodes.twoColumn.create({ sid: 'split', id: 'id-split' }, [
      schema.nodes.line.create(),
      cell('left', schema.nodes.divider.create({ sid: 'rule', id: 'id-rule' }, schema.nodes.line.create()), para('lp', 'left')),
      cell('right', para('rp', 'right')),
    ]);
    const state = stateOfDoc(schema.nodes.doc.create(null, [split]));

    let cellPos = -1;
    state.doc.descendants((node, pos) => {
      if (cellPos >= 0) return false;
      if (node.type.name === 'columnGroup') cellPos = pos;
      return true;
    });
    const cellNode = state.doc.nodeAt(cellPos)!;
    const next = state.apply(
      state.tr.replaceWith(cellPos, cellPos + cellNode.nodeSize, createTable(schema)),
    );

    let splits = 0;
    next.doc.descendants((node) => {
      if (node.type.name === 'twoColumn') splits += 1;
      return true;
    });
    expect(splits).toBe(2);
    const sids = allSids(next.doc);
    expect(sids).toEqual([...new Set(sids)]);
    expect(sids).not.toContain('');
  });

  it('is left alone by a keystroke that only edits text', () => {
    const state = stateOfDoc(
      docWith({ sid: 'aaaaa', id: 'one', text: 'first' }, { sid: 'aaaaa', id: 'two', text: 'second' }),
    );
    const next = state.apply(state.tr.insertText('!', 2));
    expect(identities(next.doc).map((each) => each.sid)).toEqual(['aaaaa', 'aaaaa']);
  });

  it('settles in one round rather than appending forever', () => {
    const state = stateOfDoc(
      docWith({ sid: 'aaaaa', id: 'one', text: 'first' }, { sid: 'aaaaa', id: 'two', text: 'second' }),
    );
    const repaired = insertBareBlock(state, state.doc.content.size);
    const after = insertBareBlock(repaired, repaired.doc.content.size);
    expect(identities(after.doc).map((each) => each.sid)).toEqual([
      'aaaaa',
      'mint1',
      'mint2',
      'mint3',
    ]);
  });
});

describe('names after many edits', () => {
  it('stay unique, keep the first use and leave every other block alone', () => {
    let seed = 11;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    let state = stateOf(Array.from({ length: 160 }, (_, i) => `block ${String(i)}`));
    const startOf = (doc: PMNode, i: number): number => {
      let pos = 0;
      for (let k = 0; k < i; k++) pos += doc.child(k).nodeSize;
      return pos;
    };
    for (let step = 0; step < 200; step++) {
      const { doc } = state;
      const from = Math.floor(next() * doc.childCount);
      const copied = doc.child(from);
      const to = startOf(doc, Math.floor(next() * doc.childCount));
      const tr = state.tr;
      const kind = next();
      if (kind < 0.3) tr.split(startOf(doc, from) + 2, 2);
      else if (kind < 0.6) tr.insert(to, copied);
      else if (kind < 0.8) tr.insert(to, schema.nodes.paragraph.create(null, schema.nodes.line.create()));
      else if (kind < 0.9) tr.delete(startOf(doc, from), startOf(doc, from) + copied.nodeSize);
      else tr.insert(to, copied).insert(0, copied);

      const wanted: { sid: string | null; id: string | null }[] = [];
      const sids = new Set(['']);
      const ids = new Set(['']);
      for (const { sid, id } of identities(tr.doc)) {
        wanted.push({ sid: sids.has(sid) ? null : sid, id: ids.has(id) ? null : id });
        sids.add(sid);
        ids.add(id);
      }
      state = state.apply(tr);
      const got = identities(state.doc);
      expect(new Set(got.map((name) => name.sid)).size, `step ${String(step)}`).toBe(got.length);
      expect(new Set(got.map((name) => name.id)).size, `step ${String(step)}`).toBe(got.length);
      wanted.forEach((want, i) => {
        if (want.sid !== null) expect(got[i].sid, `step ${String(step)} block ${String(i)}`).toBe(want.sid);
        if (want.id !== null) expect(got[i].id, `step ${String(step)} block ${String(i)}`).toBe(want.id);
      });
    }
  });
});
