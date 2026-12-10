// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Schema, type Node as PMNode } from 'prosemirror-model';
import { installFragmentIndex } from './fragment-index';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    rule: { group: 'block' },
    text: { group: 'inline' },
  },
});

function doc(count: number): PMNode {
  const children = [];
  for (let i = 0; i < count; i++) {
    children.push(i % 5 === 2 ? schema.nodes.rule.create() : schema.nodes.paragraph.create(null, i % 9 === 0 ? [] : schema.text('x'.repeat(1 + (i % 13)))));
  }
  return schema.nodes.doc.create(null, children);
}

function probe(d: PMNode): unknown[] {
  const out: unknown[] = [];
  const size = d.content.size;
  for (let pos = 0; pos <= size; pos += 1) {
    const { index, offset } = (d.content as unknown as { findIndex(p: number): { index: number; offset: number } }).findIndex(pos);
    out.push([index, offset]);
  }
  for (let from = 0; from <= size; from += 37) {
    for (const to of [from, from + 1, from + 50, size]) {
      const seen: unknown[] = [];
      d.nodesBetween(from, Math.min(to, size), (node, pos, parent, index) => {
        seen.push([node.type.name, pos, parent?.type.name, index]);
      });
      out.push(seen);
    }
  }
  return out;
}

describe('fragment index', () => {
  it('finds the same child and visits the same nodes as the stock walk', () => {
    const d = doc(600);
    const before = probe(d);
    installFragmentIndex();
    expect(probe(d)).toEqual(before);
  });
});
