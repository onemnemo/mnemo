import type { Node as PMNode } from 'prosemirror-model';

import type { BlockRegistry } from '../editor/registry/build';
import { orderedSids, selectRange, sidsWithin, type BlockSelection } from './block-selection';

export type GripIntent = 'select' | 'toggle' | 'range' | 'range-add';

export function gripIntent(event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): GripIntent {
  const primary = event.ctrlKey || event.metaKey;
  if (primary && event.shiftKey) return 'range-add';
  if (event.shiftKey) return 'range';
  if (primary) return 'toggle';
  return 'select';
}

export function applyGrip(
  doc: PMNode,
  registry: BlockRegistry,
  current: BlockSelection,
  blockPos: number,
  blockNode: PMNode,
  intent: GripIntent,
): BlockSelection {
  const leaves = sidsWithin(doc, registry, blockPos, blockNode);
  if (leaves.length === 0) return current;

  if (intent === 'select') {
    if (leaves.every((sid) => current.selected.has(sid))) return current;
    return { selected: new Set(leaves), anchorSid: leaves[0] };
  }

  if (intent === 'toggle') {
    const allSelected = leaves.every((sid) => current.selected.has(sid));
    const next = new Set(current.selected);
    for (const sid of leaves) {
      if (allSelected) next.delete(sid);
      else next.add(sid);
    }
    return { selected: next, anchorSid: leaves[0] };
  }

  const order = orderedSids(doc, registry);
  const additive = intent === 'range-add';

  if (current.anchorSid === null || !order.includes(current.anchorSid)) {
    const base = additive ? current.selected : [];
    return { selected: new Set([...base, ...leaves]), anchorSid: leaves[0] };
  }

  // Extend to both ends of the block so a block above the anchor is taken whole.
  const toFirst = selectRange(order, current, leaves[0], additive);
  const toLast = selectRange(order, current, leaves[leaves.length - 1], additive);
  return {
    selected: new Set([...toFirst.selected, ...toLast.selected]),
    anchorSid: current.anchorSid,
  };
}
