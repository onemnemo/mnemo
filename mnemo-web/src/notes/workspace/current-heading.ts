/** Block tops grow in document order so a binary search finds the index. */
export function currentHeadingIndex(
  count: number,
  topOf: (index: number) => number,
  threshold: number,
): number {
  let low = 0;
  let high = count - 1;
  let found = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    let above: boolean;
    try {
      above = topOf(mid) <= threshold;
    } catch {
      above = false;
    }
    if (above) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found;
}
