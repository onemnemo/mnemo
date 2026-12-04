import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { WindowingContext } from './context';
import { liveIndices, sameIndices, type LiveRange, type SidHint } from './live-set';

// Blocks kept live because something pointed at them. The oldest are let go first.
const MAX_HELD = 6;

export interface LiveState {
  readonly ctx: WindowingContext;
  readonly range: LiveRange;
  readonly held: readonly SidHint[];
  /** Blocks made live for a measuring pass. They are set and cleared as a whole. */
  readonly fill: readonly SidHint[];
  readonly indices: readonly number[];
  readonly set: DecorationSet;
}

export interface LiveMeta {
  readonly range?: LiveRange;
  readonly hold?: readonly SidHint[];
  readonly fill?: readonly SidHint[];
}

export const liveKey = new PluginKey<LiveState>('windowingLive');

export function liveStateOf(state: EditorState): LiveState | null {
  return liveKey.getState(state) ?? null;
}

export function windowingOf(view: EditorView): WindowingContext | null {
  return liveStateOf(view.state)?.ctx ?? null;
}

export function liveTransaction(state: EditorState, meta: LiveMeta): Transaction {
  return state.tr.setMeta(liveKey, meta).setMeta('addToHistory', false);
}

function startsOf(doc: PMNode, indices: readonly number[]): number[] {
  const starts: number[] = [];
  let pos = 0;
  let next = 0;
  const last = indices.length === 0 ? -1 : indices[indices.length - 1];
  for (let i = 0; i <= last; i += 1) {
    if (indices[next] === i) {
      starts.push(pos);
      next += 1;
    }
    pos += doc.child(i).nodeSize;
  }
  return starts;
}

function decorate(doc: PMNode, indices: readonly number[]): DecorationSet {
  const starts = startsOf(doc, indices);
  return DecorationSet.create(
    doc,
    indices.map((index, k) => Decoration.node(starts[k], starts[k] + doc.child(index).nodeSize, {}, { live: true })),
  );
}

// The mapped set stands in for a rebuilt one only when it names the same blocks.
function mapsTo(mapped: DecorationSet, doc: PMNode, indices: readonly number[]): boolean {
  const found = mapped.find();
  if (found.length !== indices.length) return false;
  const starts = startsOf(doc, indices);
  for (let k = 0; k < starts.length; k += 1) if (found[k].from !== starts[k]) return false;
  return true;
}

function nextHeld(prev: readonly SidHint[], meta: LiveMeta | undefined): readonly SidHint[] {
  let held = prev;
  if (meta?.hold && meta.hold.length > 0) {
    const sids = new Set(meta.hold.map((hint) => hint.sid));
    held = [...prev.filter((hint) => !sids.has(hint.sid)), ...meta.hold].slice(-MAX_HELD);
  }
  return held;
}

// Which top-level blocks are live is a function of the state: the viewport window, the selection, the held and pinned blocks.
export function windowingPlugin(ctx: WindowingContext, initialRange: LiveRange): Plugin<LiveState> {
  return new Plugin<LiveState>({
    key: liveKey,
    state: {
      init(_config, state) {
        ctx.syncDoc(state.doc);
        const indices = liveIndices({
          doc: state.doc,
          selection: state.selection,
          model: ctx.model,
          range: initialRange,
          held: [],
          pinned: ctx.pinnedHints(),
          step: ctx.windowStep,
        });
        return { ctx, range: initialRange, held: [], fill: [], indices, set: decorate(state.doc, indices) };
      },
      apply(tr, prev, _old, state) {
        const meta = tr.getMeta(liveKey) as LiveMeta | undefined;
        ctx.syncDoc(state.doc);
        const range = meta?.range ?? prev.range;
        const held = nextHeld(prev.held, meta);
        const fill = meta?.fill ?? prev.fill;
        const indices = liveIndices({
          doc: state.doc,
          selection: state.selection,
          model: ctx.model,
          range,
          held: fill.length > 0 ? [...held, ...fill] : held,
          pinned: ctx.pinnedHints(),
          step: ctx.windowStep,
        });

        const same = sameIndices(indices, prev.indices);
        let set = prev.set;
        if (!same) set = decorate(state.doc, indices);
        else if (tr.docChanged) {
          const mapped = prev.set.map(tr.mapping, tr.doc);
          set = mapsTo(mapped, tr.doc, indices) ? mapped : decorate(state.doc, indices);
        }
        if (same && set === prev.set && range === prev.range && held === prev.held && fill === prev.fill) return prev;
        return { ctx, range, held, fill, indices: same ? prev.indices : indices, set };
      },
    },
    props: {
      decorations: (state) => liveKey.getState(state)?.set ?? null,
      attributes: { 'data-windowing': '' },
    },
  });
}
