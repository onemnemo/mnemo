const STORAGE_KEY = 'mnemo.symbols.recent';

/** Sized so the groups stay on the first screen. */
export const RECENT_SYMBOL_LIMIT = 8;

export function readRecentSymbols(): readonly string[] {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value): value is string => typeof value === 'string' && value.length > 0)
      .slice(0, RECENT_SYMBOL_LIMIT);
  } catch {
    return [];
  }
}

export function rememberSymbol(name: string): readonly string[] {
  const next = [name, ...readRecentSymbols().filter((value) => value !== name)].slice(
    0,
    RECENT_SYMBOL_LIMIT,
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // A full or blocked store only loses history.
  }
  return next;
}
