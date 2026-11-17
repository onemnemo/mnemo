// Alt+Enter with the caret in a marked word opens the editor's right-click menu.

import type { EditorView } from 'prosemirror-view';
import { issueAtSelection } from './proofing-actions';

function isOpenChord(event: KeyboardEvent): boolean {
  return event.key === 'Enter' && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
}

function composing(view: EditorView, event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229 || view.composing;
}

/** Wires the chord to a view and hands back the way to unwire it. */
export function installMenuTrigger(view: EditorView): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !isOpenChord(event) || composing(view, event)) return;
    if (!view.state.selection.empty) return;
    const located = issueAtSelection(view);
    if (!located) return;

    const at = view.domAtPos(located.from + 1);
    const element = at.node instanceof HTMLElement ? at.node : at.node.parentElement;
    const mark = element?.closest('.proof-mark');
    const rect = mark instanceof HTMLElement ? mark.getBoundingClientRect() : view.coordsAtPos(located.from);

    event.preventDefault();
    // The same event Shift+F10 raises, so the menu opens through its one path.
    view.dom.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left, clientY: rect.bottom }),
    );
  };

  view.dom.addEventListener('keydown', onKeyDown);
  return () => view.dom.removeEventListener('keydown', onKeyDown);
}
