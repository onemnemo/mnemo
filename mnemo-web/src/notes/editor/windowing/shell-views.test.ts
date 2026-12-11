// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { resetFixtureIds, structuralFixtures } from '../mapper/fixtures';
import { mountEditor } from '../view/mount';
import { liveStateOf, liveTransaction } from './live-plugin';

const IGNORED = new Set(['class', 'style', 'data-shell', 'contenteditable', 'aria-hidden']);

function outerShape(element: Element): { tag: string; classes: string; attrs: string } {
  return {
    tag: element.tagName,
    classes: Array.from(element.classList).sort().join(' '),
    attrs: Array.from(element.attributes)
      .filter((a) => !IGNORED.has(a.name))
      .map((a) => `${a.name}=${a.value}`)
      .sort()
      .join(';'),
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('shell views', () => {
  it('give every top-level block type the outer shape of its live view', () => {
    resetFixtureIds();
    const blocks = structuralFixtures().flatMap((fixture) => fixture.blocks);
    const built = buildNoteEditState(blocks, undefined, { windowing: true });
    if (!built.ok) throw new Error('fixture did not build');
    const el = document.body.appendChild(document.createElement('div'));
    const { view } = mountEditor({ mount: el, state: built.state, registry: built.registry, reserveHeights: true, chunkThreshold: 100000 });
    const ctx = liveStateOf(view.state)!.ctx;

    // The first blocks hold the caret. The whole note is pushed out of the window and then every block is made
    // live.
    view.updateState(view.state.apply(liveTransaction(view.state, { range: { top: 1e9, bottom: 1e9 + 10 } })));
    const everyIndex = Array.from({ length: view.state.doc.childCount }, (_, i) => i);
    const shells = everyIndex.flatMap((i) => (view.dom.children[i].hasAttribute('data-shell') ? [{ i, shape: outerShape(view.dom.children[i]) }] : []));
    expect(shells.length).toBeGreaterThan(10);

    const types = new Set<string>();
    ctx.actions!.withLive(everyIndex, () => {
      for (const { i, shape } of shells) {
        types.add(view.state.doc.child(i).type.name);
        expect(view.dom.children[i].hasAttribute('data-shell')).toBe(false);
        expect(outerShape(view.dom.children[i])).toEqual(shape);
      }
    });
    expect(types.size).toBeGreaterThan(8);
  });

  it('keep list labels on the block they belong to', () => {
    resetFixtureIds();
    const blocks = structuralFixtures().flatMap((fixture) => fixture.blocks);
    const built = buildNoteEditState(blocks, undefined, { windowing: true });
    if (!built.ok) throw new Error('fixture did not build');
    const el = document.body.appendChild(document.createElement('div'));
    const { view } = mountEditor({ mount: el, state: built.state, registry: built.registry, reserveHeights: true, chunkThreshold: 100000 });
    view.updateState(view.state.apply(liveTransaction(view.state, { range: { top: 1e9, bottom: 1e9 + 10 } })));
    for (let i = 0; i < view.state.doc.childCount; i += 1) {
      const node = view.state.doc.child(i);
      const sid = String(node.attrs.sid);
      const element = view.dom.children[i];
      const labelled = Array.from(element.classList).filter((c) => c.startsWith('nl-'));
      for (const name of labelled) expect(name).toBe(`nl-${sid}`);
    }
  });

  it('are empty, hidden from assistive tech and given a height', () => {
    resetFixtureIds();
    const blocks = structuralFixtures().flatMap((fixture) => fixture.blocks);
    const built = buildNoteEditState(blocks, undefined, { windowing: true });
    if (!built.ok) throw new Error('fixture did not build');
    const el = document.body.appendChild(document.createElement('div'));
    const { view } = mountEditor({ mount: el, state: built.state, registry: built.registry, reserveHeights: true, chunkThreshold: 100000 });
    view.updateState(view.state.apply(liveTransaction(view.state, { range: { top: 1e9, bottom: 1e9 + 10 } })));
    const shells = Array.from(view.dom.children).filter((c) => c.hasAttribute('data-shell')) as HTMLElement[];
    expect(shells.length).toBeGreaterThan(10);
    for (const shell of shells) {
      expect(shell.childNodes.length).toBe(0);
      expect(shell.getAttribute('aria-hidden')).toBe('true');
      expect(shell.getAttribute('contenteditable')).toBe('false');
      expect(parseFloat(shell.style.height)).toBeGreaterThan(0);
    }
  });
});
