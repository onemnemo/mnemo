import { Plugin, TextSelection, type Selection } from 'prosemirror-state';

export function blocksNativeTextDrag(selection: Selection): boolean {
  return selection instanceof TextSelection && !selection.empty;
}

export function selectionDragPlugin(): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        dragstart(view, event) {
          if (!blocksNativeTextDrag(view.state.selection)) return false;
          event.preventDefault();
          return true;
        },
      },
    },
  });
}
