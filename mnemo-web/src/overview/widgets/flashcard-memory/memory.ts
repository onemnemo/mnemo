export interface DeckRetention {
  deckId: string
  name: string
  retentionPercent: number
  volume: number
}

export interface WeightedRetention {
  retentionPercent: number
  busiest: DeckRetention
}

// Null means the empty state.
export function weightedRetention(decks: readonly DeckRetention[]): WeightedRetention | null {
  // Decks with no reviews are skipped because they would add a zero weight.
  const reviewed = decks.filter((deck) => deck.volume > 0)
  if (reviewed.length === 0) return null

  let totalVolume = 0
  let weightedSum = 0
  let busiest = reviewed[0]

  for (const deck of reviewed) {
    totalVolume += deck.volume
    weightedSum += deck.retentionPercent * deck.volume
    // Strictly greater keeps the earlier deck on a tie, as the desktop's stable sort does.
    if (deck.volume > busiest.volume) busiest = deck
  }

  // Retention is never negative. Rounding half up then matches rounding half away from zero.
  return { retentionPercent: Math.round(weightedSum / totalVolume), busiest }
}

// Uses the endpoints rather than a fitted slope to match the printed sentence.
export function trendDelta(trend: readonly (number | null)[]): number {
  const real = trend.filter((value): value is number => value !== null)
  if (real.length < 2) return 0
  return real[real.length - 1] - real[0]
}
