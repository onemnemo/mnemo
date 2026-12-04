// Only the first item stores the start and only when it is not 1.
// Older imports wrote per-item numbers under other keys and those are never read.

export const LIST_START_KEY = 'listStart';

const LARGEST_START = 999_999_999;

export function storedListStart(meta: unknown): number | null {
  if (meta === null || typeof meta !== 'object') return null;
  const value = (meta as Record<string, unknown>)[LIST_START_KEY];
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= LARGEST_START ? value : null;
}

/** A 0 counts only at a decimal depth since letter and roman labels have no zero. */
export function listStartOf(meta: unknown, depth: number): number {
  const stored = storedListStart(meta);
  if (stored === null) return 1;
  return stored === 0 && depth % 3 !== 0 ? 1 : stored;
}

/** A new object since every write to meta has to be. */
export function withListStart(meta: unknown, start: number | null): Record<string, unknown> {
  const next: Record<string, unknown> = { ...((meta as Record<string, unknown> | null) ?? {}) };
  if (start === null || start === 1) delete next[LIST_START_KEY];
  else next[LIST_START_KEY] = start;
  return next;
}

/** The class the label sheet styles. */
export function listItemClass(sid: string): string {
  return `nl-${sid}`;
}
