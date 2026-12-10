import { describe, expect, it } from 'vitest';
import { Schema, type Node as PMNode } from 'prosemirror-model';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { installFragmentIndex } from './fragment-index';
import { installDecorationBuild, stockDecorationBuild } from './decoration-build';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*' },
    rule: { group: 'block' },
    list: { group: 'block', content: 'item+' },
    item: { content: 'paragraph+' },
    text: {},
  },
});

function doc(count: number): PMNode {
  const children = [];
  for (let i = 0; i < count; i++) {
    if (i % 9 === 4) children.push(schema.nodes.rule.create());
    else if (i % 13 === 6) {
      const items = [0, 1, 2].map((k) => schema.nodes.item.create(null, schema.nodes.paragraph.create(null, schema.text(`item ${i}.${k}`))));
      children.push(schema.nodes.list.create(null, items));
    } else children.push(schema.nodes.paragraph.create(null, i % 17 === 3 ? [] : schema.text(`block number ${i}`)));
  }
  return schema.nodes.doc.create(null, children);
}

function decorations(node: PMNode, seed: number, count: number): Decoration[] {
  let state = seed;
  const rand = (n: number) => (state = (state * 1103515245 + 12345) % 2147483648) % n;
  const starts: number[] = [];
  node.descendants((_child, pos) => {
    starts.push(pos);
    return true;
  });
  const out: Decoration[] = [];
  for (let i = 0; i < count; i++) {
    const at = starts[rand(starts.length)];
    const target = node.nodeAt(at)!;
    switch (rand(4)) {
      case 0:
        if (!target.isText) out.push(Decoration.node(at, at + target.nodeSize, { class: `n${i}` }));
        break;
      case 1:
        out.push(Decoration.widget(at, () => document.createElement('span'), { key: `w${i}` }));
        break;
      case 2: {
        const to = Math.min(node.content.size, at + 1 + rand(40));
        out.push(Decoration.inline(at, to, { class: `i${i}` }));
        break;
      }
      default:
        if (target.isText) out.push(Decoration.inline(at, at + Math.max(1, rand(target.nodeSize)), { class: `t${i}` }));
    }
  }
  return out;
}

interface Dump {
  local: [number, number, unknown][];
  children: [number, number, Dump][];
}

function dump(set: DecorationSet): Dump {
  const own = set as unknown as { local: { from: number; to: number; type: unknown }[]; children: (number | DecorationSet)[] };
  const children: [number, number, Dump][] = [];
  for (let i = 0; i < own.children.length; i += 3) {
    children.push([own.children[i] as number, own.children[i + 1] as number, dump(own.children[i + 2] as DecorationSet)]);
  }
  return { local: own.local.map((d) => [d.from, d.to, d.type]), children };
}

describe('decoration build', () => {
  installFragmentIndex();
  installDecorationBuild();
  const stockCreate = stockDecorationBuild.create!;
  const stockAddInner = stockDecorationBuild.addInner!;

  it('builds the same tree as the stock code', () => {
    const d = doc(400);
    for (const seed of [1, 2, 3, 4, 5]) {
      const decos = decorations(d, seed, 300);
      const fast = DecorationSet.create(d, decos.slice());
      const stock = stockCreate.call(DecorationSet, d, decos.slice());
      expect(dump(fast)).toEqual(dump(stock));
    }
  });

  it('adds to a set the same way as the stock code', () => {
    const d = doc(400);
    for (const seed of [6, 7, 8, 9]) {
      const base = DecorationSet.create(d, decorations(d, seed, 200));
      const more = decorations(d, seed + 100, 80);
      const fast = base.add(d, more.slice());
      const stock = stockAddInner.call(base, d, more.slice(), 0);
      expect(dump(fast)).toEqual(dump(stock));
    }
  });
});
