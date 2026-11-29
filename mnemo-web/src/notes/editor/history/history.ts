import { history, redo as pmRedo, undo as pmUndo } from 'prosemirror-history';
import { Plugin, PluginKey, type Command, type Transaction } from 'prosemirror-state';

const restoreKey = new PluginKey<boolean>('mnemo-history-restore');

// Repair plugins read this so they do not undo a restore.
export function isHistoryRestore(tr: Transaction): boolean {
  return tr.getMeta(restoreKey) === true;
}

function markRestore(command: Command): Command {
  return (state, dispatch) =>
    command(state, dispatch && ((tr) => dispatch(tr.setMeta(restoreKey, true))));
}

export const undo: Command = markRestore(pmUndo);
export const redo: Command = markRestore(pmRedo);

export const TYPING_GROUP_DELAY_MS = 300;

// Read-only states get none since their undo stack would always be empty.
export function editorHistory(): Plugin {
  const plugin = history({ newGroupDelay: TYPING_GROUP_DELAY_MS });
  // beforeinput undo and redo use the tagged commands so restores are marked.
  return new Plugin({
    ...plugin.spec,
    props: {
      handleDOMEvents: {
        beforeinput(view, event) {
          const command = event.inputType === 'historyUndo' ? undo : event.inputType === 'historyRedo' ? redo : null;
          if (!command || !view.editable) return false;
          event.preventDefault();
          return command(view.state, view.dispatch);
        },
      },
    },
  });
}
