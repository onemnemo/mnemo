import type { DueCountsDto } from "@/api/types"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { dueBuckets } from "../dueBuckets"

const TONE = { new: "text-state-new", learning: "text-state-learn", due: "text-state-due" } as const
const KEY = { new: "SummaryNewFormat", learning: "SummaryLearnFormat", due: "DeckStatDueFormat" } as const

/** The deck's waiting work as new, learning and due, matching the library row. Renders nothing at zero. */
export function DueBuckets({ counts, className }: { counts: DueCountsDto; className?: string }) {
  const t = useT()
  return (
    <>
      {dueBuckets(counts).map((bucket) => (
        <span key={bucket.kind} className={cn("font-medium", TONE[bucket.kind], className)}>
          {t("Flashcards", KEY[bucket.kind], { 0: bucket.count })}
        </span>
      ))}
    </>
  )
}
