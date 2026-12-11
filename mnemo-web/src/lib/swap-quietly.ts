// Ending one transition can start another in a child that inherits the value.
const MAX_ROUNDS = 5

function runningTransitions(): Animation[] {
  return document.getAnimations().filter((animation) => "transitionProperty" in animation)
}

// Colors change at once instead of fading. Turning transitions off in the stylesheet would restyle every
// element twice. That is slow with a long note open.
export function swapQuietly(change: () => void): void {
  if (typeof document.getAnimations !== "function") {
    change()
    return
  }
  const before = new Set(runningTransitions())
  change()
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const started = runningTransitions().filter((transition) => !before.has(transition))
    if (started.length === 0) return
    for (const transition of started) transition.finish()
  }
}
