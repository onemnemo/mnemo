import type { Node as PMNode } from 'prosemirror-model';
import { changedChildren, childrenOf } from '../editor/pipeline/changed-children';

/** A shorter note is cheap to send whole. */
export const MIN_BLOCKS = 500;

export interface DocChange {
  readonly from: number;
  /** The end of the new blocks in the changed document. */
  readonly to: number;
  readonly removed: number;
  readonly count: number;
  readonly sidHash: number;
}

/** The one stretch of top-level blocks that differs, or null when sending the whole note is no worse. */
export function changeBetween(before: PMNode, after: PMNode): DocChange | null {
  if (after.childCount < MIN_BLOCKS) return null;
  const { from, beforeEnd, afterEnd } = changedChildren(before, after);
  if (afterEnd - from > after.childCount / 2) return null;
  return { from, to: afterEnd, removed: beforeEnd - from, count: after.childCount, sidHash: sidHash(after) };
}

/** FNV-1a over the top-level sids in order, as the host computes it in BlockSids.HashOf. */
export function sidHash(doc: PMNode): number {
  let hash = 2166136261;
  for (const block of childrenOf(doc)) {
    const sid = String(block.attrs.sid ?? '');
    for (let i = 0; i < sid.length; i++) hash = Math.imul(hash ^ sid.charCodeAt(i), 16777619);
    hash = Math.imul(hash ^ 47, 16777619);
  }
  return hash >>> 0;
}
