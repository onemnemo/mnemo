import type { OptimizeWeightsDto } from "@/api/types"

// Applying a vector moves every due date. A smaller gain is search noise.
export const MIN_MEANINGFUL_GAIN = 0.001

export type OptimizerOutcome =
  | { kind: "not-enough-reviews"; scored: number; minimum: number }
  | { kind: "already-tuned" }
  | { kind: "improved"; gainPercent: number }

export function relativeGain(before: number | null, after: number | null): number {
  if (before === null || after === null) return 0
  if (!Number.isFinite(before) || !Number.isFinite(after) || before <= 0) return 0
  return (before - after) / before
}

// Lengths differ across FSRS revisions.
export function sameWeights(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

export function readOutcome(result: OptimizeWeightsDto): OptimizerOutcome {
  if (result.status !== "fitted") {
    return { kind: "not-enough-reviews", scored: result.reviewsScored, minimum: result.minimumReviews }
  }

  const gain = relativeGain(result.lossBefore, result.lossAfter)
  if (gain < MIN_MEANINGFUL_GAIN || sameWeights(result.currentWeights, result.weights)) {
    return { kind: "already-tuned" }
  }

  // One decimal. The second moves between runs as reviews arrive.
  return { kind: "improved", gainPercent: Math.round(gain * 1000) / 10 }
}
