import { describe, expect, it } from 'vitest';

import {
  blockOf,
  codeText,
  docOf,
  equation,
  fraction,
  linkText,
  registry,
  tableOf,
  text,
} from './fixtures';
import { checkableSegments, resolveRange } from './segments';
import { projectDocument } from '../editor/projection/document';

function mixedDocument() {
  return docOf([
    blockOf({ sid: 'head', type: 'Heading1', spans: [text('Reaction kinetics')] }),
    blockOf({
      sid: 'prose',
      spans: [
        text('The rate '),
        equation('\\frac{dc}{dt}'),
        text(' falls once '),
        codeText('kMax'),
        text(' is reached, see '),
        linkText('the rate law', 'https://example.com/rate'),
        text(' for the derivation.'),
      ],
    }),
    blockOf({
      sid: 'outer',
      type: 'BulletList',
      spans: [text('Measure the slope')],
      children: [
        blockOf({
          sid: 'inner',
          type: 'BulletList',
          spans: [text('Half of '), fraction(1, 2), text(' per second')],
        }),
      ],
    }),
    tableOf(
      [
        ['Reagent', 'Order'],
        ['Iodine', 'First'],
      ],
      'tbl',
    ),
    blockOf({
      sid: 'img',
      type: 'Image',
      spans: [text('Titration curve at equivalence')],
      payload: { kind: 'image', path: 'p', alt: 'Titration curve at equivalence', width: 0, align: 'left', crop: null },
    }),
  ]);
}

function wordsOf(value: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  for (const match of value.matchAll(/\p{L}[\p{L}'-]*/gu)) {
    const start = match.index;
    out.push({ start, end: start + match[0].length, text: match[0] });
  }
  return out;
}

describe('resolving an answer against the document it was asked about', () => {
  it('lands every stubbed issue on a range holding exactly the flagged text', () => {
    const doc = mixedDocument();
    const segments = checkableSegments(doc, registry);

    let checked = 0;
    for (const segment of segments) {
      for (const word of wordsOf(segment.text)) {
        const range = resolveRange(doc, segment, word.start, word.end, word.text);
        expect(range, `${segment.id} "${word.text}"`).not.toBeNull();
        if (!range) continue;
        expect(doc.textBetween(range.from, range.to)).toBe(word.text);
        checked += 1;
      }
    }

    expect(checked).toBeGreaterThan(20);
    expect(segments.map((segment) => segment.sid)).toEqual(
      expect.arrayContaining(['head', 'prose', 'outer', 'inner', 'tbl-c00', 'tbl-c11', 'img']),
    );
  });

  it('never offers a word that only exists inside an atom or an inline code span', () => {
    const doc = mixedDocument();
    const prose = checkableSegments(doc, registry).find((segment) => segment.sid === 'prose');
    expect(prose).toBeDefined();
    const words = wordsOf(prose?.text ?? '').map((word) => word.text);
    expect(words).not.toContain('frac');
    expect(words).not.toContain('dc');
    expect(words).not.toContain('kMax');
    expect(words).toContain('rate');
  });

  it('drops an issue whose text no longer matches the document', () => {
    const doc = mixedDocument();
    const segment = checkableSegments(doc, registry).find((entry) => entry.sid === 'head');
    expect(segment).toBeDefined();
    if (!segment) return;

    expect(resolveRange(doc, segment, 0, 8, 'Reaction')).not.toBeNull();
    expect(resolveRange(doc, segment, 0, 8, 'Reacshun')).toBeNull();
  });

  it('drops an issue whose range covers an atom, whose text is not there to replace', () => {
    const doc = mixedDocument();
    const segment = checkableSegments(doc, registry).find((entry) => entry.sid === 'prose');
    expect(segment).toBeDefined();
    if (!segment) return;

    const latex = '\\frac{dc}{dt}';
    const at = 'The rate '.length;
    expect(resolveRange(doc, segment, at, at + latex.length, latex)).toBeNull();
  });
});

describe('segments read per block', () => {
  // The segments the whole-document projection lists, kept as the reference the per-block reading must match.
  function referenceIds(doc: ReturnType<typeof mixedDocument>): string[] {
    const projection = projectDocument(doc, registry);
    const ids: string[] = [];
    let block = -1;
    let index = -1;
    for (const segment of projection.segments) {
      index = segment.blockPos === block ? index + 1 : 0;
      block = segment.blockPos;
      if (segment.kind !== 'prose' && segment.kind !== 'imageAlt') continue;
      if (segment.sid.length === 0 || !projection.text.startsWith(segment.text, segment.docOffset)) continue;
      if (segment.text.trim().length === 0) continue;
      ids.push(`${segment.sid}:${String(index)}`);
    }
    return ids;
  }

  it('lists the same segments as the whole-document projection', () => {
    const doc = mixedDocument();
    expect(checkableSegments(doc, registry).map((segment) => segment.id)).toEqual(referenceIds(doc));
  });

  it('places a segment of a block that moved', () => {
    const doc = mixedDocument();
    const prose = checkableSegments(doc, registry).find((segment) => segment.sid === 'prose')!;
    const moved = doc.copy(doc.content.cut(doc.child(0).nodeSize).addToStart(doc.child(0)).addToStart(doc.child(0).copy(doc.child(0).content)));
    const again = checkableSegments(moved, registry).find((segment) => segment.sid === 'prose')!;
    const word = prose.text.indexOf('rate');
    const range = resolveRange(moved, again, word, word + 4, 'rate');
    expect(range).not.toBeNull();
    expect(moved.textBetween(range!.from, range!.to)).toBe('rate');
  });
});
