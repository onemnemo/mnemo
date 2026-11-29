// ignoreMutation owns every mutation inside the box so the attribute sync does not redraw it.

import type { Node as PMNode } from 'prosemirror-model';
import type { RealizedBlockView, RealizedBlockViewArgs } from '../registry/types';
import { asOwnUndoStep } from '../history';

const CHECK_PATH = 'M2 5.2 4.2 7.4 8 2.8';

export function checklistView(
  args: RealizedBlockViewArgs<Record<string, unknown>>,
): RealizedBlockView {
  const { view } = args;

  const dom = document.createElement('li');
  dom.setAttribute('data-checklist', '');

  const box = document.createElement('button');
  box.type = 'button';
  box.className = 'notes-checkbox';
  box.setAttribute('contenteditable', 'false');
  box.setAttribute('role', 'checkbox');
  // Keyboard users toggle with Ctrl/Cmd+Enter instead since a tab stop here would strand the caret.
  box.tabIndex = -1;
  box.innerHTML =
    `<svg viewBox="0 0 10 10" fill="none" aria-hidden="true">` +
    `<path d="${CHECK_PATH}" pathLength="1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  const body = document.createElement('div');
  body.className = 'notes-checklist-body';
  dom.append(box, body);

  const sync = (node: PMNode): void => {
    const checked = node.attrs.checked === true;
    dom.setAttribute('data-checked', String(checked));
    box.setAttribute('aria-checked', String(checked));
  };
  sync(args.node);

  const onClick = (event: MouseEvent): void => {
    event.preventDefault();
    // Read-only mounts must not offer an edit the autosave cannot persist.
    if (!view.editable) return;
    const pos = args.getPos();
    if (pos === undefined) return;
    const node = view.state.doc.nodeAt(pos);
    if (!node || node.type !== args.node.type) return;
    const tr = view.state.tr.setNodeMarkup(pos, undefined, {
      ...node.attrs,
      checked: node.attrs.checked !== true,
    });
    view.dispatch(asOwnUndoStep(tr));
  };
  // Keeps the caret from jumping into the item. Read-only notes skip it so a press can start a text selection.
  const onMouseDown = (event: MouseEvent): void => {
    event.preventDefault();
  };
  if (view.editable) box.addEventListener('mousedown', onMouseDown);
  box.addEventListener('click', onClick);

  return {
    dom,
    contentDOM: body,
    update(node: PMNode): boolean {
      if (node.type !== args.node.type) return false;
      sync(node);
      return true;
    },
    ignoreMutation(mutation) {
      if (mutation.type === 'selection') return false;
      return (mutation.type === 'attributes' && mutation.target === dom) || box.contains(mutation.target);
    },
    destroy() {
      box.removeEventListener('mousedown', onMouseDown);
      box.removeEventListener('click', onClick);
    },
  };
}
