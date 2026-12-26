import type { QueryClient } from '@tanstack/react-query';

import type { EditorServices } from '../editor/registry/types';
import { windowingActive } from '../editor/windowing/mode';
import type { NoteEditState } from './build-edit-state';

export const MAX_BUILT_NOTES = 4;
// Top-level blocks across all entries, so one very long note fits beside a few short ones.
export const MAX_BUILT_WEIGHT = 12000;

export interface BuiltNote {
  readonly ver: number;
  // The array the query held when the state was built. A hit needs this same reference.
  readonly blocks: readonly unknown[];
  readonly edit: Extract<NoteEditState, { ok: true }>;
  readonly services: Partial<EditorServices>;
  readonly weight: number;
}

// Insertion order is use order, oldest first.
const entries = new Map<string, BuiltNote>();

export function readBuilt(
  id: string,
  blocks: readonly unknown[] | null | undefined,
  ver: number,
): BuiltNote | undefined {
  const entry = entries.get(id);
  if (!entry || !blocks || entry.blocks !== blocks || entry.ver !== ver) return undefined;
  if (entry.edit.windowed !== windowingActive(entry.edit.state.doc.childCount)) return undefined;
  entries.delete(id);
  entries.set(id, entry);
  return entry;
}

export function writeBuilt(id: string, entry: BuiltNote): void {
  entries.delete(id);
  if (entry.weight > MAX_BUILT_WEIGHT) return;
  entries.set(id, entry);
  let weight = 0;
  entries.forEach((held) => (weight += held.weight));
  for (const [oldest, held] of entries) {
    if (entries.size <= MAX_BUILT_NOTES && weight <= MAX_BUILT_WEIGHT) break;
    entries.delete(oldest);
    weight -= held.weight;
  }
}

export function dropBuilt(id: string): void {
  entries.delete(id);
}

export function clearBuilt(): void {
  entries.clear();
}

/** Ends an entry's life with the read it was built from, so the cache never outlives the data. */
export function dropBuiltWhenReadIsRemoved(client: QueryClient): () => void {
  return client.getQueryCache().subscribe((event) => {
    if (event.type !== 'removed') return;
    const [scope, kind, id] = event.query.queryKey;
    if (scope === 'notes' && kind === 'note' && typeof id === 'string') dropBuilt(id);
  });
}
