import type { CardTypeDto } from "@/api/types"
import { Tooltip } from "@/components/ui/tooltip"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import { asFactLike, canSaveFact, type FactDraft } from "../fact-draft"
import { CLOZE_GENERATOR, clozeOrdinalFromKey, generate } from "../generation"

/**
 * The cards Add card would save now, counted as it is typed, named in the tooltip. Nothing is
 * counted until the draft can be saved.
 */
export function CardCount({ type, draft }: { type: CardTypeDto | undefined; draft: FactDraft }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  if (!type) return null

  const cards = canSaveFact(type, draft) ? generate(type, asFactLike(draft)) : []
  const names = cards.map((card) => {
    const ordinal = clozeOrdinalFromKey(card.key)
    return card.layoutName ?? (ordinal === null ? card.key : fc("FactCardNameCloze", { 0: ordinal }))
  })
  const tip = cards.length > 0 ? names.join(", ") : type.generator === CLOZE_GENERATOR ? fc("FactClozeWrapHint") : ""

  return (
    <Tooltip label={tip}>
      <span
        tabIndex={0}
        aria-live="polite"
        className="rounded-md text-[13.5px] text-ink-3 outline-none focus-visible:outline-2 focus-visible:outline-accent"
      >
        {cards.length === 0
          ? fc("FactSavesAsNone")
          : tPlural(t, "Flashcards", { one: "FactSavesAsOne", many: "FactSavesAsMany" }, cards.length)}
      </span>
    </Tooltip>
  )
}
