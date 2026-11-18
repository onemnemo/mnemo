/**
 * The block-selection plugin: the selected-block set and its highlight, all
 * view-only.
 *
 * Like the find plugin, nothing here touches the document. The set lives in
 * plugin state and the highlight is a `DecorationSet`; every transaction this
 * plugin dispatches carries only a meta, never a step. The authority bumps the
 * revision and marks the note dirty strictly on `tr.docChanged`, so selecting,
 * extending, and clearing never dirty the note, move `Ver`, or wake autosave.
 *
 * The set is dropped the moment the document changes or the caret moves: an edit
 * or a click into text ends a block selection, which is what the desktop does
 * (any content change or focus clears it) and what keeps the set honest without
 * mapping it across edits. A scroll dispatches no transaction, so the set - and
 * its decorations, positioned by the unchanged document - survives scrolling
 * untouched, which is the one persistence the selection has to guarantee.
 *
 * Turning the sid set into decorations is O(document), so it is not done per
 * keystroke: it only runs when the set is deliberately changed. To keep even a
 * marquee drag cheap - many set changes over one unchanging document - the
 * sid->position map is cached by document identity, so each set after the first
 * on a given document costs only the size of the set.
 */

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

/**
 * Replace the selection with `selection` on a bare, non-document transaction.
 *
 * A live text range is collapsed at the same time, so a block selection and a
 * text selection are never both active - the desktop drops the text selection
 * when it marks blocks, and without this a Backspace would act on the block set
 * while the toolbar still pointed at a range. The collapse rides the same
 * transaction; because `apply` honors the `set` meta before its clear-on-
 * selection-change branch, collapsing here does not wipe the set being made.
 */
export function setBlockSelection(view: EditorView, selection: BlockSelection): void {
  const tr = view.state.tr.setMeta(blockSelectionKey, { type: 'set', selection } satisfies BlockSelectionMeta);
  if (!view.state.selection.empty) {
    tr.setSelection(TextSelection.near(tr.doc.resolve(view.state.selection.from)));
  }
  view.dispatch(tr);
}

/** Make `tr` keep `selection` across its own document change, which would otherwise end it. */
export function keepBlockSelection(tr: Transaction, selection: BlockSelection): Transaction {
  return tr.setMeta(blockSelectionKey, { type: 'set', selection } satisfies BlockSelectionMeta);
}

/** Drop the whole selection. */
export function clearBlockSelection(view: EditorView): void {
  if (getBlockSelection(view.state).selected.size === 0) return;
  view.dispatch(view.state.tr.setMeta(blockSelectionKey, { type: 'clear' } satisfies BlockSelectionMeta));
}

/**
 * A sid -> {pos, size} map for one document, cached by document identity.
 *
 * A ProseMirror document is immutable, so the map is valid for the life of that
 * document object and is thrown away with it (a WeakMap holds no document alive).
 * The first decoration build on a document pays the O(document) walk; every set
 * after it on the same document reuses the map.
 */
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
    // A sid that is no longer in the document (deleted by some other path) is
    // simply not drawn; the set is reconciled to what survives on the next set.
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

/**
 * The end of the last selected block's own line, where Enter leaves the caret.
 *
 * Read from the back so a set ending in a divider or a picture still answers:
 * those draw no caret, and the block the user means is the last one that does.
 * Null when the set holds no such block at all.
 */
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
        // An edit or a deliberate caret/text-selection change ends the block
        // selection. A view-only transaction that does neither (a find highlight,
        // for instance) leaves it, and its decorations are still valid because
        // the document did not move.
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
            // Nothing in the set can be removed, which a selection reaching
            // across a table produces: a lone covered cell is a shape only the
            // table's own commands change. Handing the key on would delete a
            // character at whatever caret the selection left behind, out of
            // sight under a highlight pointing somewhere else, so the press
            // ends the selection instead, exactly as Escape does.
            clearBlockSelection(view);
            return true;
          }
          if (event.key === 'Enter') {
            // Enter on marked blocks goes back to editing them rather than
            // replacing them: the caret lands at the end of the last one and
            // the highlight goes. Nothing is split and nothing is deleted, so
            // the press that follows a mis-aimed Ctrl+A costs nothing. The
            // modifiers are not consulted, because the soft break the chords
            // below would otherwise reach writes a newline into whichever
            // block the collapsed caret happens to be sitting in.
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
            // The editor already holds focus (this handler only runs for its own
            // keydown), so the following Delete or Escape reaches this plugin.
            setBlockSelection(view, selectAll(order));
            return true;
          }
        }

        return false;
      },
      handleTextInput(view, _from, _to, text) {
        const selection = getBlockSelection(view.state);
        if (selection.selected.size === 0) return false;
        // Typing over marked blocks replaces them, the way it replaces a text
        // range and the way a paste already replaces them. Without this the
        // character lands at the collapsed caret the selection left behind and
        // the highlight simply disappears, so the blocks the user was about to
        // overwrite are still there with a stray character among them.
        const tr = buildDeleteSelected(view.state, registry, selection.selected);
        if (!tr) {
          // Nothing in the set can be removed, the lone covered table cell the
          // delete keys meet as well. The selection ends there too, so the
          // character is typed at the caret with no highlight left pointing
          // somewhere else.
          clearBlockSelection(view);
          return false;
        }
        // The delete leaves the caret where the first removed block was, which
        // is a line that draws no caret when a divider or a picture follows.
        // Text written there is invisible and is dropped on the next load, so
        // the press keeps the delete and gives up the character instead.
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
