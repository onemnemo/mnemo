import { useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip } from "@/components/ui/tooltip"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

export interface DeckChoice {
  value: string
  /** The folder and the deck, which is what the tooltip and the accessible name say. */
  label: string
  name: string
  /** The folder the deck sits in, empty at the library root. */
  parent: string
}

/** The deck menu of the editor header: a search field over a scrolling list, all from the keyboard. */
export function DeckPicker({
  value,
  choices,
  onChange,
  triggerClass,
}: {
  value: string
  choices: DeckChoice[]
  onChange: (deckId: string) => void
  triggerClass: string
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const current = choices.find((choice) => choice.value === value)

  const needle = query.trim().toLowerCase()
  const shown = needle ? choices.filter((choice) => choice.label.toLowerCase().includes(needle)) : choices

  const pick = (choice: DeckChoice) => {
    onChange(choice.value)
    setOpen(false)
  }

  const move = (to: number) => {
    const next = Math.max(0, Math.min(shown.length - 1, to))
    setActive(next)
    list.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" })
  }

  return (
    <Popover
      modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setActive(Math.max(0, choices.findIndex((choice) => choice.value === value)))
        else setQuery("")
      }}
    >
      <Tooltip label={current?.label ?? ""}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            className={cn(triggerClass, "max-w-[260px]")}
            aria-label={`${t("Flashcards", "ColDeck")}: ${current?.label ?? ""}`}
            icon={<AppIcon name="layers" size={15} className="text-ink-3" />}
            trailing={<AppIcon name="chevron-down" size={13} className="text-ink-4" />}
          >
            <span className="truncate">{current?.name}</span>
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent className="w-[260px]">
        <input
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") move(active + 1)
            else if (event.key === "ArrowUp") move(active - 1)
            else if (event.key === "Enter" && shown[active]) pick(shown[active])
            else return
            event.preventDefault()
          }}
          placeholder={t("Flashcards", "SearchDecks")}
          aria-label={t("Flashcards", "SearchDecks")}
          className="mb-1 h-8 w-full rounded-md bg-canvas-sunken px-2 text-[13.5px] text-ink outline-none placeholder:text-ink-4"
        />
        <div ref={list} role="listbox" aria-label={t("Flashcards", "ColDeck")} className="scroll-thin max-h-72 overflow-y-auto">
          {shown.map((choice, index) => (
            <div
              key={choice.value}
              role="option"
              data-index={index}
              aria-selected={choice.value === value}
              onMouseMove={() => setActive(index)}
              onClick={() => pick(choice)}
              className={cn(
                "flex min-h-[30px] cursor-pointer items-center gap-2.5 rounded-md px-2 py-[3px] text-[13.5px] text-ink-2",
                index === active && "bg-frame-hover text-ink",
              )}
            >
              <span className="grid size-[14px] shrink-0 place-items-center">
                {choice.value === value ? <AppIcon name="common/check" size={13} className="text-ink-2" /> : null}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{choice.name}</span>
                {choice.parent ? <small className="truncate text-[12px] text-ink-3">{choice.parent}</small> : null}
              </span>
            </div>
          ))}
          {shown.length === 0 ? <p className="m-0 px-2 py-1.5 text-[13px] text-ink-3">{t("Flashcards", "NoResultsTitle")}</p> : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
