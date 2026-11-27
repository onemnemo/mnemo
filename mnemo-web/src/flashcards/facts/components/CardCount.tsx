import type { CardTypeDto } from "@/api/types"
import { Tooltip } from "@/components/ui/tooltip"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import { displayNames } from "../../cardtypes/builtin-names"
import { asFactLike, canSaveFact, type FactDraft } from "../fact-draft"
import { clozeOrdinalFromKey, generate } from "../generation"

/**
 * The cards Add card would save now, counted as it is typed, named in the tooltip. Nothing is
 * counted until the draft can be saved, and then the line is not drawn at all.
 */
export function CardCount({ type, draft }: { type: CardTypeDto | undefined; draft: FactDraft }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  if (!type) return null

  const cards = canSaveFact(type, draft) ? generate(type, asFactLike(draft)) : []
  const shown = displayNames(t, type)
  const names = cards.map((card) => {
    const ordinal = clozeOrdinalFromKey(card.key)
    return (card.layoutName === null ? null : shown.layout(card.layoutName)) ?? (ordinal === null ? card.key : fc("FactCardNameCloze", { 0: ordinal }))
  })
  if (cards.length === 0) return null

  return (
    <Tooltip label={names.join(", ")}>
      <span
        tabIndex={0}
        aria-live="polite"
        className="rounded-md text-[13.5px] text-ink-3 outline-none focus-visible:outline-2 focus-visible:outline-accent"
      >
        {tPlural(t, "Flashcards", "FactSavesAs", cards.length)}
      </span>
    </Tooltip>
  )
}
