import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import type { BlockRegistry } from '../editor/registry/build';
import { lineIsCaretTarget, lineOf } from '../editor/blocks/shared';
import { inCaretlessLine } from '../editor/pipeline/container-caret';
import {
  EMPTY_SELECTION,
  orderedSids,
  selectAll,
  selectableEntries,
  type BlockSelection,
} from './block-selection';
import { buildDeleteSelected } from './delete-selected';
import { selectAllStage, selectBlockContent } from './select-all';

export interface BlockSelectionPluginState extends BlockSelection {
  readonly decorations: DecorationSet;
}

type BlockSelectionMeta =
  | { readonly type: 'set'; readonly selection: BlockSelection }
  | { readonly type: 'clear' };

export const blockSelectionKey = new PluginKey<BlockSelectionPluginState>('notes-block-selection');

const EMPTY: BlockSelectionPluginState = {
  ...EMPTY_SELECTION,
  decorations: DecorationSet.empty,
};

export function getBlockSelection(state: EditorState): BlockSelectionPluginState {
  return blockSelectionKey.getState(state) ?? EMPTY;
}

/** A live text range is collapsed in the same transaction so both selections are never active at once. */
export function setBlockSelection(view: EditorView, selection: BlockSelection): void {
  const tr = view.state.tr.setMeta(blockSelectionKey, { type: 'set', selection } satisfies BlockSelectionMeta);
  if (!view.state.selection.empty) {
    tr.setSelection(TextSelection.near(tr.doc.resolve(view.state.selection.from)));
  }
  view.dispatch(tr);
}

/** Keeps the selection through a document change that would otherwise end it. */
export function keepBlockSelection(tr: Transaction, selection: BlockSelection): Transaction {
  return tr.setMeta(blockSelectionKey, { type: 'set', selection } satisfies BlockSelectionMeta);
}

export function clearBlockSelection(view: EditorView): void {
  if (getBlockSelection(view.state).selected.size === 0) return;
  view.dispatch(view.state.tr.setMeta(blockSelectionKey, { type: 'clear' } satisfies BlockSelectionMeta));
}

const positionCache = new WeakMap<PMNode, Map<string, { pos: number; size: number }>>();

function positionsOf(doc: PMNode, registry: BlockRegistry): Map<string, { pos: number; size: number }> {
  const cached = positionCache.get(doc);
  if (cached) return cached;
  const map = new Map<string, { pos: number; size: number }>();
  for (const entry of selectableEntries(doc, registry)) {
    map.set(entry.sid, { pos: entry.pos, size: entry.node.nodeSize });
  }
  positionCache.set(doc, map);
  return map;
}

function decorationsFor(doc: PMNode, registry: BlockRegistry, selected: ReadonlySet<string>): DecorationSet {
  if (selected.size === 0) return DecorationSet.empty;
  const positions = positionsOf(doc, registry);
  const decos: Decoration[] = [];
  for (const sid of selected) {
    const at = positions.get(sid);
    if (at) decos.push(Decoration.node(at.pos, at.pos + at.size, { class: 'notes-block-selected' }));
  }
  return DecorationSet.create(doc, decos);
}

const listeners = new WeakMap<EditorView, Set<(state: BlockSelectionPluginState) => void>>();

export function subscribeBlockSelection(
  view: EditorView,
  listener: (state: BlockSelectionPluginState) => void,
): () => void {
  const set = listeners.get(view) ?? new Set();
  set.add(listener);
  listeners.set(view, set);
  return () => {
    set.delete(listener);
  };
}

function notify(view: EditorView, state: BlockSelectionPluginState): void {
  const set = listeners.get(view);
  if (!set) return;
  for (const listener of set) listener(state);
}

function endOfLastSelected(
  doc: PMNode,
  registry: BlockRegistry,
  selected: ReadonlySet<string>,
): number | null {
  const entries = selectableEntries(doc, registry);
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (!selected.has(entry.sid) || !lineIsCaretTarget(entry.node.type)) continue;
    const line = lineOf(entry.node);
    if (line) return entry.pos + 2 + line.content.size;
  }
  return null;
}

function isSelectAll(event: KeyboardEvent): boolean {
  if (event.key !== 'a' && event.key !== 'A') return false;
  if (!(event.ctrlKey || event.metaKey)) return false;
  return !event.shiftKey && !event.altKey;
}

export function blockSelectionPlugin(registry: BlockRegistry): Plugin<BlockSelectionPluginState> {
  return new Plugin<BlockSelectionPluginState>({
    key: blockSelectionKey,
    state: {
      init: () => EMPTY,
      apply(tr, old, _oldState, newState): BlockSelectionPluginState {
        const meta = tr.getMeta(blockSelectionKey) as BlockSelectionMeta | undefined;

        if (meta?.type === 'set') {
          return {
            ...meta.selection,
            decorations: decorationsFor(newState.doc, registry, meta.selection.selected),
          };
        }
        if (meta?.type === 'clear') {
          return EMPTY;
        }

        if (old.selected.size === 0) return old;
        if (tr.docChanged || tr.selectionSet) return EMPTY;
        return old;
      },
    },
    props: {
      decorations(this: Plugin<BlockSelectionPluginState>, state) {
        return this.getState(state)?.decorations ?? DecorationSet.empty;
      },
      handleKeyDown(view, event) {
        const selection = getBlockSelection(view.state);

        if (selection.selected.size > 0) {
          if (event.key === 'Escape') {
            clearBlockSelection(view);
            return true;
          }
          if (event.key === 'Backspace' || event.key === 'Delete') {
            const tr = buildDeleteSelected(view.state, registry, selection.selected);
            if (tr) {
              view.dispatch(tr);
              view.focus();
              return true;
            }
            // The selection ends so Backspace cannot delete a character out of sight.
            clearBlockSelection(view);
            return true;
          }
          if (event.key === 'Enter') {
            // Modifiers are ignored so no soft break is written into the hidden caret's block.
            const at = endOfLastSelected(view.state.doc, registry, selection.selected);
            if (at !== null) {
              view.dispatch(
                view.state.tr
                  .setSelection(TextSelection.create(view.state.doc, at))
                  .scrollIntoView(),
              );
            } else {
              clearBlockSelection(view);
            }
            view.focus();
            return true;
          }
        }

        if (isSelectAll(event)) {
          const stage = selectAllStage(view.state, selection.selected.size > 0);
          if (stage.stage === 'block') {
            view.dispatch(selectBlockContent(view.state, stage.range));
            return true;
          }
          const order = orderedSids(view.state.doc, registry);
          if (order.length > 0) {
            // The editor has focus here. A following Delete or Escape reaches this plugin.
            setBlockSelection(view, selectAll(order));
            return true;
          }
        }

        return false;
      },
      handleTextInput(view, _from, _to, text) {
        const selection = getBlockSelection(view.state);
        if (selection.selected.size === 0) return false;
        const tr = buildDeleteSelected(view.state, registry, selection.selected);
        if (!tr) {
          clearBlockSelection(view);
          return false;
        }
        // Text on a caretless line would be dropped on the next load so the character is given up.
        if (tr.selection instanceof TextSelection && !inCaretlessLine(tr.selection.$from)) {
          tr.insertText(text, tr.selection.from);
        }
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    },
    view(editorView) {
      return {
        update(view, prevState) {
          const next = getBlockSelection(view.state);
          const prev = getBlockSelection(prevState);
          if (next !== prev) notify(view, next);
        },
        destroy() {
          listeners.delete(editorView);
        },
      };
    },
  });
}
