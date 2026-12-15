// A block with meta.syncConflict is a second copy that sync kept because two devices changed the same words. A bar
// above it offers to keep both or remove the copy. The bar and the tint are decorations and are not saved.

import type { Node as PMNode, Slice } from 'prosemirror-model';
import { Plugin, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';

import { useI18nStore } from '@/i18n/store';
import { createTranslate } from '@/i18n/translate';

/** The block meta key the sync engine sets on a kept copy. Matches `NoteSyncAdapter.ConflictMetaKey`. */
export const SYNC_CONFLICT_META_KEY = 'syncConflict';

export function isSyncConflict(node: PMNode): boolean {
  const meta = node.attrs.meta as Record<string, unknown> | null | undefined;
  return meta?.[SYNC_CONFLICT_META_KEY] === true;
}

function text(key: string): string {
  return createTranslate(useI18nStore.getState().bundle)('Notes', key);
}

function findBlock(doc: PMNode, id: string): { node: PMNode; pos: number } | null {
  let found: { node: PMNode; pos: number } | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.attrs.id === id && isSyncConflict(node)) {
      found = { node, pos };
      return false;
    }
    return true;
  });
  return found;
}

/** Drops the mark. The copy stays as an ordinary block. */
export function keepSyncConflict(view: EditorView, id: string): boolean {
  const target = findBlock(view.state.doc, id);
  if (!target) return false;
  const meta = { ...(target.node.attrs.meta as Record<string, unknown>) };
  delete meta[SYNC_CONFLICT_META_KEY];
  view.dispatch(view.state.tr.setNodeAttribute(target.pos, 'meta', meta));
  return true;
}

/** Removes the copy. The version that kept the original id stays. */
export function removeSyncConflict(view: EditorView, id: string): boolean {
  const target = findBlock(view.state.doc, id);
  if (!target) return false;
  view.dispatch(view.state.tr.delete(target.pos, target.pos + target.node.nodeSize));
  return true;
}

function bar(view: EditorView, id: string): HTMLElement {
  const root = document.createElement('div');
  root.className = 'notes-sync-conflict-bar';
  root.contentEditable = 'false';

  const label = document.createElement('span');
  label.className = 'notes-sync-conflict-label';
  label.textContent = text('editor.syncConflictLabel');
  root.append(label);

  const button = (key: string, run: (view: EditorView, id: string) => boolean): HTMLButtonElement => {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = text(key);
    // The caret stays where it was. A click that took focus would move the selection first.
    el.addEventListener('mousedown', (event) => event.preventDefault());
    el.addEventListener('click', () => {
      run(view, id);
      view.focus();
    });
    return el;
  };
  root.append(button('editor.syncConflictKeep', keepSyncConflict), button('editor.syncConflictRemove', removeSyncConflict));
  return root;
}

function decorations(doc: PMNode): DecorationSet {
  const found: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!isSyncConflict(node)) return true;
    const id = String(node.attrs.id ?? '');
    found.push(
      Decoration.widget(pos, (view) => bar(view, id), {
        side: -1,
        key: `sync-conflict-${id}`,
        ignoreSelection: true,
        stopEvent: () => true,
      }),
      Decoration.node(pos, pos + node.nodeSize, { class: 'notes-sync-conflict' }),
    );
    return true;
  });
  return found.length > 0 ? DecorationSet.create(doc, found) : DecorationSet.empty;
}

function bringsConflict(tr: Transaction): boolean {
  return tr.steps.some((step) => {
    const slice = (step as { slice?: Slice }).slice;
    if (!slice) return true;
    let marked = false;
    slice.content.descendants((node) => {
      if (marked) return false;
      marked = isSyncConflict(node);
      return !marked;
    });
    return marked;
  });
}

export function syncConflictPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    state: {
      init: (_, state) => decorations(state.doc),
      // In a note without a marked copy only the content the step inserted is checked. Typing does not scan the
      // whole note.
      apply: (tr, set) => {
        if (!tr.docChanged) return set;
        if (set === DecorationSet.empty && !bringsConflict(tr)) return set;
        return decorations(tr.doc);
      },
    },
    props: {
      decorations(state) {
        return this.getState(state);
      },
    },
  });
}
