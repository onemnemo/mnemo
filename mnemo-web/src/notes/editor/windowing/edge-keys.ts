import { keymap } from 'prosemirror-keymap';
import { Selection, TextSelection, type Command, type Plugin } from 'prosemirror-state';
import { isMac } from '@/keybinds/chord';
import { scrollParentOf } from './scroll-parent';

// Native motion to the start or end stops at the last live block. These commands therefore jump by selection. The
// page then scrolls to the edge as with the native key.
function toEdge(edge: 'start' | 'end', extend: boolean): Command {
  return (state, dispatch, view) => {
    const target = edge === 'start' ? Selection.atStart(state.doc) : Selection.atEnd(state.doc);
    if (dispatch) {
      const selection =
        extend && target instanceof TextSelection ? TextSelection.between(state.selection.$anchor, target.$head) : target;
      dispatch(state.tr.setSelection(selection).scrollIntoView());
      const scroller = view ? scrollParentOf(view.dom) : null;
      if (scroller) scroller.scrollTop = edge === 'start' ? 0 : scroller.scrollHeight;
    }
    return true;
  };
}

export function documentEdgeKeymap(): Plugin {
  const bindings: Record<string, Command> = {
    'Mod-Home': toEdge('start', false),
    'Mod-End': toEdge('end', false),
    'Mod-Shift-Home': toEdge('start', true),
    'Mod-Shift-End': toEdge('end', true),
  };
  if (isMac) {
    bindings['Mod-ArrowUp'] = toEdge('start', false);
    bindings['Mod-ArrowDown'] = toEdge('end', false);
    bindings['Mod-Shift-ArrowUp'] = toEdge('start', true);
    bindings['Mod-Shift-ArrowDown'] = toEdge('end', true);
  }
  return keymap(bindings);
}
