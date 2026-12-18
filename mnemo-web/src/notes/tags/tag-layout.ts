const GAP = 4;
const PLUS_WIDTH = 20;

/** How many tags fit on one row next to the + button. The +N chip also takes room when some are left over. */
export function fitTags(widths: readonly number[], room: number, moreWidth: number): number {
  const total = widths.reduce((sum, width) => sum + width + GAP, 0);
  if (total + PLUS_WIDTH <= room) return widths.length;
  let used = PLUS_WIDTH + moreWidth + GAP;
  let count = 0;
  for (const width of widths) {
    if (used + width + GAP > room) break;
    used += width + GAP;
    count += 1;
  }
  return Math.max(1, count);
}
