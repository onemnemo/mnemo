import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

import { useI18nStore } from '@/i18n/store';
import { createTranslate } from '@/i18n/translate';

function hintText(): string {
  return createTranslate(useI18nStore.getState().bundle)('Notes', 'editor.slashHint');
}

/** Focus is not in the editor state so the focus handlers record it here. */
const focusKey = new PluginKey<boolean>('notes-slash-hint-focus');

export function slashHintPlugin(): Plugin {
  return new Plugin<boolean>({
    key: focusKey,
    state: {
      init: () => false,
      apply: (tr, focused) => (tr.getMeta(focusKey) as boolean | undefined) ?? focused,
    },
    props: {
      handleDOMEvents: {
        focus(view) {
          view.dispatch(view.state.tr.setMeta(focusKey, true));
          return false;
        },
        blur(view) {
          view.dispatch(view.state.tr.setMeta(focusKey, false));
          return false;
        },
      },
      decorations(state) {
        if (focusKey.getState(state) !== true) return null;
        const sel = state.selection;
        if (!sel.empty) return null;

        const $from = sel.$from;
        const line = $from.parent;
        if (line.type.name !== 'line' || line.content.size > 0) return null;

        const block = $from.node($from.depth - 1);
        if (!block || block.type.name !== 'paragraph') return null;

        const start = $from.before();
        return DecorationSet.create(state.doc, [
          Decoration.node(start, start + line.nodeSize, {
            class: 'notes-empty-hint',
            'data-placeholder': hintText(),
          }),
        ]);
      },
    },
  });
}
