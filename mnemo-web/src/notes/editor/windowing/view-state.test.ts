// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import { mountEditor } from '../view/mount';
import { liveStateOf, liveTransaction } from './live-plugin';
import { blockLocal, blockPin } from './view-state';

function mount(count: number, windowing: boolean) {
  resetFixtureIds();
  const built = buildNoteEditState(
    Array.from({ length: count }, (_, i) => block('Text', [span(`line ${String(i)}`)])),
    undefined,
    { windowing },
  );
  if (!built.ok) throw new Error('fixture did not build');
  const el = document.body.appendChild(document.createElement('div'));
  return mountEditor({ mount: el, state: built.state, registry: built.registry, reserveHeights: true, chunkThreshold: 100000 }).view;
}

const sidOf = (view: ReturnType<typeof mount>, index: number) => String(view.state.doc.child(index).attrs.sid);

afterEach(() => {
  document.body.replaceChildren();
});

describe('blockLocal', () => {
  it('gives a rebuilt view the state the earlier one left', () => {
    const view = mount(5, true);
    const first = blockLocal(view, 'abc', 'code', () => ({ expanded: false }));
    first.expanded = true;
    expect(blockLocal(view, 'abc', 'code', () => ({ expanded: false })).expanded).toBe(true);
  });

  it('keeps blocks and kinds apart', () => {
    const view = mount(5, true);
    const a = blockLocal(view, 'abc', 'code', () => ({ n: 1 }));
    expect(blockLocal(view, 'def', 'code', () => ({ n: 2 })).n).toBe(2);
    expect(blockLocal(view, 'abc', 'image', () => ({ n: 3 })).n).toBe(3);
    expect(a.n).toBe(1);
  });

  it('does not share the state of a block that has no sid yet', () => {
    const view = mount(5, true);
    blockLocal(view, '', 'code', () => ({ n: 1 })).n = 9;
    expect(blockLocal(view, '', 'code', () => ({ n: 1 })).n).toBe(1);
  });

  it('is separate for each view', () => {
    const view = mount(5, true);
    const other = mount(5, true);
    blockLocal(view, 'abc', 'code', () => ({ n: 1 })).n = 5;
    expect(blockLocal(other, 'abc', 'code', () => ({ n: 1 })).n).toBe(1);
  });

  it('keeps the state in each block view when the note is not windowed', () => {
    const view = mount(5, false);
    blockLocal(view, 'abc', 'code', () => ({ n: 1 })).n = 5;
    expect(blockLocal(view, 'abc', 'code', () => ({ n: 1 })).n).toBe(1);
  });
});

describe('blockPin', () => {
  it('keeps a block live outside the window, with its real position as the hint', () => {
    const view = mount(300, true);
    const sid = sidOf(view, 250);
    const pin = blockPin(view, 'test');
    expect(view.dom.children[250].hasAttribute('data-shell')).toBe(true);
    pin.sync(sid, true);
    expect(liveStateOf(view.state)!.ctx.pinnedHints()).toEqual([{ sid, index: 250 }]);
    view.updateState(view.state.apply(liveTransaction(view.state, { range: { top: 0, bottom: 900 } })));
    expect(view.dom.children[250].hasAttribute('data-shell')).toBe(false);
    pin.sync(sid, false);
    expect(liveStateOf(view.state)!.ctx.pinnedHints()).toEqual([]);
  });

  it('takes the pin once the block gets its sid, and keeps it after a scroll far away', () => {
    const view = mount(300, true);
    const ctx = liveStateOf(view.state)!.ctx;
    const pin = blockPin(view, 'test');
    // An upload starts before the block has an id.
    pin.sync('', true);
    expect(ctx.pinnedHints()).toEqual([]);
    pin.sync(sidOf(view, 250), true);
    view.updateState(view.state.apply(liveTransaction(view.state, { range: { top: 100 * 38, bottom: 100 * 38 + 900 } })));
    expect(view.dom.children[250].hasAttribute('data-shell')).toBe(false);
    pin.release();
    expect(ctx.pinnedHints()).toEqual([]);
  });

  it('moves the pin when the sid changes', () => {
    const view = mount(300, true);
    const ctx = liveStateOf(view.state)!.ctx;
    const pin = blockPin(view, 'test');
    pin.sync(sidOf(view, 250), true);
    pin.sync(sidOf(view, 260), true);
    expect(ctx.pinnedHints().map((h) => h.index)).toEqual([260]);
  });

  it('does nothing in a note that is not windowed', () => {
    const view = mount(300, false);
    const pin = blockPin(view, 'test');
    expect(() => pin.sync(sidOf(view, 5), true)).not.toThrow();
  });
});
