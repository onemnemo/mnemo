import type { CardDto, OcclusionDto } from "@/api/types"
import { tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"
import { useT } from "@/i18n/useT"

import { askedMasks, cardNumber, imageName } from "./card"

// Screen readers hear the question. They do not hear the word image.
export function stageLabel(
  t: TranslateFn,
  args: { name: string; number: number; asked: number; answer: string | null },
): string {
  const params = { name: args.name, number: args.number }
  if (args.answer !== null) return t("Flashcards", "StudyOcclusionAnswer", { ...params, label: args.answer })

  return tPlural(t, "Flashcards", "StudyOcclusionImage", args.asked, params)
}

export function useStageLabel(card: CardDto, occlusion: OcclusionDto, revealed: boolean): string {
  const t = useT()
  return stageLabel(t, {
    name: imageName(card.front, t("Flashcards", "CardTypeOcclusion")),
    number: cardNumber(occlusion),
    asked: Math.max(1, askedMasks(occlusion).length),
    answer: revealed ? card.back.trim() || t("Flashcards", "OcclusionNoLabel") : null,
  })
}
