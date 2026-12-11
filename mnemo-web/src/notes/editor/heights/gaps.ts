// The margins that can reach the edge of a block, including those of descendants that collapse through it.
export interface Margins {
  readonly topPositive: number;
  readonly topNegative: number;
  readonly bottomPositive: number;
  readonly bottomNegative: number;
}

// The default rule for a block with no sample yet.
export const DEFAULT_MARGINS: Margins = { topPositive: 0, topNegative: 0, bottomPositive: 8, bottomNegative: 0 };

// All adjoining margins collapse into the largest positive one plus the most negative one.
export function gapBetween(above: Margins, below: Margins): number {
  return (
    Math.max(above.bottomPositive, below.topPositive, 0) + Math.min(above.bottomNegative, below.topNegative, 0)
  );
}
