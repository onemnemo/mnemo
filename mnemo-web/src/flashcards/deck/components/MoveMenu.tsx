import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Popover, PopoverTrigger } from "@/components/ui/popover"
import { DeckPickerContent } from "@/flashcards/components/DeckPickerContent"
import type { DeckOption } from "@/flashcards/editor/deck-options"
import { useT } from "@/i18n/useT"

/** The selection bar's Move to control. */
export function MoveMenu({ targets, onMove }: { targets: DeckOption[]; onMove: (deckId: string) => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" className="h-7" trailing={<AppIcon name="chevron-down" size={12} />}>
          {t("Flashcards", "BatchMove")}
        </Button>
      </PopoverTrigger>
      {/* Opens upward because the bar sits at the bottom of the window. */}
      <DeckPickerContent
        side="top"
        options={targets}
        label={t("Flashcards", "BatchMove")}
        onPick={(deckId) => {
          onMove(deckId)
          setOpen(false)
        }}
      />
    </Popover>
  )
}
