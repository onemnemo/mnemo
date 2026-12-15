import { describe, expect, it } from "vitest"

import { nextStep, ORDER, previousStep, type OnboardingStep } from "./steps"

describe("onboarding step order", () => {
  it("runs from the welcome screen to the closing one", () => {
    expect(ORDER).toEqual(["welcome", "you", "look", "done"])
  })

  it("walks the whole flow forwards and back again", () => {
    const forwards: OnboardingStep[] = ["welcome"]
    for (;;) {
      const next = nextStep(forwards[forwards.length - 1]!)
      if (next === null) break
      forwards.push(next)
    }
    expect(forwards).toEqual([...ORDER])

    const backwards: OnboardingStep[] = ["done"]
    for (;;) {
      const back = previousStep(backwards[backwards.length - 1]!)
      if (back === null) break
      backwards.push(back)
    }
    expect(backwards).toEqual([...ORDER].reverse())
  })

  it("ends the flow rather than wrapping around", () => {
    expect(nextStep("done")).toBeNull()
    expect(previousStep("welcome")).toBeNull()
  })
})
