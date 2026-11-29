import { SYMBOL_CATALOG, type SymbolEntry, type SymbolGroup } from './catalog';
import { parseFraction, renderFraction } from './fractions';

const SCORE = {
  nameExact: 100,
  nameExactFolded: 90,
  aliasExact: 80,
  namePrefix: 60,
  aliasPrefix: 40,
  substring: 10,
} as const;

export interface SymbolHit {
  readonly entry: SymbolEntry;
  readonly group: SymbolGroup | 'recent';
}

export interface SymbolSearchOptions {
  readonly catalog?: readonly SymbolEntry[];
  readonly recents?: readonly string[];
}

function startsWithWord(haystack: string, needle: string): boolean {
  if (haystack.startsWith(needle)) return true;
  let from = haystack.indexOf(' ');
  while (from !== -1) {
    if (haystack.startsWith(needle, from + 1)) return true;
    from = haystack.indexOf(' ', from + 1);
  }
  return false;
}

function score(entry: SymbolEntry, query: string, needle: string): number {
  if (entry.name === query) return SCORE.nameExact;
  const name = entry.name.toLowerCase();
  if (name === needle) return SCORE.nameExactFolded;

  let best = name.startsWith(needle) ? SCORE.namePrefix : name.includes(needle) ? SCORE.substring : 0;
  for (const alias of entry.aliases) {
    const folded = alias.toLowerCase();
    if (folded === needle) return SCORE.aliasExact;
    if (startsWithWord(folded, needle)) best = Math.max(best, SCORE.aliasPrefix);
    else if (folded.includes(needle)) best = Math.max(best, SCORE.substring);
  }
  return best;
}

function fractionEntry(query: string, catalog: readonly SymbolEntry[]): SymbolEntry | null {
  const fraction = parseFraction(query);
  if (!fraction) return null;
  if (catalog.some((entry) => entry.name === query)) return null;
  return { name: query, char: renderFraction(fraction), group: 'fractions', aliases: [] };
}

export function symbolByName(name: string, catalog: readonly SymbolEntry[] = SYMBOL_CATALOG): SymbolEntry | null {
  return catalog.find((entry) => entry.name === name) ?? fractionEntry(name, catalog);
}

export function searchSymbols(query: string, options: SymbolSearchOptions = {}): readonly SymbolHit[] {
  const catalog = options.catalog ?? SYMBOL_CATALOG;
  const trimmed = query.trim();
  const needle = trimmed.toLowerCase();

  if (needle.length === 0) {
    const recent: SymbolHit[] = [];
    for (const name of options.recents ?? []) {
      const entry = symbolByName(name, catalog);
      if (entry) recent.push({ entry, group: 'recent' });
    }
    return [...recent, ...catalog.map((entry) => ({ entry, group: entry.group }))];
  }

  const scored: { readonly hit: SymbolHit; readonly score: number; readonly order: number }[] = [];
  catalog.forEach((entry, order) => {
    const value = score(entry, trimmed, needle);
    if (value > 0) scored.push({ hit: { entry, group: entry.group }, score: value, order });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);

  const hits = scored.map((item) => item.hit);
  const fraction = fractionEntry(trimmed, catalog);
  return fraction ? [{ entry: fraction, group: 'fractions' }, ...hits] : hits;
}
