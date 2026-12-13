import type { HeadingEntry } from '../editor/projection/headings';

/** Each heading's depth among the levels the note uses. A note with H2 and H3 draws like one with H1 and H2. */
export function relativeDepths(list: readonly HeadingEntry[]): number[] {
  const levels = [...new Set(list.map((heading) => heading.level))].sort((a, b) => a - b);
  return list.map((heading) => levels.indexOf(heading.level));
}

/** The rail drops the smallest headings until one line each fits and then thins the rest evenly. */
export function railLines(list: readonly HeadingEntry[], depths: readonly number[], room: number): number[] {
  let indexes = list.map((_, i) => i);
  for (let deepest = Math.max(0, ...depths); indexes.length > room && deepest > 0; deepest--) {
    indexes = indexes.filter((i) => depths[i] < deepest);
  }
  if (indexes.length <= room) return indexes;
  const step = indexes.length / Math.max(1, room);
  return Array.from({ length: Math.max(1, room) }, (_, k) => indexes[Math.floor(k * step)]);
}
