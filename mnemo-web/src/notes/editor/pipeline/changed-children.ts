import type { Node as PMNode } from 'prosemirror-model';

export interface ChangedChildren {
  /** The first child that differs. The children before it are the same nodes. */
  readonly from: number;
  /** The ends of the changed stretch. The children after them are the same nodes. */
  readonly beforeEnd: number;
  readonly afterEnd: number;
}

export function childrenOf(node: PMNode): readonly PMNode[] {
  return (node.content as unknown as { content: readonly PMNode[] }).content;
}

export function changedChildren(before: PMNode, after: PMNode): ChangedChildren {
  const prev = childrenOf(before);
  const next = childrenOf(after);
  const shared = Math.min(prev.length, next.length);
  let head = 0;
  while (head < shared && prev[head] === next[head]) head++;
  let tail = 0;
  while (tail < shared - head && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  return { from: head, beforeEnd: prev.length - tail, afterEnd: next.length - tail };
}
