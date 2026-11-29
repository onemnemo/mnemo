import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import { asOwnUndoStep } from '../history';
import type { BlockRegistry } from '../registry/build';
import { locateBlock } from './block-commands';

export function isCalloutNode(node: PMNode): boolean {
  return node.type.name === 'callout';
}

/** The block is re-located first since a stale position could rewrite another block. */
export function setCalloutEmoji(
  view: EditorView,
  registry: BlockRegistry,
  target: { pos: number; sid: string },
  emoji: string,
): boolean {
  const loc = locateBlock(view.state, registry, target.pos, target.sid);
  if (!loc || !isCalloutNode(loc.node)) return false;
  if (String(loc.node.attrs.emoji ?? '') === emoji) return false;
  view.dispatch(
    asOwnUndoStep(view.state.tr.setNodeMarkup(loc.pos, undefined, { ...loc.node.attrs, emoji })),
  );
  return true;
}
