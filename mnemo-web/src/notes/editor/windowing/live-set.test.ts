// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import { HeightModel } from '../heights/model';
import { liveIndices, MIN_RUN_BLOCKS, windowIndices, WINDOW_STEP } from './live-set';

function docOf(count: number) {
  resetFixtureIds();
  const built = buildNoteEditState(
    Array.from({ length: count }, (_, i) => block('Text', [span(`line ${String(i)}`)])),
    undefined,
    { windowing: false },
  );
  if (!built.ok) throw new Error('fixture did not build');
  return built.state;
}

function modelOf(state: ReturnType<typeof docOf>): HeightModel {
  const model = new HeightModel({ estimate: () => 30 });
  const nodes: import('prosemirror-model').Node[] = [];
  state.doc.forEach((child) => nodes.push(child));
  model.setNodes(nodes);
  return model;
}

// Every block is 30px with an 8px gap and a block starts every 38px.
const PITCH = 38;

describe('windowIndices', () => {
  it('covers the range and rounds the edges out to whole steps', () => {
    const model = modelOf(docOf(200));
    const [from, to] = windowIndices(model, { top: 50 * PITCH + 5, bottom: 70 * PITCH + 5 });
    expect(from).toBe(48);
    expect(to).toBe(71);
    expect(from % WINDOW_STEP).toBe(0);
    expect((to + 1) % WINDOW_STEP).toBe(0);
  });

  it('clamps to the document', () => {
    const model = modelOf(docOf(20));
    expect(windowIndices(model, { top: -500, bottom: 100000 })).toEqual([0, 19]);
  });

  it('is empty for an empty model', () => {
    expect(windowIndices(new HeightModel({ estimate: () => 30 }), { top: 0, bottom: 100 })[1]).toBe(-1);
  });
});

describe('liveIndices', () => {
  it('keeps the first and the last block live once hidden blocks are folded away', () => {
    const ends = (count: number): boolean[] => {
      const state = docOf(count);
      const middle = TextSelection.near(state.doc.resolve(Math.floor(state.doc.content.size / 2)));
      const live = liveIndices({ doc: state.doc, selection: middle, model: modelOf(state), range: { top: 300 * PITCH, bottom: 320 * PITCH }, held: [], pinned: [] });
      return [live.includes(0), live.includes(count - 1)];
    };
    expect(ends(MIN_RUN_BLOCKS - 1)).toEqual([false, false]);
    expect(ends(MIN_RUN_BLOCKS)).toEqual([true, true]);
  });

  it('adds the selection ends with two neighbours each', () => {
    const state = docOf(200);
    let pos = 0;
    for (let i = 0; i < 150; i += 1) pos += state.doc.child(i).nodeSize;
    const at = state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos + 2)));
    const live = liveIndices({
      doc: at.doc,
      selection: at.selection,
      model: modelOf(at),
      range: { top: 0, bottom: 5 * PITCH },
      held: [],
      pinned: [],
    });
    expect(live.filter((i) => i > 100)).toEqual([148, 149, 150, 151, 152]);
    expect(live[0]).toBe(0);
  });

  it('keeps held and pinned blocks by sid, wherever the hint points', () => {
    const state = docOf(200);
    const held = String(state.doc.child(90).attrs.sid);
    const pinned = String(state.doc.child(120).attrs.sid);
    const live = liveIndices({
      doc: state.doc,
      selection: state.selection,
      model: modelOf(state),
      range: { top: 0, bottom: PITCH },
      held: [{ sid: held, index: 3 }],
      pinned: [{ sid: pinned, index: 199 }],
    });
    expect(live).toContain(90);
    expect(live).toContain(120);
  });

  it('ignores a sid that is no longer in the document', () => {
    const state = docOf(30);
    const live = liveIndices({
      doc: state.doc,
      selection: state.selection,
      model: modelOf(state),
      range: { top: 0, bottom: PITCH },
      held: [{ sid: 'gone', index: 4 }],
      pinned: [],
    });
    expect(live.every((i) => i < 30)).toBe(true);
  });

  it('returns nothing for an empty document', () => {
    const state = docOf(1);
    const emptyDoc = state.doc.type.create(null, []);
    expect(
      liveIndices({
        doc: emptyDoc,
        selection: state.selection,
        model: new HeightModel({ estimate: () => 30 }),
        range: { top: 0, bottom: 100 },
        held: [],
        pinned: [],
      }),
    ).toEqual([]);
  });
});
