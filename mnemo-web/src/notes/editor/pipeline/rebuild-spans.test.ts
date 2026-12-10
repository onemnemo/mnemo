// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Schema, type Node as PMNode } from 'prosemirror-model';
import { EditorState, type Transaction } from 'prosemirror-state';
import { changedRanges } from './invariants';
import { spansToRebuild } from './rebuild-spans';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*' },
    rule: { group: 'block' },
    text: {},
  },
});

// The plain walk over every block, kept as the reference.
function reference(doc: PMNode, tr: Transaction) {
  const ranges = changedRanges([tr]);
  const furthest = ranges[ranges.length - 1];
  if (!furthest) return [];
  const spans: { from: number; to: number }[] = [];
  let offset = 0;
  for (let i = 0; i < doc.childCount && offset <= furthest.to; i++) {
    const end = offset + doc.child(i).nodeSize;
    if (ranges.some((range) => end >= range.from && offset <= range.to)) {
      const previous = spans[spans.length - 1];
      if (previous && previous.to === offset) previous.to = end;
      else spans.push({ from: offset, to: end });
    }
    offset = end;
  }
  return spans;
}

describe('spansToRebuild', () => {
  it('finds the same spans as a walk over every block', () => {
    let seed = 3;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let round = 0; round < 300; round++) {
      const children = [];
      const count = 1 + rand(300);
      for (let i = 0; i < count; i++) children.push(rand(5) === 0 ? schema.nodes.rule.create() : schema.nodes.paragraph.create(null, rand(4) === 0 ? [] : schema.text('ab')));
      const state = EditorState.create({ schema, doc: schema.nodes.doc.create(null, children) });
      const tr = state.tr;
      for (let edits = 1 + rand(3); edits > 0; edits--) {
        const pos = rand(tr.doc.content.size + 1);
        const kind = rand(3);
        try {
          if (kind === 0) tr.insert(pos, schema.nodes.paragraph.create(null, schema.text('n')));
          else if (kind === 1) tr.delete(pos, Math.min(tr.doc.content.size, pos + rand(8)));
          else tr.insertText('x', pos);
        } catch {
          // A position the schema rejects is skipped.
        }
      }
      expect(spansToRebuild(tr.doc, tr)).toEqual(reference(tr.doc, tr));
    }
  });
});
