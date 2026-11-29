/**
 * Compares spellings of one word. The host folds a word to composed form so this side folds the same way.
 */

export function foldWord(word: string): string {
  return word.trim().normalize('NFC').toLowerCase();
}

export function changedWords(before: readonly string[], after: readonly string[]): string[] {
  const first = new Set(before.map(foldWord));
  const second = new Set(after.map(foldWord));
  const changed: string[] = [];

  for (const word of first) if (!second.has(word)) changed.push(word);
  for (const word of second) if (!first.has(word)) changed.push(word);

  return changed;
}
