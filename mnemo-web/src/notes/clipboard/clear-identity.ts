// The identity plugin mints new ids wherever it finds an empty id.

import { Fragment, Slice, type Node as PMNode } from 'prosemirror-model';

import type { BlockRegistry } from '../editor/registry/build';

export function withFreshIdentity(slice: Slice, registry: BlockRegistry): Slice {
  return new Slice(clearFragment(slice.content, registry), slice.openStart, slice.openEnd);
}

function clearFragment(fragment: Fragment, registry: BlockRegistry): Fragment {
  const cleared: PMNode[] = [];
  fragment.forEach((child) => cleared.push(clearNode(child, registry)));
  return Fragment.fromArray(cleared);
}

function clearNode(node: PMNode, registry: BlockRegistry): PMNode {
  if (node.isText) return node;

  const content = clearFragment(node.content, registry);
  const attrs = registry.byNodeName.has(node.type.name)
    ? { ...node.attrs, id: '', sid: '' }
    : node.attrs;
  return node.type.create(attrs, content, node.marks);
}
