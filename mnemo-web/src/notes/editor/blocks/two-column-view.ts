// Owns its element so drag preview writes to --notes-split are not treated as edits.
// The ratio changes in place so a commit does not rebuild both cells.

import type { RealizedBlockView, RealizedBlockViewArgs } from '../registry/types';
import type { Node as PMNode } from 'prosemirror-model';
import { displaySplitRatio } from './columns';

export function twoColumnView(
  args: RealizedBlockViewArgs<Record<string, unknown>>,
): RealizedBlockView {
  const dom = document.createElement('div');
  dom.setAttribute('data-two-column', '');

  const sync = (node: PMNode): void => {
    const raw = Number(node.attrs.splitRatio);
    // data-split keeps the raw value the parser reads so the CSS variable is normalized.
    dom.setAttribute('data-split', String(node.attrs.splitRatio));
    dom.style.setProperty('--notes-split', String(displaySplitRatio(raw)));
  };
  sync(args.node);

  return {
    dom,
    contentDOM: dom,
    update(node: PMNode): boolean {
      if (node.type !== args.node.type) return false;
      sync(node);
      return true;
    },
    ignoreMutation(mutation) {
      return mutation.type === 'attributes' && mutation.target === dom;
    },
  };
}
