// The mark follows the atom through later mappings until that view consumes it.

import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';

const openKey = new PluginKey<number | null>('mnemo-equation-open-on-insert');

const CONSUMED = 'consumed';

export function openEditorOnInsert(tr: Transaction, pos: number): Transaction {
  return tr.setMeta(openKey, pos);
}

export function consumeOpenOnInsert(tr: Transaction): Transaction {
  return tr.setMeta(openKey, CONSUMED);
}

export function opensEditorAt(state: EditorState, pos: number): boolean {
  return openKey.getState(state) === pos;
}

export function equationOpenOnInsert(): Plugin<number | null> {
  return new Plugin<number | null>({
    key: openKey,
    state: {
      init: () => null,
      apply: (tr, previous) => {
        const meta: unknown = tr.getMeta(openKey);
        if (meta === CONSUMED) return null;
        if (typeof meta === 'number') return meta;
        if (previous === null) return null;
        const mapped = tr.mapping.map(previous, -1);
        return tr.doc.nodeAt(mapped)?.type.name === 'equationSpan' ? mapped : null;
      },
    },
  });
}
