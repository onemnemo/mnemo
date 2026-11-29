// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { EditorState, Plugin, PluginKey, type Transaction } from 'prosemirror-state';
import { DecorationSet, type Decoration } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import { createEditorSchema } from '../schema';
import { changedRanges } from '../pipeline/invariants';
import { codeHighlightDecorations, codeHighlightPlugin } from './highlight';

const { schema } = createEditorSchema();

const languages = ['typescript', 'sql', 'python', 'csharp', 'json', 'text'] as const;

const insertions = [
  'const ',
  'select ',
  '"',
  "'",
  '/*',
  '*/',
  '// ',
  '42',
  'x',
  '(',
  ');',
  '\nlet z = 3;',
] as const;

function codeLine(source: string): PMNode {
  return schema.nodes.codeLine.create(null, source.length > 0 ? schema.text(source) : null);
}

function codeBlock(source: string, language = 'typescript'): PMNode {
  return schema.nodes.codeBlock.create({ language }, codeLine(source));
}

function paragraph(text: string): PMNode {
  return schema.nodes.paragraph.create(null, schema.nodes.line.create(null, schema.text(text)));
}

function docWith(blocks: PMNode[]): PMNode {
  return schema.nodes.doc.create(null, blocks);
}

function twoColumnWithCode(source: string, language: string): PMNode {
  const column = (child: PMNode): PMNode =>
    schema.nodes.columnGroup.create(null, [schema.nodes.line.create(null), child]);
  return schema.nodes.twoColumn.create(null, [
    schema.nodes.line.create(null),
    column(codeBlock(source, language)),
    column(paragraph('beside the code')),
  ]);
}

const classOf = (deco: Decoration): string =>
  (deco as unknown as { type: { attrs: { class: string } } }).type.attrs.class;

function normalize(decos: readonly Decoration[]): string[] {
  return decos.map((deco) => `${String(deco.from)}-${String(deco.to)}:${classOf(deco)}`).sort();
}

function fromScratch(doc: PMNode): string[] {
  return normalize(codeHighlightDecorations(doc));
}

function rngFor(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

interface Located {
  readonly pos: number;
  readonly node: PMNode;
}

function nodesNamed(doc: PMNode, name: string): Located[] {
  const found: Located[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === name) {
      found.push({ pos, node });
      return false;
    }
    return true;
  });
  return found;
}

function topLevel(doc: PMNode): { from: number; to: number; node: PMNode }[] {
  const out: { from: number; to: number; node: PMNode }[] = [];
  let offset = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const child = doc.child(i);
    out.push({ from: offset, to: offset + child.nodeSize, node: child });
    offset += child.nodeSize;
  }
  return out;
}

type Build = (state: EditorState, rng: () => number) => Transaction | null;

const edits: Readonly<Record<string, Build>> = {
  typeInsideCode(state, rng) {
    const blocks = nodesNamed(state.doc, 'codeBlock');
    if (blocks.length === 0) return null;
    const block = pick(blocks, rng);
    const start = block.pos + 2;
    const end = block.pos + block.node.nodeSize - 2;
    const at = start + Math.floor(rng() * (end - start + 1));
    return state.tr.insertText(pick(insertions, rng), at);
  },

  typeOutsideCode(state, rng) {
    const lines = nodesNamed(state.doc, 'line');
    if (lines.length === 0) return null;
    const line = pick(lines, rng);
    const at = line.pos + 1 + Math.floor(rng() * (line.node.content.size + 1));
    return state.tr.insertText(pick(insertions, rng), at);
  },

  changeLanguage(state, rng) {
    const blocks = nodesNamed(state.doc, 'codeBlock');
    if (blocks.length === 0) return null;
    const block = pick(blocks, rng);
    const language = pick(languages, rng);
    return state.tr.setNodeMarkup(block.pos, undefined, { ...block.node.attrs, language });
  },

  insertCodeBlock(state, rng) {
    const blocks = topLevel(state.doc);
    const at = rng() < 0.5 ? 0 : pick(blocks, rng).to;
    return state.tr.insert(at, codeBlock(`let n${String(blocks.length)} = 7;`, pick(languages, rng)));
  },

  insertNestedCodeBlock(state, rng) {
    const blocks = topLevel(state.doc);
    const at = rng() < 0.5 ? 0 : pick(blocks, rng).to;
    return state.tr.insert(at, twoColumnWithCode('const nested = "x";', pick(languages, rng)));
  },

  deleteCodeBlock(state, rng) {
    const blocks = topLevel(state.doc).filter((each) => each.node.type.name === 'codeBlock');
    if (blocks.length === 0 || state.doc.childCount < 2) return null;
    const block = pick(blocks, rng);
    return state.tr.delete(block.from, block.to);
  },

  replaceAcrossBlocks(state, rng) {
    const blocks = topLevel(state.doc);
    if (blocks.length < 2) return null;
    const first = Math.floor(rng() * (blocks.length - 1));
    const last = Math.min(blocks.length - 1, first + 1 + Math.floor(rng() * 2));
    return state.tr.replaceWith(blocks[first].from, blocks[last].to, [
      paragraph('replaced prose'),
      codeBlock('select id from t where x = 1;', pick(languages, rng)),
    ]);
  },

  joinTwoCodeBlocks(state, rng) {
    const blocks = topLevel(state.doc);
    const boundaries: number[] = [];
    for (let i = 0; i + 1 < blocks.length; i++) {
      if (blocks[i].node.type.name === 'codeBlock' && blocks[i + 1].node.type.name === 'codeBlock') {
        boundaries.push(blocks[i].to);
      }
    }
    if (boundaries.length === 0) return null;
    return state.tr.join(pick(boundaries, rng), 2);
  },
};

const editNames = Object.keys(edits);

function startingDoc(): PMNode {
  return docWith([
    paragraph('a note about some code'),
    codeBlock('const answer = 42;', 'typescript'),
    paragraph('and a line between'),
    codeBlock('select id from t;', 'sql'),
    codeBlock("print('hello')", 'python'),
    paragraph('trailing prose'),
    codeBlock('{ "a": 1 }', 'json'),
    twoColumnWithCode('let inner = 5;', 'typescript'),
  ]);
}

function stateWith(plugin: Plugin<DecorationSet>): EditorState {
  return EditorState.create({ schema, doc: startingDoc(), plugins: [plugin] });
}

describe('the incremental highlight set', () => {
  it('starts from a document whose code is both top level and nested', () => {
    const doc = startingDoc();
    const last = topLevel(doc)[doc.childCount - 1];
    expect(last.node.type.name).toBe('twoColumn');
    expect(
      codeHighlightDecorations(doc).filter((deco) => deco.from > last.from && deco.to < last.to),
    ).not.toEqual([]);
  });

  it('matches a whole-document rebuild after every edit in a random sequence', () => {
    const applied = new Map<string, number>(editNames.map((name) => [name, 0]));

    for (const seed of [1, 7, 19, 101, 4126]) {
      const plugin = codeHighlightPlugin();
      let state = stateWith(plugin);
      const rng = rngFor(seed);

      expect(normalize(plugin.getState(state)?.find() ?? [])).toEqual(fromScratch(state.doc));

      for (let step = 0; step < 60; step++) {
        const name = pick(editNames, rng);
        const tr = edits[name](state, rng);
        if (!tr?.docChanged) continue;
        state = state.apply(tr);
        applied.set(name, (applied.get(name) ?? 0) + 1);

        expect(
          normalize(plugin.getState(state)?.find() ?? []),
          `seed ${String(seed)}, step ${String(step)}, edit ${name}`,
        ).toEqual(fromScratch(state.doc));
      }
    }

    for (const name of editNames) {
      expect(applied.get(name) ?? 0, `${name} never ran`).toBeGreaterThan(0);
    }
  });

  it('re-tokenizes a code block that a join gave new text', () => {
    const plugin = codeHighlightPlugin();
    let state = EditorState.create({
      schema,
      doc: docWith([codeBlock('/* hidden', 'typescript'), codeBlock('*/ const x = 1;', 'typescript')]),
      plugins: [plugin],
    });
    const boundary = state.doc.child(0).nodeSize;

    state = state.apply(state.tr.join(boundary, 2));

    expect(state.doc.childCount).toBe(1);
    expect(state.doc.child(0).textContent).toBe('/* hidden*/ const x = 1;');
    expect(normalize(plugin.getState(state)?.find() ?? [])).toEqual(fromScratch(state.doc));
    expect(fromScratch(state.doc)).not.toEqual(
      normalize(codeHighlightDecorations(docWith([codeBlock('/* hidden'), codeBlock('*/ const x = 1;')]))),
    );
  });

  it('shifts an untouched block rather than rebuilding it', () => {
    const plugin = codeHighlightPlugin();
    let state = stateWith(plugin);
    const firstBlock = state.doc.child(0).nodeSize;
    const before = plugin.getState(state)?.find(firstBlock) ?? [];
    expect(before.length).toBeGreaterThan(0);

    state = state.apply(state.tr.insertText('xyz', 2));

    const after = plugin.getState(state)?.find(firstBlock + 3) ?? [];
    expect(after.map((deco) => deco.from)).toEqual(before.map((deco) => deco.from + 3));
    expect(normalize(plugin.getState(state)?.find() ?? [])).toEqual(fromScratch(state.doc));
  });
});

interface BrokenOptions {
  readonly widen: boolean;
  readonly dropStale: boolean;
}

function brokenHighlightPlugin(options: BrokenOptions): Plugin<DecorationSet> {
  const key = new PluginKey<DecorationSet>('test-broken-highlight');

  const spansOf = (doc: PMNode, tr: Transaction): { from: number; to: number }[] => {
    const ranges = changedRanges([tr]);
    if (!options.widen) return ranges.map((range) => ({ from: range.from, to: range.to }));
    const spans: { from: number; to: number }[] = [];
    let offset = 0;
    for (let i = 0; i < doc.childCount; i++) {
      const end = offset + doc.child(i).nodeSize;
      if (ranges.some((range) => end >= range.from && offset <= range.to)) {
        spans.push({ from: offset, to: end });
      }
      offset = end;
    }
    return spans;
  };

  return new Plugin<DecorationSet>({
    key,
    state: {
      init: (_config, state) => DecorationSet.create(state.doc, codeHighlightDecorations(state.doc)),
      apply(tr, old, _oldState, newState) {
        if (!tr.docChanged) return old;
        let next = old.map(tr.mapping, newState.doc);
        for (const span of spansOf(newState.doc, tr)) {
          if (options.dropStale) {
            next = next.remove(
              next
                .find(span.from, span.to)
                .filter((deco) => deco.to > span.from && deco.from < span.to),
            );
          }
          next = next.add(
            newState.doc,
            codeHighlightDecorations(newState.doc).filter(
              (deco) => deco.from >= span.from && deco.to <= span.to,
            ),
          );
        }
        return next;
      },
    },
  });
}

function typeInsideAToken(plugin: Plugin<DecorationSet>): EditorState {
  const state = stateWith(plugin);
  const block = nodesNamed(state.doc, 'codeBlock')[0];
  const at = block.node.textContent.indexOf('42') + 1;
  expect(at).toBeGreaterThan(0);
  return state.apply(state.tr.insertText('9', block.pos + 2 + at));
}

describe('the comparison itself', () => {
  it('passes for a correctly built incremental plugin, which is the control', () => {
    const plugin = brokenHighlightPlugin({ widen: true, dropStale: true });
    const state = typeInsideAToken(plugin);
    expect(state.doc.child(1).textContent).toBe('const answer = 492;');
    expect(normalize(plugin.getState(state)?.find() ?? [])).toEqual(fromScratch(state.doc));
  });

  it('fails against one that rebuilds the changed range instead of the blocks it covers', () => {
    const plugin = brokenHighlightPlugin({ widen: false, dropStale: true });
    const state = typeInsideAToken(plugin);
    expect(normalize(plugin.getState(state)?.find() ?? [])).not.toEqual(fromScratch(state.doc));
  });

  it('fails against one that adds a rebuilt span without dropping what it replaces', () => {
    const plugin = brokenHighlightPlugin({ widen: true, dropStale: false });
    const state = typeInsideAToken(plugin);
    expect(normalize(plugin.getState(state)?.find() ?? [])).not.toEqual(fromScratch(state.doc));
  });
});
