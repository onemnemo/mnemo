// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EditorView } from 'prosemirror-view';
import type { EditorView as EditorViewType } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, scaleFixture, span } from '../mapper/fixtures';
import { mountEditor } from '../view/mount';
import { ensureRealized, topLevelBlockAt } from './ensure-realized';

type Blocks = Parameters<typeof buildNoteEditState>[0];

function stateOf(blocks: Blocks) {
  const built = buildNoteEditState(blocks);
  if (!built.ok) throw new Error('fixture did not build');
  return built.state;
}

function three() {
  return stateOf([
    block('Text', [span('alpha')]),
    block('Heading1', [span('beta')]),
    block('Text', [span('gamma')]),
  ]);
}

describe('topLevelBlockAt', () => {
  it('resolves a position inside a block to that block', () => {
    const state = three();
    const view = { state } as unknown as EditorViewType;

    const secondStart = state.doc.child(0).nodeSize;
    const inSecond = topLevelBlockAt(view, secondStart + 2);
    expect(inSecond?.index).toBe(1);
    expect(inSecond?.pos).toBe(secondStart);
    expect(inSecond?.node.textContent).toBe('beta');
  });

  it('clamps a position past the end to the last block', () => {
    const state = three();
    const view = { state } as unknown as EditorViewType;
    const located = topLevelBlockAt(view, state.doc.content.size + 50);
    expect(located?.index).toBe(2);
    expect(located?.node.textContent).toBe('gamma');
  });

  it('maps the document start to the first block', () => {
    const state = three();
    const view = { state } as unknown as EditorViewType;
    expect(topLevelBlockAt(view, 0)?.index).toBe(0);
  });

  it('returns null for an empty document', () => {
    const state = three();
    const emptyDoc = state.doc.type.create(null, []);
    const view = { state: { doc: emptyDoc } } as unknown as EditorViewType;
    expect(topLevelBlockAt(view, 0)).toBeNull();
  });
});

function nestedContainerBlocks(): Blocks {
  return [
    block('Heading1', [span('intro')]),
    block('Text', [span('before the split')]),
    block(
      'TwoColumn',
      [span('')],
      { kind: 'twoColumn', splitRatio: 0.5 },
      {
        children: [
          block(
            'ColumnGroup',
            [span('')],
            { kind: 'empty' },
            {
              children: [
                block(
                  'TwoColumn',
                  [span('')],
                  { kind: 'twoColumn', splitRatio: 0.5 },
                  {
                    children: [
                      block('ColumnGroup', [span('')], { kind: 'empty' }, {
                        children: [block('Text', [span('deep left')])],
                      }),
                      block('ColumnGroup', [span('')], { kind: 'empty' }, {
                        children: [block('Text', [span('deep right')])],
                      }),
                    ],
                  },
                ),
              ],
            },
          ),
          block('ColumnGroup', [span('')], { kind: 'empty' }, {
            children: [block('Text', [span('shallow right, with a longer line of text in it')])],
          }),
        ],
      },
    ),
    block('Text', [span('after the split')]),
    block('BulletList', [span('trailing bullet')]),
  ];
}

describe('topLevelBlockAt against the pre-fix loop', () => {
  function oldTopLevelBlockAt(doc: PMNode, pos: number): { pos: number; index: number } | null {
    if (doc.childCount === 0) return null;

    const clamped = Math.max(0, Math.min(pos, doc.content.size));
    const $pos = doc.resolve(clamped);
    const index = Math.min($pos.index(0), doc.childCount - 1);

    let before = 0;
    for (let i = 0; i < index; i++) before += doc.child(i).nodeSize;
    return { pos: before, index };
  }

  function sweep(doc: PMNode): { swept: number; mismatches: unknown[] } {
    const view = { state: { doc } } as unknown as EditorViewType;
    const max = doc.content.size + 3;
    const mismatches: Array<{ pos: number; expected: unknown; actual: unknown }> = [];
    for (let pos = 0; pos <= max; pos++) {
      const expected = oldTopLevelBlockAt(doc, pos);
      const located = topLevelBlockAt(view, pos);
      const actual = located && { pos: located.pos, index: located.index };
      const isMismatch =
        actual === null || expected === null
          ? actual !== expected
          : actual.pos !== expected.pos || actual.index !== expected.index;
      if (isMismatch) mismatches.push({ pos, expected, actual });
    }
    return { swept: max + 1, mismatches };
  }

  it('matches on every position from 0 to content.size + 3, a document with a nested container', () => {
    const state = stateOf(nestedContainerBlocks());
    const { swept, mismatches } = sweep(state.doc);
    expect(mismatches, `${String(mismatches.length)} of ${String(swept)} swept positions mismatched`).toEqual([]);
  });

  it('matches on every position from 0 to content.size + 3, 200+ blocks of varied size', () => {
    const state = stateOf(scaleFixture(220).blocks);
    expect(state.doc.childCount).toBeGreaterThanOrEqual(200);
    const { swept, mismatches } = sweep(state.doc);
    expect(mismatches, `${String(mismatches.length)} of ${String(swept)} swept positions mismatched`).toEqual([]);
  });
});

describe('ensureRealized', () => {
  it('returns the DOM element and rect for the block containing a position', () => {
    const state = three();
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = new EditorView(mount, { state });
    try {
      const secondStart = state.doc.child(0).nodeSize;
      const realized = ensureRealized(view, secondStart + 1);
      expect(realized).not.toBeNull();
      expect(realized?.index).toBe(1);
      expect(realized?.dom.parentElement).toBe(view.dom);
      expect(realized?.dom).toBe(view.dom.children[1]);
      expect(typeof realized?.rect.top).toBe('number');
    } finally {
      view.destroy();
      mount.remove();
    }
  });
});

describe('ensureRealized in a windowed note', () => {
  function windowed() {
    const built = buildNoteEditState(
      Array.from({ length: 300 }, (_, i) => block('Text', [span(`line ${String(i)}`)])),
      undefined,
      { windowing: true },
    );
    if (!built.ok) throw new Error('fixture did not build');
    const el = document.body.appendChild(document.createElement('div'));
    return mountEditor({ mount: el, state: built.state, registry: built.registry, reserveHeights: true, chunkThreshold: 100000 });
  }

  it('leaves a block it only measures as a shell', () => {
    const { view } = windowed();
    let pos = 0;
    for (let i = 0; i < 200; i += 1) pos += view.state.doc.child(i).nodeSize;
    const realized = ensureRealized(view, pos + 1);
    expect(realized?.index).toBe(200);
    expect(realized?.dom.hasAttribute('data-shell')).toBe(true);
  });

  it('makes the block live when asked to scroll to it', () => {
    const { view } = windowed();
    let pos = 0;
    for (let i = 0; i < 200; i += 1) pos += view.state.doc.child(i).nodeSize;
    const realized = ensureRealized(view, pos + 1, { scroll: true });
    expect(realized?.dom.hasAttribute('data-shell')).toBe(false);
    expect(realized?.dom.textContent).toBe('line 200');
  });
});
