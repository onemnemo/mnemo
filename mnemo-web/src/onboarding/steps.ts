/**
 * The shape of first-run setup.
 *
 * What makes this flow different from most onboarding is what it is not allowed to ask.
 * Mnemo has no server, no account and no analytics, so a question with no consumer is a
 * question asked to seem attentive. Only two survive that filter: the name, which cannot
 * be guessed, and the look, the most visible decision in the product. The language is a
 * menu on the welcome screen, because it is guessed already and a wrong guess shows at
 * once. The bookends are statements, not questions.
 */
export type OnboardingStep = "welcome" | "you" | "look" | "done"

export const ORDER: readonly OnboardingStep[] = ["welcome", "you", "look", "done"]

/** The steps that ask something. Only these get Back and Continue and a progress segment. */
export const QUESTIONS: readonly OnboardingStep[] = ["you", "look"]

/** Position among the questions, or -1 for the bookends. */
export function questionIndex(step: OnboardingStep): number {
  return QUESTIONS.indexOf(step)
}

export function nextStep(step: OnboardingStep): OnboardingStep | null {
  return ORDER[ORDER.indexOf(step) + 1] ?? null
}

export function previousStep(step: OnboardingStep): OnboardingStep | null {
  const at = ORDER.indexOf(step)
  return at > 0 ? (ORDER[at - 1] ?? null) : null
}
