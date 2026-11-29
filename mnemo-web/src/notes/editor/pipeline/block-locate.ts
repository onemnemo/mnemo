import type { Node as PMNode } from 'prosemirror-model';

import type { BlockRegistry } from '../registry/build';
import { containerBlockNames, opaqueBlockNames } from '../blocks/shared';

export interface LocatedDeepBlock {
  readonly pos: number;
  readonly node: PMNode;
  readonly depth: number;
  readonly topPos: number;
  readonly topIndex: number;
  readonly topNode: PMNode;
}

// A position that sits only in containers falls back to the top-level block.
export function deepestBlockAt(doc: PMNode, registry: BlockRegistry, pos: number): LocatedDeepBlock | null {
  if (doc.childCount === 0) return null;

  const clamped = Math.max(0, Math.min(pos, doc.content.size));
  const $pos = doc.resolve(clamped);

  // A position between blocks belongs to the child after it. The tail maps to the last block.
  const topChildIndex = $pos.index(0);
  const topIndex = Math.min(topChildIndex, doc.childCount - 1);
  // Past the last child the walk is kept since there is nothing to name.
  let topPos: number;
  if (topChildIndex >= doc.childCount) {
    topPos = 0;
    for (let i = 0; i < topIndex; i++) topPos += doc.child(i).nodeSize;
  } else {
    topPos = $pos.before(1);
  }
  const topNode = doc.child(topIndex);

  let found: { pos: number; node: PMNode; depth: number } | null = null;
  for (let depth = 1; depth <= $pos.depth; depth++) {
    const node = $pos.node(depth);
    if (!registry.byNodeName.has(node.type.name)) continue;
    // An opaque block ends the walk so the chrome never points at a row or cell inside.
    if (opaqueBlockNames.has(node.type.name)) {
      found = { pos: $pos.before(depth), node, depth };
      break;
    }
    if (containerBlockNames.has(node.type.name)) continue;
    found = { pos: $pos.before(depth), node, depth };
  }

  // A container path means the position sits between a container's children. posAtDOM reports this for a NodeView's non-editable face.
  if (!found && $pos.depth > 0) {
    const parent = $pos.node($pos.depth);
    if (parent.childCount > 0) {
      const index = Math.min($pos.index($pos.depth), parent.childCount - 1);
      const child = parent.child(index);
      if (registry.byNodeName.has(child.type.name) && !containerBlockNames.has(child.type.name)) {
        found = { pos: $pos.posAtIndex(index, $pos.depth), node: child, depth: $pos.depth + 1 };
      }
    }
  }

  if (!found) return { pos: topPos, node: topNode, depth: 1, topPos, topIndex, topNode };
  return { ...found, topPos, topIndex, topNode };
}
