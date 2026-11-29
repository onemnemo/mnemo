// The glyph sits outside contentDOM and ignoreMutation owns its mutations. toDOM and parseDOM stay unchanged so copy and paste keep the older shape.

import type { Node as PMNode } from 'prosemirror-model';
import type { RealizedBlockView, RealizedBlockViewArgs } from '../registry/types';
import {
  calloutIconRequest,
  closeCalloutIcon,
  openCalloutIcon,
  type CalloutIconRequest,
} from '../chrome/callout-icon-request';
import { editorText } from '../editor-text';

const defaultTone = 'note';

export function calloutView(
  args: RealizedBlockViewArgs<Record<string, unknown>>,
): RealizedBlockView {
  const { view } = args;

  const dom = document.createElement('aside');
  dom.setAttribute('data-callout', '');

  const glyph = document.createElement('button');
  glyph.type = 'button';
  glyph.className = 'notes-callout-glyph';
  glyph.setAttribute('contenteditable', 'false');
  glyph.setAttribute('aria-label', editorText('CalloutIcon'));
  // The editable body is the tab stop.
  glyph.tabIndex = -1;

  const body = document.createElement('div');
  body.className = 'notes-callout-body';
  dom.append(glyph, body);

  const sync = (node: PMNode): void => {
    const emoji = String(node.attrs.emoji ?? '');
    dom.setAttribute('data-callout-tone', String(node.attrs.tone ?? defaultTone) || defaultTone);
    dom.setAttribute('data-callout-emoji', emoji);
    glyph.textContent = emoji;
    glyph.hidden = emoji.length === 0;
  };
  sync(args.node);

  const target = (): { pos: number; sid: string } | null => {
    const pos = args.getPos();
    if (pos === undefined) return null;
    const node = view.state.doc.nodeAt(pos);
    if (!node || node.type !== args.node.type) return null;
    return { pos, sid: String(node.attrs.sid ?? '') };
  };

  // Read before the picker's document listener closes it in the same gesture or the click would reopen it.
  let openAtPress: CalloutIconRequest | null = null;
  const onPointerDown = (): void => {
    openAtPress = calloutIconRequest();
  };
  // Keeps the caret from moving before the click fires. Read-only notes skip it so a press can start a text selection.
  const onMouseDown = (event: MouseEvent): void => {
    event.preventDefault();
  };
  const onClick = (event: MouseEvent): void => {
    event.preventDefault();
    // Read-only mounts must not offer an edit the autosave cannot persist.
    if (!view.editable) return;
    const at = target();
    if (!at) return;
    if (openAtPress?.sid === at.sid) {
      closeCalloutIcon();
      return;
    }
    openCalloutIcon(at);
  };
  glyph.addEventListener('pointerdown', onPointerDown);
  if (view.editable) glyph.addEventListener('mousedown', onMouseDown);
  glyph.addEventListener('click', onClick);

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
      return (
        (mutation.type === 'attributes' && mutation.target === dom) ||
        glyph.contains(mutation.target)
      );
    },
    destroy() {
      glyph.removeEventListener('pointerdown', onPointerDown);
      glyph.removeEventListener('mousedown', onMouseDown);
      glyph.removeEventListener('click', onClick);
    },
  };
}
