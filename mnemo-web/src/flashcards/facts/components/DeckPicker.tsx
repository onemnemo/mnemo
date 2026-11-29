import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Popover, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip } from "@/components/ui/tooltip"
import { DeckPickerContent } from "@/flashcards/components/DeckPickerContent"
import type { DeckOption } from "@/flashcards/editor/deck-options"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

/** The deck menu of the editor header. */
export function DeckPicker({
  value,
  options,
  onChange,
  triggerClass,
}: {
  value: string
  options: DeckOption[]
  onChange: (deckId: string) => void
  triggerClass: string
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const current = options.find((option) => option.id === value)

  return (
    <Popover modal open={open} onOpenChange={setOpen}>
      <Tooltip label={current?.pathLabel ?? ""}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            className={cn(triggerClass, "max-w-[260px]")}
            aria-label={`${t("Flashcards", "ColDeck")}: ${current?.pathLabel ?? ""}`}
            icon={<AppIcon name="layers" size={15} className="text-ink-3" />}
            trailing={<AppIcon name="chevron-down" size={13} className="text-ink-4" />}
          >
            <span className="truncate">{current?.name}</span>
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <DeckPickerContent
        options={options}
        label={t("Flashcards", "ColDeck")}
        currentId={value}
        onPick={(deckId) => {
          onChange(deckId)
          setOpen(false)
        }}
      />
    </Popover>
  )
}
