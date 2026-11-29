/** Deliberately unrelated to the FSRS review grades. */
export type TestGrade = "missed" | "close" | "gotIt"

export interface TestTally {
  gotIt: number
  close: number
  missed: number
}

export const EMPTY_TALLY: TestTally = { gotIt: 0, close: 0, missed: 0 }

export function tested(tally: TestTally): number {
  return tally.gotIt + tally.close + tally.missed
}

export function applyTally(tally: TestTally, grade: TestGrade, delta: number): TestTally {
  return { ...tally, [grade]: Math.max(0, tally[grade] + delta) }
}

/** A Close counts half. The server stores the same formula. */
export function scorePct(tally: TestTally): number {
  const total = tested(tally)
  if (total <= 0) return 0
  return ((tally.gotIt + tally.close * 0.5) / total) * 100
}

/** Rounds away from zero to match how the stored score is formatted. */
export function roundPercent(pct: number): number {
  return Math.sign(pct) * Math.round(Math.abs(pct))
}

/** The delta is rounded first so a change too small to show reads as the same. */
export function deltaMessage(delta: number | null): { key: string; amount: number } {
  if (delta === null) return { key: "TestDeltaFirst", amount: 0 }
  const rounded = roundPercent(delta)
  if (rounded > 0) return { key: "TestDeltaBetter", amount: rounded }
  if (rounded < 0) return { key: "TestDeltaWorse", amount: Math.abs(rounded) }
  return { key: "TestDeltaSame", amount: 0 }
}
