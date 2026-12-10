// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Schema } from 'prosemirror-model';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { installDecorationLookup } from './decoration-lookup';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*' },
    rule: { group: 'block' },
    text: {},
  },
});

function doc(count: number) {
  const children = [];
  for (let i = 0; i < count; i++) {
    children.push(i % 7 === 3 ? schema.nodes.rule.create() : schema.nodes.paragraph.create(null, schema.text(`para ${i}`)));
  }
  return schema.nodes.doc.create(null, children);
}

function childSets(set: DecorationSet, d: ReturnType<typeof doc>): string[] {
  const out: string[] = [];
  d.forEach((child, offset) => {
    // The stock path can return a group, which has no find. Each member set is read.
    const forChild = set.forChild(offset, child) as unknown as { forEachSet(f: (s: DecorationSet) => void): void };
    const found: unknown[] = [];
    forChild.forEachSet((member) => found.push(...member.find().map((deco) => [deco.from, deco.to, deco.spec.k])));
    out.push(JSON.stringify(found));
  });
  return out;
}

describe('decoration lookup', () => {
  it('gives each child the same decorations as the stock lookup', () => {
    const d = doc(200);
    const decos: Decoration[] = [];
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    d.forEach((child, offset) => {
      if (rand() < 0.3) decos.push(Decoration.node(offset, offset + child.nodeSize, { class: 'n' }, { k: `n${offset}` }));
      if (child.isTextblock && rand() < 0.3) decos.push(Decoration.inline(offset + 1, offset + 3, { class: 'i' }, { k: `i${offset}` }));
      if (child.isTextblock && rand() < 0.1) decos.push(Decoration.widget(offset + 2, () => document.createElement('span'), { k: `w${offset}` }));
    });
    const nodeOnly = DecorationSet.create(d, decos.filter((deco) => deco.spec.k.startsWith('n')));
    const mixed = DecorationSet.create(d, decos.slice());
    // An inline decoration spanning several top-level children lands in the top-level locals.
    const spanning = DecorationSet.create(d, [...decos.slice(), Decoration.inline(5, 300, { class: 's' }, { k: 'span' })]);

    const before = [nodeOnly, mixed, spanning].map((set) => childSets(set, d));
    installDecorationLookup();
    const after = [nodeOnly, mixed, spanning].map((set) => childSets(set, d));
    expect(after).toEqual(before);
    expect(DecorationSet.empty.forChild(0, d.child(0))).toBe(DecorationSet.empty);
  });
});
