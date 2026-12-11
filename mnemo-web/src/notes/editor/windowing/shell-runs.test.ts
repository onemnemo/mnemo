// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import { HeightModel } from '../heights/model';
import { mountEditor } from '../view/mount';
import { measure } from '../chrome/useBlockDrag';
import { firstRowTouching, lastRowTouching } from '../../selection/marquee-hit';
import { liveStateOf } from './live-plugin';
import { rowRects } from './row-rects';
import { MIN_RUN_BLOCKS } from './live-set';
import { RUNS_ATTRIBUTE, runHeight, runLead, shellRuns, SPACER_ATTRIBUTE, SPACER_HEIGHT } from './shell-runs';
import { SHELL_ATTRIBUTE } from './shell-views';

const VIEWPORT = 600;
const open: ReturnType<typeof mountEditor>[] = [];

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  for (const editor of open.splice(0)) editor.destroy();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function mount(count: number) {
  resetFixtureIds();
  const built = buildNoteEditState(
    Array.from({ length: count }, (_, i) => block('Text', [span(`line ${String(i)}`)])),
    undefined,
    { windowing: true },
  );
  if (!built.ok) throw new Error('fixture did not build');
  const scroller = document.body.appendChild(document.createElement('div'));
  scroller.style.overflowY = 'auto';
  const host = scroller.appendChild(document.createElement('div'));
  Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: VIEWPORT });
  let scrollTop = 0;
  Object.defineProperty(scroller, 'scrollTop', { configurable: true, get: () => scrollTop, set: (v: number) => (scrollTop = v) });
  scroller.getBoundingClientRect = () => new DOMRect(0, 0, 800, VIEWPORT);
  const mounted = mountEditor({ mount: host, state: built.state, registry: built.registry, reserveHeights: true, chunkThreshold: 100000 });
  open.push(mounted);
  mounted.view.dom.getBoundingClientRect = () => new DOMRect(0, -scrollTop, 700, 0);
  return {
    view: mounted.view,
    scrollTo(top: number) {
      scrollTop = top;
      scroller.dispatchEvent(new Event('scroll'));
    },
  };
}

function checkRuns(view: ReturnType<typeof mount>['view']): void {
  const live = liveStateOf(view.state)!.indices;
  const ctx = liveStateOf(view.state)!.ctx;
  const children = Array.from(view.dom.children) as HTMLElement[];
  const runs = shellRuns(live, children.length);
  expect(view.dom.hasAttribute(RUNS_ATTRIBUTE)).toBe(true);
  const spacers = children.flatMap((el, i) => (el.hasAttribute(SPACER_ATTRIBUTE) ? [i] : []));
  expect(spacers).toEqual(runs.map(([start]) => start));
  for (const [start, end] of runs) {
    const expected = Math.round(runHeight(ctx.model, start, end) * 64) / 64;
    expect(children[start].style.getPropertyValue(SPACER_HEIGHT)).toBe(`${String(expected)}px`);
    for (let i = start; i < end; i++) expect(children[i].hasAttribute(SHELL_ATTRIBUTE)).toBe(true);
  }
  for (const i of live) expect(children[i].hasAttribute(SHELL_ATTRIBUTE)).toBe(false);
}

describe('shell runs', () => {
  it('finds the runs between live blocks', () => {
    expect(shellRuns([3, 4, 9], 12)).toEqual([[0, 3], [5, 9], [10, 12]]);
    expect(shellRuns([0, 1, 2], 3)).toEqual([]);
    expect(shellRuns([5, 2, 5], 6)).toEqual([[0, 2], [3, 5]]);
    expect(shellRuns([], 4)).toEqual([[0, 4]]);
  });

  it('sizes a run so the block after it keeps its place', () => {
    const model = new HeightModel({ estimate: () => 30 });
    const nodes = Array.from({ length: 6 }, (_, i) => ({ attrs: { sid: `s${String(i)}` }, type: { name: 'p' } })) as never[];
    model.setNodes(nodes);
    // Default margins are 8px below each block and none above. Each block takes 38px.
    expect(runHeight(model, 2, 4)).toBe(2 * 38);
    expect(runHeight(model, 0, 3)).toBe(3 * 38);
    expect(runHeight(model, 4, 6)).toBe(38 + 30);
  });

  it('draws one shell per run and moves the runs with the window', { timeout: 60_000 }, () => {
    const f = mount(MIN_RUN_BLOCKS + 200);
    checkRuns(f.view);
    f.scrollTo(30_000);
    checkRuns(f.view);
    f.scrollTo(5_000);
    checkRuns(f.view);
    const at = liveStateOf(f.view.state)!.indices[3];
    let pos = 0;
    for (let i = 0; i < at; i++) pos += f.view.state.doc.child(i).nodeSize;
    f.view.dispatch(f.view.state.tr.insertText('typed', pos + 1));
    checkRuns(f.view);
    f.view.dispatch(f.view.state.tr.delete(pos, pos + f.view.state.doc.child(at).nodeSize));
    checkRuns(f.view);
  });

  it('finds the blocks on screen although the folded ones have no box', { timeout: 60_000 }, () => {
    const f = mount(MIN_RUN_BLOCKS + 200);
    f.scrollTo(20_000);
    const { model } = liveStateOf(f.view.state)!.ctx;
    const children = Array.from(f.view.dom.children) as HTMLElement[];
    children.forEach((el, i) => {
      if (el.hasAttribute(SHELL_ATTRIBUTE) && !el.hasAttribute(SPACER_ATTRIBUTE)) return;
      const lead = el.hasAttribute(SPACER_ATTRIBUTE) ? runLead(model, i) : 0;
      el.getBoundingClientRect = () => new DOMRect(0, model.offsetOf(i) - lead - 20_000, 700, model.height(i));
    });
    const rectOf = rowRects(f.view);
    const count = children.length;
    const first = firstRowTouching(count, (i) => rectOf(i).bottom, 0);
    const last = lastRowTouching(count, (i) => rectOf(i).top, VIEWPORT);
    expect(first).toBe(model.indexAt(20_000));
    expect(last).toBe(model.indexAt(20_000 + VIEWPORT));

    document.elementFromPoint = () => children[first + 2];
    const { rows } = measure(f.view, 50);
    const live = liveStateOf(f.view.state)!.indices;
    expect(rows.length).toBeGreaterThan(last - first);
    for (const row of rows) expect(live).toContain(row.index);

    // With the pointer off the note the search falls back to the last block. That is far from the rows on screen.
    document.elementFromPoint = () => null;
    expect(measure(f.view, 50).rows).toEqual([]);
  });

  it('does not take a press between two blocks for a press below the note', { timeout: 60_000 }, () => {
    const f = mount(MIN_RUN_BLOCKS + 200);
    const { model } = liveStateOf(f.view.state)!.ctx;
    Array.from(f.view.dom.children).forEach((el, i) => {
      if (el.hasAttribute(SPACER_ATTRIBUTE)) el.getBoundingClientRect = () => new DOMRect(0, model.offsetOf(i) - runLead(model, i), 700, 0);
    });
    f.view.dom.lastElementChild!.getBoundingClientRect = () => new DOMRect(0, model.offsetOf(model.count - 1), 700, 30);
    const press = (clientY: number) => f.view.dom.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientY, bubbles: true, cancelable: true }));
    press(200);
    expect(f.view.state.doc.childCount).toBe(MIN_RUN_BLOCKS + 200);
    press(model.offsetOf(model.count - 1) + 500);
    expect(f.view.state.doc.childCount).toBe(MIN_RUN_BLOCKS + 201);
  });

  it('sizes the runs before the selection is placed', { timeout: 60_000 }, () => {
    const f = mount(MIN_RUN_BLOCKS - 1);
    expect(f.view.dom.hasAttribute(RUNS_ATTRIBUTE)).toBe(false);
    // Plugin views update after the selection. The runs must not wait for them.
    (f.view as unknown as { updatePluginViews: () => void }).updatePluginViews = () => undefined;
    const { doc, schema } = f.view.state;
    f.view.dispatch(f.view.state.tr.insert(0, schema.nodes.paragraph.create({ sid: 'added' }, schema.nodes.line.create())));
    expect(doc.childCount).toBe(MIN_RUN_BLOCKS - 1);
    checkRuns(f.view);
  });

  it('leaves a short note alone', () => {
    const f = mount(300);
    expect(f.view.dom.hasAttribute(RUNS_ATTRIBUTE)).toBe(false);
    expect(f.view.dom.querySelector(`[${SPACER_ATTRIBUTE}]`)).toBeNull();
  });
});
