import type { DeckSummaryDto } from "@/api/types"
import { navigate } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { DeckMenuEntry } from "./deck-row-menu-items"
import { DeckRowMenu } from "./DeckRowMenu"

// Out of reach until hovered or focused, and always there on touch.
const REVEAL =
  "pointer-events-none opacity-0 transition-opacity group-hover/deck:pointer-events-auto group-hover/deck:opacity-100 group-focus-within/deck:pointer-events-auto group-focus-within/deck:opacity-100 group-has-[[aria-expanded=true]]/deck:pointer-events-auto group-has-[[aria-expanded=true]]/deck:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"

export function DeckTileActions({
  deck,
  entries,
  idle,
  className,
}: {
  deck: DeckSummaryDto
  entries: readonly DeckMenuEntry[]
  idle: boolean
  className?: string
}) {
  const t = useT()

  return (
    <span className={cn("relative z-10 flex items-center gap-1", REVEAL, className)}>
      <Button
        variant="solid"
        disabled={idle}
        onClick={() => navigate("flashcard-session", deck.id, "review", "due")}
        className="h-[30px] gap-[7px] rounded-lg px-[11px] text-[13px]"
        icon={<AppIcon name="common/play-filled" size={11} />}
      >
        {t("Flashcards", "Study")}
      </Button>
      <DeckRowMenu entries={entries} />
    </span>
  )
}
