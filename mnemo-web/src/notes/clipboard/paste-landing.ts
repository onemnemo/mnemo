// Where a paste lands when it had to wait for a copy. The note can be edited in the meantime, and then
// nothing is replaced and the caret stays with the user.

import type { Node as PMNode } from 'prosemirror-model';
import { PluginKey, TextSelection, type EditorState, type Selection, type StateField, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import { asOwnUndoStep } from '../editor/history';
import { onlyNamesBlocks } from '../editor/pipeline/block-identity';
import { inCaretlessLine } from '../editor/pipeline/container-caret';
import { blockSelectionKey, getBlockSelection, setBlockSelection } from '../selection/block-selection-plugin';
import { GapCursor } from '../selection/gap-cursor';

interface PastePlace {
  readonly pos: number;
  /** False once the user has edited the note or moved away. */
  readonly atCaret: boolean;
}

type PastePlaces = ReadonlyMap<symbol, PastePlace>;

type PlaceMeta =
  | { readonly type: 'wait'; readonly id: symbol; readonly pos: number }
  | { readonly type: 'land'; readonly id: symbol; readonly end: number }
  | { readonly type: 'release'; readonly id: symbol };

export const pastePlacesKey = new PluginKey<PastePlaces>('mnemo-paste-places');

const metaOf = (tr: Transaction) => tr.getMeta(pastePlacesKey) as PlaceMeta | undefined;

/** The places of the waiting pastes, moved along with every edit. */
export const pastePlaces: StateField<PastePlaces> = {
  init: () => new Map(),
  apply(tr, held, before, after) {
    const meta = metaOf(tr);
    if (meta?.type === 'wait') return new Map(held).set(meta.id, { pos: meta.pos, atCaret: true });
    if (held.size === 0) return held;
    if (meta?.type === 'release') return new Map([...held].filter(([id]) => id !== meta.id));

    const landed = meta?.type === 'land' ? held.get(meta.id) : undefined;
    // What the editor appends to a landing, such as the ids of the new blocks, is not the user moving away.
    const root = tr.getMeta('appendedTransaction') as Transaction | undefined;
    const moved =
      metaOf(root ?? tr)?.type !== 'land' &&
      (tr.docChanged || tr.getMeta(blockSelectionKey) !== undefined || !after.selection.eq(before.selection));
    if (!moved && !tr.docChanged) return held;

    const at = (pos: number) => (onlyNamesBlocks(tr) ? pos : tr.mapping.map(pos));
    const next = new Map<symbol, PastePlace>();
    for (const [id, place] of held) {
      if (meta?.type === 'land' && landed && place.pos === landed.pos) {
        // A second paste at the same place goes below the first.
        next.set(id, { pos: meta.end, atCaret: place.atCaret && landed.atCaret });
      } else {
        next.set(id, { pos: at(place.pos), atCaret: place.atCaret && !moved });
      }
    }
    return next;
  },
};

export interface PasteLanding {
  /** Keeps the place while the paste waits. Returns what ends the wait. */
  hold(): () => void;
  /** Builds the paste at the caret, or at the kept place once the user has moved on. */
  build(state: EditorState, place: (state: EditorState) => Transaction): Transaction;
  send(tr: Transaction): void;
}

export function pasteLanding(view: EditorView): PasteLanding {
  const id = Symbol('paste');
  const placeIn = (state: EditorState) => pastePlacesKey.getState(state)?.get(id);
  const tell = (meta: PlaceMeta) => view.dispatch(view.state.tr.setMeta(pastePlacesKey, meta));

  return {
    hold() {
      tell({ type: 'wait', id, pos: endOfSelection(view.state) });
      return () => {
        if (!view.isDestroyed) tell({ type: 'release', id });
      };
    },

    build(state, place) {
      const kept = placeIn(state);
      if (!kept) return place(state);
      const away = !kept.atCaret;
      const tr = place(away ? state.apply(state.tr.setSelection(selectionAt(state.doc, kept.pos))) : state);
      tr.setMeta(pastePlacesKey, { type: 'land', id, end: tr.selection.to } satisfies PlaceMeta);
      return away ? tr.setSelection(keptSelection(state.selection, tr)) : tr;
    },

    send(tr) {
      if (placeIn(view.state)?.atCaret !== false) {
        view.dispatch(asOwnUndoStep(tr).scrollIntoView());
        return;
      }
      const blocks = getBlockSelection(view.state);
      view.dispatch(asOwnUndoStep(tr));
      // The pasted blocks get their ids in a transaction of their own, which ends a block selection.
      if (blocks.selected.size > 0) setBlockSelection(view, blocks);
    },
  };
}

function endOfSelection(state: EditorState): number {
  const { selected } = getBlockSelection(state);
  let end = -1;
  if (selected.size > 0) {
    state.doc.descendants((node, pos) => {
      if (selected.has(String(node.attrs.sid ?? ''))) end = Math.max(end, pos + node.nodeSize);
      return !node.isTextblock;
    });
  }
  return end < 0 ? state.selection.to : end;
}

/** The selection that puts a paste at a place. A place without a caret of its own is a gap between blocks. */
function selectionAt(doc: PMNode, pos: number): Selection {
  const $pos = doc.resolve(pos);
  if (inCaretlessLine($pos)) return new GapCursor(doc.resolve($pos.after($pos.depth - 1)));
  return $pos.parent.isTextblock ? TextSelection.create(doc, pos) : new GapCursor($pos);
}

function keptSelection(selection: Selection, tr: Transaction): Selection {
  if (!(selection instanceof TextSelection)) return selection.map(tr.doc, tr.mapping);
  // A caret at the place itself stays before what was pasted.
  const at = (pos: number) => tr.doc.resolve(tr.mapping.map(pos, -1));
  return TextSelection.between(at(selection.anchor), at(selection.head));
}
