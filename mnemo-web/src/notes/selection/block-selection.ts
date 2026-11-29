import type { Node as PMNode } from 'prosemirror-model';

import type { BlockRegistry } from '../editor/registry/build';
import { walkBlocks, type BlockEntry } from '../editor/projection/document';
import { containerBlockNames } from '../editor/blocks/shared';

export interface BlockSelection {
  readonly selected: ReadonlySet<string>;
  readonly anchorSid: string | null;
}

export const EMPTY_SELECTION: BlockSelection = { selected: new Set<string>(), anchorSid: null };

export function sameBlockSelection(a: BlockSelection, b: BlockSelection): boolean {
  if (a.anchorSid !== b.anchorSid || a.selected.size !== b.selected.size) return false;
  for (const sid of a.selected) if (!b.selected.has(sid)) return false;
  return true;
}

export function isEmptySelection(selection: BlockSelection): boolean {
  return selection.selected.size === 0;
}

/** Containers are left out because a two-column row is represented by its leaves. */
export function selectableEntries(doc: PMNode, registry: BlockRegistry): BlockEntry[] {
  return walkBlocks(doc, registry).filter(
    (entry) => entry.sid !== '' && !containerBlockNames.has(entry.node.type.name),
  );
}

export function orderedSids(doc: PMNode, registry: BlockRegistry): string[] {
  return selectableEntries(doc, registry).map((entry) => entry.sid);
}

export function selectSingle(sid: string): BlockSelection {
  return { selected: new Set([sid]), anchorSid: sid };
}

export function toggleSid(current: BlockSelection, sid: string): BlockSelection {
  const next = new Set(current.selected);
  if (next.has(sid)) next.delete(sid);
  else next.add(sid);
  return { selected: next, anchorSid: sid };
}

export function selectRange(
  order: readonly string[],
  current: BlockSelection,
  targetSid: string,
  additive: boolean,
): BlockSelection {
  const anchorSid = current.anchorSid;
  const anchorIndex = anchorSid === null ? -1 : order.indexOf(anchorSid);
  const targetIndex = order.indexOf(targetSid);
  if (anchorIndex < 0 || targetIndex < 0) return selectSingle(targetSid);

  const lo = Math.min(anchorIndex, targetIndex);
  const hi = Math.max(anchorIndex, targetIndex);
  const run = order.slice(lo, hi + 1);
  const next = additive ? new Set([...current.selected, ...run]) : new Set(run);
  return { selected: next, anchorSid };
}

export function selectAll(order: readonly string[]): BlockSelection {
  return { selected: new Set(order), anchorSid: order[0] ?? null };
}

export function sidsWithin(doc: PMNode, registry: BlockRegistry, blockPos: number, blockNode: PMNode): string[] {
  const from = blockPos;
  const to = blockPos + blockNode.nodeSize;
  return selectableEntries(doc, registry)
    .filter((entry) => entry.pos >= from && entry.pos < to)
    .map((entry) => entry.sid);
}
