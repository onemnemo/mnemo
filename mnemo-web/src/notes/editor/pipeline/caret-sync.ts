import { Plugin } from 'prosemirror-state';

import { flushDomObserver } from '../windowing/dom-observer';

// The browser reports a moved caret after a short delay. A quick Backspace after Home would miss the start of a table cell and the browser would merge the cell into the one before it.
export function caretSyncPlugin(): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        keydown(view, event) {
          if (!view.composing && !event.isComposing) flushDomObserver(view);
          return false;
        },
      },
    },
  });
}
