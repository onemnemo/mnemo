export type OnboardingStep = "welcome" | "you" | "look" | "done"

export const ORDER: readonly OnboardingStep[] = ["welcome", "you", "look", "done"]

export function nextStep(step: OnboardingStep): OnboardingStep | null {
  return ORDER[ORDER.indexOf(step) + 1] ?? null
}

export function previousStep(step: OnboardingStep): OnboardingStep | null {
  const at = ORDER.indexOf(step)
  return at > 0 ? (ORDER[at - 1] ?? null) : null
}
