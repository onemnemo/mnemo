import { describe, expect, it } from 'vitest';
import { Node as PMNode } from 'prosemirror-model';
import { createEditorSchema } from '../schema';
import { createDocumentMapper } from './document';
import { parseBlock, parseSpans, serializeBlock } from '../../model/wire';
import { defaultTextStyle, type Block, type InlineSpan } from '../../model/types';
import { isWellFormedBlockSid } from '../../model/sid';

const { schema, registry } = createEditorSchema();
const mapper = createDocumentMapper(schema, registry);

function cycle(blocks: readonly Block[]): Block[] {
  const result = mapper.toDoc(blocks);
  if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);
  const restored = PMNode.fromJSON(
    schema,
    result.doc.toJSON() as Parameters<typeof PMNode.fromJSON>[1],
  );
  restored.check();
  return mapper.fromDoc(restored);
}

function blockOf(over: Partial<Block>): Block {
  return {
    id: 'id-1',
    sid: 'aaaaa',
    type: 'Text',
    spans: [{ kind: 'text', text: '', style: { ...defaultTextStyle } }],
    payload: { kind: 'empty' },
    meta: {},
    order: 0,
    children: null,
    ...over,
  };
}

const text = (t: string, style: Partial<typeof defaultTextStyle> = {}): InlineSpan => ({
  kind: 'text',
  text: t,
  style: { ...defaultTextStyle, ...style },
});

describe('mark coverage', () => {
  it('keeps subscript and superscript when a span has both', () => {
    const out = cycle([blockOf({ spans: [text('x', { subscript: true, superscript: true })] })]);
    const style = out[0].spans[0].style;
    expect(style.subscript).toBe(true);
    expect(style.superscript).toBe(true);
  });

  it('keeps a span that is both code and bold', () => {
    const out = cycle([blockOf({ spans: [text('x', { code: true, bold: true })] })]);
    expect(out[0].spans[0].style.code).toBe(true);
    expect(out[0].spans[0].style.bold).toBe(true);
  });
});

describe('source blocks', () => {
  it('keeps an inline equation inside a code block', () => {
    const blocks = [
      blockOf({
        type: 'Code',
        spans: [
          text('a'),
          { kind: 'equation', latex: 'x^2', style: { ...defaultTextStyle } },
          text('b'),
        ],
        payload: { kind: 'code', language: 'ts', source: '' },
      }),
    ];
    const out = cycle(blocks);
    expect(out[0].spans.some((s) => s.kind === 'equation')).toBe(true);
  });

  it('strips marks on a code line, which is the documented restriction', () => {
    const out = cycle([
      blockOf({
        type: 'Code',
        spans: [text('bolded', { bold: true })],
        payload: { kind: 'code', language: 'ts', source: '' },
      }),
    ]);
    expect(out[0].spans[0].style.bold).toBe(false);
  });
});

describe('numeric payload fields', () => {
  it('preserves a two-column split ratio of 0', () => {
    const cell = blockOf({ type: 'ColumnGroup', id: 'c', sid: 'bbbbb' });
    const out = cycle([
      blockOf({
        type: 'TwoColumn',
        payload: { kind: 'twoColumn', splitRatio: 0 },
        children: [cell, { ...cell, id: 'c2', sid: 'ccccc' }],
      }),
    ]);
    expect(out[0].payload).toMatchObject({ kind: 'twoColumn', splitRatio: 0 });
  });
});

describe('image crop through the mapper', () => {
  it('keeps a crop through toDoc, a JSON round trip, and fromDoc, back to the wire', () => {
    const crop = { x: 0.125, y: 0.25, w: 0.5, h: 0.375, aspect: 1.5 };
    const before = parseBlock({
      id: 'img-1',
      type: 'Image',
      order: 0,
      spans: [],
      payload: { kind: 'image', path: 'a.png', alt: '', width: 200, align: 'left', crop },
    });
    const [after] = cycle([before]);
    const wire = serializeBlock(after);
    const wireCrop = (wire.payload as { crop?: unknown }).crop;
    expect(wireCrop).toEqual(crop);
  });
});

describe('wire reader and writer parity with BlockJsonConverter', () => {
  it('backfills a two-column payload from meta before stripping the shadow key', () => {
    const block = parseBlock({
      id: 'x',
      type: 'TwoColumn',
      payload: { kind: 'empty' },
      meta: { columnSplitRatio: 0.3 },
      spans: [],
      order: 0,
    });
    const written = serializeBlock({ ...block, payload: { kind: 'empty' } });
    expect(written.payload).toMatchObject({ kind: 'twoColumn', splitRatio: 0.3 });
    expect(written.meta).not.toHaveProperty('columnSplitRatio');
  });

  it('backfills a page payload from meta before stripping the shadow key', () => {
    const written = serializeBlock(
      blockOf({
        type: 'Page',
        payload: { kind: 'empty' },
        meta: { reference_note_id: 'note-42' },
      }),
    );
    expect(written.payload).toMatchObject({ kind: 'page', referenceNoteId: 'note-42' });
    expect(written.meta).not.toHaveProperty('reference_note_id');
  });

  it('clamps a legacy split ratio to the range NormalizeSplitRatio uses', () => {
    const block = parseBlock({
      id: 'x',
      type: 'TwoColumn',
      meta: { columnSplitRatio: 0.05 },
      spans: [],
      order: 0,
    });
    expect(block.payload).toMatchObject({ kind: 'twoColumn', splitRatio: 0.1 });
  });

  it('treats a present but empty spans array as authoritative', () => {
    const block = parseBlock({ id: 'x', type: 'Text', spans: [], content: 'hello', order: 0 });
    expect(block.spans.map((s) => (s.kind === 'text' ? s.text : ''))).toEqual(['']);
  });

  it('promotes a legacy themed background to a highlight when reading a note', () => {
    const block = parseBlock({
      id: 'x',
      type: 'Text',
      order: 0,
      spans: [{ kind: 'text', text: 'hi', style: { backgroundColor: '#FFD7AA' } }],
    });
    expect(block.spans[0].style.highlight).toBe(true);
    expect(block.spans[0].style.backgroundColor).toBeNull();
  });

  it('does not promote inside the raw span parser the differential reuses', () => {
    const spans = parseSpans([
      { kind: 'text', text: 'hi', style: { backgroundColor: '#FFD7AA' } },
    ]);
    expect(spans[0].style.highlight).toBe(false);
    expect(spans[0].style.backgroundColor).toBe('#FFD7AA');
  });
});

describe('payload and type agreement', () => {
  it('reports a payload whose kind does not match its block type', () => {
    const result = mapper.toDoc([
      blockOf({ type: 'Text', payload: { kind: 'checklist', checked: true } }),
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason.issues[0].code).toBe('payload-type-mismatch');
  });

  it('accepts an empty payload on any block type, which legacy data relies on', () => {
    for (const type of ['Checklist', 'Code', 'Image', 'Sketch', 'Equation', 'Callout'] as const) {
      const result = mapper.toDoc([blockOf({ type, payload: { kind: 'empty' } })]);
      expect(result.ok, `${type} with an empty payload was rejected`).toBe(true);
    }
  });
});

describe('a note with no blocks', () => {
  it('opens as one empty text block rather than quarantining', () => {
    const result = mapper.toDoc([]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.childCount).toBe(1);
    expect(result.doc.firstChild?.type.name).toBe('paragraph');
    expect(result.doc.textContent).toBe('');
  });

  it('gives the seeded block a real id and a well-formed sid', () => {
    const result = mapper.toDoc([]);
    if (!result.ok) throw new Error('seeded document was quarantined');
    const [block] = mapper.fromDoc(result.doc);
    expect(block.id).not.toBe('');
    expect(isWellFormedBlockSid(block.sid)).toBe(true);
  });
});

describe('robustness', () => {
  it('does not quarantine a whole note because a leaf block carries children', () => {
    for (const type of ['Divider', 'Image', 'Equation', 'Page', 'Callout'] as const) {
      const result = mapper.toDoc([
        blockOf({ type, children: [blockOf({ id: 'kid', sid: 'ddddd' })] }),
      ]);
      expect(result.ok, `${type} was quarantined`).toBe(true);
    }
  });

  it('does not hand out the live document node as a block meta bag', () => {
    const meta = { keep: 1 };
    const out = cycle([blockOf({ meta })]);
    expect(out[0].meta).toEqual(meta);
    expect(out[0].meta).not.toBe(meta);
  });
});
