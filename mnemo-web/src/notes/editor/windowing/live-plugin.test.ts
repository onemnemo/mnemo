// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import { mountEditor } from '../view/mount';
import { liveStateOf, liveTransaction } from './live-plugin';

const PITCH = 38;

function mount(count: number) {
  resetFixtureIds();
  const built = buildNoteEditState(
    Array.from({ length: count }, (_, i) => block('Text', [span(`line ${String(i)}`)])),
    undefined,
    { windowing: true },
  );
  if (!built.ok) throw new Error('fixture did not build');
  const el = document.body.appendChild(document.createElement('div'));
  const mounted = mountEditor({ mount: el, state: built.state, registry: built.registry, reserveHeights: true, chunkThreshold: 100000 });
  return { ...mounted, ctx: liveStateOf(mounted.view.state)!.ctx };
}

function moveTo(view: ReturnType<typeof mount>['view'], top: number, height = 900): void {
  view.updateState(view.state.apply(liveTransaction(view.state, { range: { top, bottom: top + height } })));
}

const shellsOf = (view: ReturnType<typeof mount>['view']) =>
  Array.from(view.dom.children).flatMap((el, i) => (el.hasAttribute('data-shell') ? [i] : []));

afterEach(() => {
  document.body.replaceChildren();
});

describe('windowing plugin', () => {
  it('draws the blocks outside the window as empty shells', () => {
    const { view } = mount(300);
    const shells = shellsOf(view);
    expect(shells.length).toBeGreaterThan(200);
    expect(view.dom.hasAttribute('data-windowing')).toBe(true);
    for (const i of shells.slice(0, 20)) {
      expect(view.dom.children[i].childElementCount).toBe(0);
      expect(view.dom.children[i].getAttribute('aria-hidden')).toBe('true');
    }
    expect(view.dom.children[0].hasAttribute('data-shell')).toBe(false);
  });

  it('follows the range and rebuilds blocks in both directions', () => {
    const { view } = mount(300);
    // The caret starts in the first block, so the blocks at the top stay live and the ones after them are tested.
    const before = view.dom.children[10];
    moveTo(view, 150 * PITCH);
    expect(view.dom.children[10].hasAttribute('data-shell')).toBe(true);
    expect(view.dom.children[150].hasAttribute('data-shell')).toBe(false);
    expect(before.isConnected).toBe(false);
    moveTo(view, 0);
    expect(view.dom.children[10].hasAttribute('data-shell')).toBe(false);
    expect(view.dom.children[150].hasAttribute('data-shell')).toBe(true);
  });

  it('keeps the blocks around the selection live while the window is elsewhere', () => {
    const { view } = mount(300);
    let pos = 0;
    for (let i = 0; i < 10; i += 1) pos += view.state.doc.child(i).nodeSize;
    view.updateState(view.state.apply(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 2))));
    moveTo(view, 200 * PITCH);
    const live = [8, 9, 10, 11, 12].map((i) => view.dom.children[i].hasAttribute('data-shell'));
    expect(live).toEqual([false, false, false, false, false]);
    expect(view.dom.children[20].hasAttribute('data-shell')).toBe(true);
  });

  it('keeps a pinned block live and lets it go when the pin is released', () => {
    const { view, ctx } = mount(300);
    const sid = String(view.state.doc.child(5).attrs.sid);
    const release = ctx.pin(sid, 'test');
    moveTo(view, 200 * PITCH);
    expect(view.dom.children[5].hasAttribute('data-shell')).toBe(false);
    release();
    moveTo(view, 201 * PITCH);
    expect(view.dom.children[5].hasAttribute('data-shell')).toBe(true);
  });

  it('keeps live blocks on the same blocks after a block is inserted above the window', () => {
    const { view } = mount(300);
    moveTo(view, 150 * PITCH);
    const sid = String(view.state.doc.child(150).attrs.sid);
    const paragraph = view.state.schema.nodes[view.state.doc.child(0).type.name];
    view.dispatch(view.state.tr.insert(0, paragraph.createAndFill()!));
    // Every index moved by one, so the live blocks are found again from the new tree.
    const live = liveStateOf(view.state)!.indices;
    expect(live.map((i) => String(view.state.doc.child(i).attrs.sid))).toContain(sid);
    for (const i of live) expect(view.dom.children[i].hasAttribute('data-shell')).toBe(false);
    for (const i of shellsOf(view)) expect(live).not.toContain(i);
  });

  it('keeps the live blocks after typing without changing which ones they are', () => {
    const { view } = mount(300);
    const before = liveStateOf(view.state)!.indices;
    const dom = view.dom.children[3];
    view.dispatch(view.state.tr.insertText('abc', 6));
    expect(liveStateOf(view.state)!.indices).toEqual(before);
    expect(view.dom.children[3]).toBe(dom);
  });

  it('holds a block until six newer holds push it out', () => {
    const { view } = mount(300);
    const hold = (index: number) => {
      const sid = String(view.state.doc.child(index).attrs.sid);
      view.updateState(view.state.apply(liveTransaction(view.state, { hold: [{ sid, index }] })));
    };
    hold(250);
    expect(view.dom.children[250].hasAttribute('data-shell')).toBe(false);
    for (let i = 251; i < 257; i += 1) hold(i);
    expect(view.dom.children[250].hasAttribute('data-shell')).toBe(true);
    expect(view.dom.children[256].hasAttribute('data-shell')).toBe(false);
  });

  it('keeps a measuring pass live and then lets it go', () => {
    const { view, ctx } = mount(300);
    const seen = ctx.actions!.withLive([250, 251], () =>
      [250, 251].map((i) => view.dom.children[i].hasAttribute('data-shell')),
    );
    expect(seen).toEqual([false, false]);
    expect(view.dom.children[250].hasAttribute('data-shell')).toBe(true);
  });

  it('builds a shell with the height the model holds for its block', () => {
    const { view, ctx } = mount(300);
    ctx.model.record(250, 77);
    const hold = (index: number) => {
      const sid = String(view.state.doc.child(index).attrs.sid);
      view.updateState(view.state.apply(liveTransaction(view.state, { hold: [{ sid, index }] })));
    };
    hold(250);
    for (let i = 251; i < 257; i += 1) hold(i);
    const shell = view.dom.children[250] as HTMLElement;
    expect(shell.hasAttribute('data-shell')).toBe(true);
    expect(shell.style.height).toBe('77px');
  });
});
