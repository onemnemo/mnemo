// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';

import type { CommitNoteChangeDto, CommitNoteContentDto, NoteCommitResultDto } from '@/api/types';
import type { NoteSnapshot } from '../authority/authority';
import { createDocumentMapper } from '../editor/mapper/document';
import { createEditorSchema } from '../editor/schema';
import { serializeBlocks } from '../model/wire';
import { MIN_BLOCKS, changeBetween, sidHash } from './change';
import { createPersist } from './persist';

const { schema, registry } = createEditorSchema();
const mapper = createDocumentMapper(schema, registry);

let named = 0;
function para(text: string): PMNode {
  const name = `p${String(++named)}`;
  return schema.nodes.paragraph.create({ sid: name, id: name }, schema.nodes.line.create(null, text ? schema.text(text) : null));
}
const docOf = (blocks: readonly PMNode[]): PMNode => schema.nodes.doc.create(null, [...blocks]);
const longNote = (): PMNode[] => Array.from({ length: MIN_BLOCKS + 20 }, (_, i) => para(`block ${String(i)}`));

interface Wire { sid: string; order: number }

/** Stores a note the way NoteCommitStore does. */
function fakeHost(doc: PMNode) {
  const host = {
    ver: 1,
    blocks: serializeBlocks(mapper.fromDoc(doc)) as unknown as Wire[],
    whole: 0,
    changes: 0,
    commit: (_id: string, body: CommitNoteContentDto): Promise<NoteCommitResultDto> => {
      host.whole += 1;
      if (body.baseVer !== host.ver) return Promise.resolve({ outcome: 'Stale', ver: host.ver });
      host.blocks = body.blocks as Wire[];
      return Promise.resolve({ outcome: 'Applied', ver: ++host.ver });
    },
    commitChange: (_id: string, body: CommitNoteChangeDto): Promise<NoteCommitResultDto> => {
      host.changes += 1;
      if (body.baseVer !== host.ver) return Promise.resolve({ outcome: 'Stale', ver: host.ver });
      const next = [...host.blocks];
      next.splice(body.from, body.removed, ...(body.blocks as Wire[]));
      const sids = docOf(next.map((block) => schema.nodes.paragraph.create({ sid: block.sid }, schema.nodes.line.create())));
      if (next.length !== body.count || sidHash(sids) !== body.sidHash) return Promise.resolve({ outcome: 'Mismatch', ver: host.ver });
      host.blocks = next.map((block, order) => ({ ...block, order }));
      return Promise.resolve({ outcome: 'Applied', ver: ++host.ver });
    },
  };
  return host;
}

const snapshotOf = (doc: PMNode, ver: number, rev: number): NoteSnapshot =>
  ({ noteId: 'n', sid: 'n0001', doc, ver, rev, saveState: 'dirty', dirty: true });

describe('changeBetween', () => {
  it('names the stretch that differs', () => {
    const blocks = longNote();
    const before = docOf(blocks);
    const after = docOf([...blocks.slice(0, 10), para('new'), para('new'), ...blocks.slice(11)]);
    expect(changeBetween(before, after)).toMatchObject({ from: 10, to: 12, removed: 1, count: blocks.length + 1 });
  });

  it('leaves a short note and a mostly rewritten one to a whole save', () => {
    const short = longNote().slice(0, MIN_BLOCKS - 1);
    expect(changeBetween(docOf(short), docOf([para('x'), ...short.slice(1)]))).toBeNull();
    const long = longNote();
    expect(changeBetween(docOf(long), docOf([para('x'), ...long.slice(1, -1), para('y')]))).toBeNull();
  });

  it('hashes sids to the value NoteCommitStoreTests expects of the host', () => {
    const block = (sid: string) => schema.nodes.paragraph.create({ sid }, schema.nodes.line.create());
    expect(sidHash(docOf([block('abcde'), block('23456'), block('')]))).toBe(2094398535);
  });
});

describe('saving changes', () => {
  it('leaves the host with the same note as whole saves would, after many edits', async () => {
    let seed = 3;
    const next = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    let blocks = longNote();
    const opened = docOf(blocks);
    const host = fakeHost(opened);
    const persist = createPersist({ fromDoc: mapper.fromDoc, commit: host.commit, commitChange: host.commitChange, opened: { doc: opened, ver: 1 } });
    for (let rev = 1; rev <= 150; rev++) {
      const at = Math.floor(next() * blocks.length);
      const edits = 1 + Math.floor(next() * 3);
      blocks = [...blocks];
      for (let e = 0; e < edits; e++) {
        const i = Math.min(blocks.length - 1, at + Math.floor(next() * 20));
        const kind = next();
        if (kind < 0.4) blocks.splice(i, 1, para(`edited ${String(rev)}`));
        else if (kind < 0.7) blocks.splice(i, 0, para(`added ${String(rev)}`));
        else if (kind < 0.9 && blocks.length > MIN_BLOCKS) blocks.splice(i, 1);
        else blocks.splice(at, 0, ...blocks.splice(i, 1));
      }
      const doc = docOf(blocks);
      const outcome = await persist(snapshotOf(doc, host.ver, rev));
      expect(outcome).toEqual({ status: 'applied', ver: host.ver });
      expect(host.blocks, `save ${String(rev)}`).toEqual(serializeBlocks(mapper.fromDoc(doc)));
    }
    expect(host.whole).toBe(0);
    expect(host.changes).toBe(150);
  });

  it('sends the whole note when the stored blocks are not the ones the editor opened', async () => {
    const blocks = longNote();
    const opened = docOf(blocks);
    const host = fakeHost(docOf([...blocks.slice(0, 30), para('only stored'), ...blocks.slice(31)]));
    const persist = createPersist({ fromDoc: mapper.fromDoc, commit: host.commit, commitChange: host.commitChange, opened: { doc: opened, ver: 1 } });
    const doc = docOf([para('edited'), ...blocks.slice(1)]);

    expect(await persist(snapshotOf(doc, 1, 1))).toEqual({ status: 'applied', ver: 2 });
    expect([host.changes, host.whole]).toEqual([1, 1]);
    expect(host.blocks).toEqual(serializeBlocks(mapper.fromDoc(doc)));

    await persist(snapshotOf(docOf([para('again'), ...blocks.slice(1)]), 2, 2));
    expect([host.changes, host.whole]).toEqual([2, 1]);
  });

  it('keeps the last saved document as the base after a failed save', async () => {
    const blocks = longNote();
    const opened = docOf(blocks);
    const host = fakeHost(opened);
    let offline = true;
    const persist = createPersist({
      fromDoc: mapper.fromDoc,
      commit: host.commit,
      commitChange: (id, body) => (offline ? Promise.reject(new Error('offline')) : host.commitChange(id, body)),
      opened: { doc: opened, ver: 1 },
    });
    const first = docOf([...blocks.slice(0, 5), para('a'), ...blocks.slice(6)]);
    await expect(persist(snapshotOf(first, 1, 1))).rejects.toThrow('offline');
    offline = false;
    const second = docOf([...blocks.slice(0, 5), para('b'), ...blocks.slice(6, 8), para('c'), ...blocks.slice(9)]);
    await persist(snapshotOf(second, 1, 2));
    expect(host.blocks).toEqual(serializeBlocks(mapper.fromDoc(second)));
  });

  it('passes a version conflict on without writing over it', async () => {
    const blocks = longNote();
    const opened = docOf(blocks);
    const host = fakeHost(opened);
    host.ver = 5;
    const persist = createPersist({ fromDoc: mapper.fromDoc, commit: host.commit, commitChange: host.commitChange, opened: { doc: opened, ver: 1 } });
    expect(await persist(snapshotOf(docOf([para('x'), ...blocks.slice(1)]), 1, 1))).toEqual({ status: 'conflict', ver: 5 });
    expect(host.whole).toBe(0);
  });
});
