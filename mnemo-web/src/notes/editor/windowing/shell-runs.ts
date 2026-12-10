import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { HeightModel } from '../heights/model';
import { gapBetween, type Margins } from '../heights/gaps';
import type { WindowingContext } from './context';
import { afterBlocksDrawn } from '../view/top-level-update';
import { withObserverPaused } from './dom-observer';
import { liveStateOf } from './live-plugin';
import { MIN_RUN_BLOCKS } from './live-set';
import { SHELL_ATTRIBUTE } from './shell-views';

// Every shell is still a box the browser lays out, so on a long note each layout, style pass and
// hit test walks every block even when few are live. Each run of shells between live blocks is
// drawn as its first shell, sized to the whole run, and the rest are hidden, so the browser only
// lays out the live blocks and one box per run.

export const RUNS_ATTRIBUTE = 'data-shell-runs';
export const SPACER_ATTRIBUTE = 'data-spacer';
export const SPACER_HEIGHT = '--shell-run';

const NO_MARGINS: Margins = { topPositive: 0, topNegative: 0, bottomPositive: 0, bottomNegative: 0 };

/** The runs of indices in [0, count) that are not live, as [start, end) pairs. */
export function shellRuns(live: readonly number[], count: number): [number, number][] {
  const sorted = [...live].filter((i) => i >= 0 && i < count).sort((a, b) => a - b);
  const runs: [number, number][] = [];
  let next = 0;
  for (const index of sorted) {
    if (index > next) runs.push([next, index]);
    next = Math.max(next, index + 1);
  }
  if (next < count) runs.push([next, count]);
  return runs;
}

/** The distance from the top of a run's box to the top of its first block. */
export function runLead(model: HeightModel, start: number): number {
  if (start === 0) return gapBetween(NO_MARGINS, model.marginsAt(0));
  return model.gapAfter(start - 1) - gapBetween(model.marginsAt(start - 1), NO_MARGINS);
}

/** The height a run's first shell needs so the block after the run sits where the model puts it. The shell has no margins. */
export function runHeight(model: HeightModel, start: number, end: number): number {
  const count = model.count;
  // From the top of the run's first block to the top of the block after it, or to the bottom of the last block.
  let height = end < count ? model.offsetOf(end) - model.offsetOf(start) : model.offsetOf(count - 1) + model.height(count - 1) - model.offsetOf(start);
  height += runLead(model, start);
  if (end < count) height -= gapBetween(NO_MARGINS, model.marginsAt(end));
  return Math.max(0, height);
}

interface Desc {
  readonly dom: HTMLElement;
}

export function shellRunsPlugin(ctx: WindowingContext, minBlocks = MIN_RUN_BLOCKS): Plugin {
  return new Plugin({
    view(view) {
      const runs = new ShellRuns(view, ctx, minBlocks);
      ctx.shellRuns = runs;
      runs.update();
      // Undoing a delete of a whole long note would otherwise lay out every shell once, to place the selection.
      afterBlocksDrawn.set(view, () => runs.update(false));
      return {
        update: () => runs.update(),
        destroy: () => {
          afterBlocksDrawn.delete(view);
          if (ctx.shellRuns === runs) ctx.shellRuns = null;
          runs.destroy();
        },
      };
    },
  });
}

export class ShellRuns {
  private spacers = new Map<HTMLElement, string>();
  private active = false;
  private readonly view: EditorView;
  private readonly ctx: WindowingContext;
  private readonly minBlocks: number;

  constructor(view: EditorView, ctx: WindowingContext, minBlocks: number) {
    this.view = view;
    this.ctx = ctx;
    this.minBlocks = minBlocks;
  }

  /** ProseMirror's observer must not be started again in the middle of one of its own updates. */
  update(pause = true): void {
    const view = this.view;
    if (view.isDestroyed) return;
    const doc = view.state.doc;
    const count = doc.childCount;
    const live = liveStateOf(view.state)?.indices;
    const kids = (view as unknown as { docView?: { children: readonly Desc[] } }).docView?.children;
    if (!live || !kids || count < this.minBlocks || kids.length !== count) {
      this.clear(pause);
      return;
    }
    this.ctx.syncDoc(doc);
    const model = this.ctx.model;
    if (model.count !== count) {
      this.clear(pause);
      return;
    }
    const wanted = new Map<HTMLElement, string>();
    for (const [start, end] of shellRuns(live, count)) {
      const dom = kids[start]?.dom;
      if (!dom || !dom.hasAttribute(SHELL_ATTRIBUTE)) {
        this.clear(pause);
        return;
      }
      wanted.set(dom, `${String(Math.round(runHeight(model, start, end) * 64) / 64)}px`);
    }
    let same = this.active && wanted.size === this.spacers.size;
    if (same) for (const [dom, height] of wanted) if (this.spacers.get(dom) !== height) same = false;
    if (same) return;
    const before = this.spacers;
    this.spacers = wanted;
    const write = (): void => {
      for (const dom of before.keys()) {
        if (wanted.has(dom)) continue;
        dom.removeAttribute(SPACER_ATTRIBUTE);
        dom.style.removeProperty(SPACER_HEIGHT);
      }
      for (const [dom, height] of wanted) {
        if (before.get(dom) === height) continue;
        dom.style.setProperty(SPACER_HEIGHT, height);
        if (!before.has(dom)) dom.setAttribute(SPACER_ATTRIBUTE, '');
      }
      if (!this.active) view.dom.setAttribute(RUNS_ATTRIBUTE, '');
      this.active = true;
    };
    if (pause) withObserverPaused(view, write);
    else write();
  }

  private clear(pause = true): void {
    this.active = false;
    if (!this.view.dom.hasAttribute(RUNS_ATTRIBUTE) && this.spacers.size === 0) return;
    const before = this.spacers;
    this.spacers = new Map();
    const write = (): void => {
      this.view.dom.removeAttribute(RUNS_ATTRIBUTE);
      for (const dom of before.keys()) {
        dom.removeAttribute(SPACER_ATTRIBUTE);
        dom.style.removeProperty(SPACER_HEIGHT);
      }
    };
    if (pause) withObserverPaused(this.view, write);
    else write();
  }

  destroy(): void {
    if (!this.view.isDestroyed) this.clear();
  }
}
