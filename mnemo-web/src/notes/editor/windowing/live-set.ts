import type { Node as PMNode } from 'prosemirror-model';
import type { Selection } from 'prosemirror-state';
import type { HeightModel } from '../heights/model';
import { indexOfSid } from './sid-index';

// The window edges move in steps of this many blocks, so a slow scroll does not rebuild the set on every block.
export const WINDOW_STEP = 8;

// A selection end keeps this many neighbours on each side live, so the arrow keys never leave the live blocks.
export const SELECTION_NEIGHBOURS = 2;

// From this many blocks the ones that are not live are hidden instead of drawn as empty boxes.
export const MIN_RUN_BLOCKS = 1000;

export interface LiveRange {
  readonly top: number;
  readonly bottom: number;
}

export interface SidHint {
  readonly sid: string;
  readonly index: number;
}

export interface LiveInputs {
  readonly doc: PMNode;
  readonly selection: Selection;
  readonly model: HeightModel;
  readonly range: LiveRange;
  /** Blocks kept live on request: a hover, a press, a jump. */
  readonly held: readonly SidHint[];
  /** Blocks with open chrome or view-local state. */
  readonly pinned: readonly SidHint[];
  readonly step?: number;
}

export function windowIndices(model: HeightModel, range: LiveRange, step = WINDOW_STEP): [number, number] {
  const last = model.count - 1;
  if (last < 0) return [0, -1];
  const first = Math.max(0, model.indexAt(Math.max(0, range.top)));
  const end = Math.min(last, model.indexAt(Math.max(0, range.bottom)));
  const from = first - (first % step);
  const to = Math.min(last, end + (step - 1 - (end % step)));
  return [from, to];
}

// The sorted indices of the top-level blocks that must be live. Always computed from the current document.
export function liveIndices(input: LiveInputs): number[] {
  const { doc, selection, model, range } = input;
  const count = doc.childCount;
  if (count === 0) return [];

  const live = new Set<number>();
  const [from, to] = windowIndices(model, range, input.step);
  for (let i = from; i <= to; i += 1) live.add(i);

  // The browser looks for a caret position from the ends of the editor when it takes focus or a selection leaves it.
  // It steps through hidden blocks in quadratic time, which froze a note of 50,000 blocks.
  if (count >= MIN_RUN_BLOCKS) live.add(0).add(count - 1);

  for (const end of [selection.$anchor, selection.$head]) {
    const at = Math.min(count - 1, end.index(0));
    const lo = Math.max(0, at - SELECTION_NEIGHBOURS);
    const hi = Math.min(count - 1, at + SELECTION_NEIGHBOURS);
    for (let i = lo; i <= hi; i += 1) live.add(i);
  }

  for (const group of [input.held, input.pinned]) {
    for (const entry of group) {
      const at = indexOfSid(doc, entry.sid, entry.index);
      if (at >= 0) live.add(at);
    }
  }
  return [...live].sort((a, b) => a - b);
}

export function sameIndices(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}
