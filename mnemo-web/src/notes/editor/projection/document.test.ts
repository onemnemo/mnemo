import { describe, expect, it, vi } from 'vitest';
import { createEditorSchema } from '../schema';
import { createDocumentMapper } from '../mapper/document';
import { defaultTextStyle, type Block, type InlineSpan } from '../../model/types';
import { documentPositionOf, projectDocument, walkBlocks } from './document';
import { documentHeadings } from './headings';

const { schema, registry } = createEditorSchema();
const mapper = createDocumentMapper(schema, registry);

let nextSid = 0;
function blockOf(over: Partial<Block> = {}): Block {
  nextSid += 1;
  return {
    id: `id-${String(nextSid)}`,
    sid: `s${String(nextSid).padStart(4, '0')}`,
    type: 'Text',
    spans: [{ kind: 'text', text: '', style: { ...defaultTextStyle } }],
    payload: { kind: 'empty' },
    meta: {},
    order: 0,
    children: null,
    ...over,
  };
}

const text = (t: string): InlineSpan => ({ kind: 'text', text: t, style: { ...defaultTextStyle } });

function docOf(blocks: readonly Block[]) {
  const result = mapper.toDoc(blocks);
  if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);
  return result.doc;
}

describe('walkBlocks', () => {
  it('returns blocks in document order with parents before children', () => {
    const cell = (sid: string, kids: Block[]) =>
      blockOf({ type: 'ColumnGroup', sid, children: kids });
    const doc = docOf([
      blockOf({ sid: 'aaa', spans: [text('first')] }),
      blockOf({
        type: 'TwoColumn',
        sid: 'two',
        payload: { kind: 'twoColumn', splitRatio: 0.5 },
        children: [
          cell('left', [blockOf({ sid: 'lkid', spans: [text('in left')] })]),
          cell('right', []),
        ],
      }),
    ]);

    expect(walkBlocks(doc, registry).map((b) => b.sid)).toEqual([
      'aaa',
      'two',
      'left',
      'lkid',
      'right',
    ]);
  });

  it('reports a position the document actually resolves to that block', () => {
    const doc = docOf([
      blockOf({ spans: [text('alpha')] }),
      blockOf({ type: 'Quote', spans: [text('beta')] }),
    ]);
    for (const entry of walkBlocks(doc, registry)) {
      expect(doc.nodeAt(entry.pos)).toBe(entry.node);
    }
  });

  it('does not count the mandatory line as a block child', () => {
    const doc = docOf([
      blockOf({
        type: 'TwoColumn',
        payload: { kind: 'twoColumn', splitRatio: 0.5 },
        children: [blockOf({ type: 'ColumnGroup' }), blockOf({ type: 'ColumnGroup' })],
      }),
    ]);
    const [twoColumn] = walkBlocks(doc, registry);
    expect(twoColumn.childCount).toBe(2);
  });

  it('reports depth and parentage', () => {
    const doc = docOf([
      blockOf({
        type: 'TwoColumn',
        sid: 'tc',
        payload: { kind: 'twoColumn', splitRatio: 0.5 },
        children: [
          blockOf({ type: 'ColumnGroup', sid: 'cg', children: [blockOf({ sid: 'deep' })] }),
          blockOf({ type: 'ColumnGroup', sid: 'cg2' }),
        ],
      }),
    ]);
    const byId = new Map(walkBlocks(doc, registry).map((b) => [b.sid, b]));
    expect(byId.get('tc')).toMatchObject({ depth: 0, parentSid: null, index: 0 });
    expect(byId.get('cg')).toMatchObject({ depth: 1, parentSid: 'tc', index: 0 });
    expect(byId.get('cg2')).toMatchObject({ depth: 1, parentSid: 'tc', index: 1 });
    expect(byId.get('deep')).toMatchObject({ depth: 2, parentSid: 'cg', index: 0 });
  });

  it('distinguishes the four heading levels without serializing the block', () => {
    const doc = docOf([
      blockOf({ type: 'Heading1', spans: [text('one')] }),
      blockOf({ type: 'Heading3', spans: [text('three')] }),
    ]);
    expect(walkBlocks(doc, registry).map((b) => b.type)).toEqual(['Heading1', 'Heading3']);
  });
});

describe('projectDocument', () => {
  it('projects one block per line', () => {
    const doc = docOf([blockOf({ spans: [text('alpha')] }), blockOf({ spans: [text('beta')] })]);
    expect(projectDocument(doc, registry).text).toBe('alpha\nbeta\n');
  });

  it('projects a container and its children as separate lines', () => {
    const doc = docOf([
      blockOf({
        type: 'TwoColumn',
        payload: { kind: 'twoColumn', splitRatio: 0.5 },
        children: [
          blockOf({ type: 'ColumnGroup', children: [blockOf({ spans: [text('inside')] })] }),
          blockOf({ type: 'ColumnGroup' }),
        ],
      }),
    ]);
    const projection = projectDocument(doc, registry);
    expect(projection.text.split('\n').filter((l) => l.length > 0)).toEqual(['inside']);
  });

  it('agrees with the block projections about where every segment starts', () => {
    const doc = docOf([
      blockOf({ spans: [text('alpha')] }),
      blockOf({ type: 'Code', spans: [text('let x = 1')], payload: { kind: 'code', language: 'ts', source: 'let x = 1' } }),
      blockOf({ type: 'Quote', spans: [text('beta')] }),
    ]);
    const projection = projectDocument(doc, registry);
    for (const segment of projection.segments) {
      expect(
        projection.text.slice(segment.docOffset, segment.docOffset + segment.text.length),
        `segment ${segment.kind} "${segment.text}" is not at ${String(segment.docOffset)}`,
      ).toBe(segment.text);
    }
  });

  it('tags a code block as code rather than prose', () => {
    const doc = docOf([
      blockOf({
        type: 'Code',
        spans: [text('let x = 1')],
        payload: { kind: 'code', language: 'ts', source: 'let x = 1' },
      }),
    ]);
    expect(projectDocument(doc, registry).segments.map((s) => s.kind)).toEqual(['code']);
  });

  it('projects a note with no blocks as its one seeded empty block', () => {
    const projection = projectDocument(docOf([]), registry);
    expect(projection.blocks).toHaveLength(1);
    expect(projection.text).toBe('\n');
    expect(projection.segments).toEqual([]);
  });

  it('does not move an earlier block offset when a block is appended', () => {
    const first = blockOf({ spans: [text('alpha')] });
    const before = projectDocument(docOf([first]), registry);
    const after = projectDocument(docOf([first, blockOf({ spans: [text('beta')] })]), registry);
    expect(after.segments[0].docOffset).toBe(before.segments[0].docOffset);
    expect(after.text.startsWith(before.text)).toBe(true);
  });
});

describe('documentPositionOf', () => {
  it('round-trips every offset to a position holding the expected character', () => {
    const doc = docOf([
      blockOf({ spans: [text('alpha')] }),
      blockOf({ type: 'Quote', spans: [text('beta')] }),
    ]);
    const projection = projectDocument(doc, registry);

    for (let offset = 0; offset < projection.text.length; offset += 1) {
      const char = projection.text[offset];
      if (char === '\n') continue;
      const pos = documentPositionOf(projection, offset);
      expect(pos, `offset ${String(offset)} did not resolve`).not.toBeNull();
      expect(doc.textBetween(pos as number, (pos as number) + 1)).toBe(char);
    }
  });

  it('resolves an offset at a block boundary to the block that ends there', () => {
    const doc = docOf([blockOf({ spans: [text('alpha')] }), blockOf({ spans: [text('beta')] })]);
    const projection = projectDocument(doc, registry);
    const endOfFirst = documentPositionOf(projection, 5);
    expect(endOfFirst).not.toBeNull();
    expect(doc.resolve(endOfFirst as number).parent.textContent).toBe('alpha');
  });

  it('matches a walk from the first block for every offset, with empty and nested blocks', () => {
    const doc = docOf([
      blockOf({ spans: [text('alpha')] }),
      blockOf(),
      blockOf({
        type: 'TwoColumn',
        payload: { kind: 'twoColumn', splitRatio: 0.5 },
        children: [
          blockOf({ type: 'ColumnGroup', children: [blockOf({ spans: [text('left')] })] }),
          blockOf({ type: 'ColumnGroup', children: [blockOf()] }),
        ],
      }),
      blockOf({ type: 'Quote', spans: [text('beta')] }),
    ]);
    const projection = projectDocument(doc, registry);
    const walk = (offset: number): number | null => {
      let start = 0;
      for (const block of projection.blocks) {
        const length = block.module.project.plainText(block.node).length;
        if (offset <= start + length) return block.pos + block.module.project.positionOf(block.node, offset - start);
        start += length + 1;
      }
      return null;
    };

    for (let offset = 0; offset <= projection.text.length + 1; offset += 1) {
      expect(documentPositionOf(projection, offset), `offset ${String(offset)}`).toBe(walk(offset));
    }
  });

  it('does not project any block text again to resolve an offset', () => {
    const blocks = Array.from({ length: 50 }, (_, i) => blockOf({ spans: [text(`line ${String(i)}`)] }));
    const projection = projectDocument(docOf(blocks), registry);
    const module = projection.blocks[0].module;
    const spy = vi.spyOn(module.project, 'plainText');
    try {
      for (let offset = 0; offset < projection.text.length; offset += 7) documentPositionOf(projection, offset);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('returns null past the end rather than clamping into the last block', () => {
    const projection = projectDocument(docOf([blockOf({ spans: [text('alpha')] })]), registry);
    expect(documentPositionOf(projection, 999)).toBeNull();
  });
});

describe('document identity caching', () => {
  it('walkBlocks returns the same array for a repeated doc and a fresh one for a changed doc', () => {
    const doc = docOf([blockOf({ spans: [text('alpha')] }), blockOf({ spans: [text('beta')] })]);
    const first = walkBlocks(doc, registry);
    const second = walkBlocks(doc, registry);
    expect(second).toBe(first);

    const onlyBlock = blockOf({ spans: [text('gamma')] });
    const changed = docOf([onlyBlock]);
    const third = walkBlocks(changed, registry);
    expect(third).not.toBe(first);
    expect(third.map((b) => b.sid)).toEqual([onlyBlock.sid]);
  });

  it('projectDocument returns the same projection for a repeated doc and a fresh one for a changed doc', () => {
    const doc = docOf([blockOf({ spans: [text('alpha')] }), blockOf({ spans: [text('beta')] })]);
    const first = projectDocument(doc, registry);
    const second = projectDocument(doc, registry);
    expect(second).toBe(first);
    expect(second.text).toBe('alpha\nbeta\n');

    const changed = docOf([blockOf({ spans: [text('gamma')] })]);
    const third = projectDocument(changed, registry);
    expect(third).not.toBe(first);
    expect(third.text).toBe('gamma\n');
  });

  it('does not change documentHeadings output between a cold call and a cached one', () => {
    const doc = docOf([
      blockOf({ type: 'Heading1', spans: [text('one')] }),
      blockOf({ spans: [text('body')] }),
      blockOf({ type: 'Heading2', spans: [text('two')] }),
    ]);
    const cold = documentHeadings(doc, registry);
    const warm = documentHeadings(doc, registry);
    expect(warm).toEqual(cold);
    expect(cold.map((h) => h.text)).toEqual(['one', 'two']);
  });
});
