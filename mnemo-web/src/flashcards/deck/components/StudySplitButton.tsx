import { useState, type KeyboardEvent } from "react"

import { navigate } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useT } from "@/i18n/useT"

import { useStudyMenuLook } from "../study-menu-look"
import type { StudyGo } from "../study-menu"
import { StudyChooser } from "./StudyChooser"
import { StudyMenuDescribed } from "./StudyMenuDescribed"
import { StudyMenuTidy } from "./StudyMenuTidy"

/**
 * The Study control: a primary segment that starts a review straight away and a
 * chevron segment holding the other session modes. Split rather than a plain menu
 * because starting a review is the one thing this page exists for, so the common
 * case is one click and the modes are one more.
 */
export function StudySplitButton({
  deckId,
  dueCount,
  cramDueCount,
  allCount,
  ahead3,
  ahead7,
}: {
  deckId: string
  dueCount: number
  /** Cards a cram over the due ones draws: learning and review, never the new queue. */
  cramDueCount: number
  allCount: number
  /** Cards due on the next 3 and 7 days, null while the forecast loads. */
  ahead3: number | null
  ahead7: number | null
}) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  const look = useStudyMenuLook()
  const [open, setOpen] = useState(false)
  // The menu is unmounted on select: a close animation would play on over the next screen.
  const [leaving, setLeaving] = useState(false)

  const go: StudyGo = (...route) => {
    setLeaving(true)
    setOpen(false)
    navigate(...route)
  }

  const menu = { deckId, reviewCount: dueCount, cramDueCount, allCount, ahead3, ahead7, go }

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    // A submenu portals out of the menu but its keys still bubble here.
    if (!event.currentTarget.contains(event.target as Node)) return
    const key = event.key.toLowerCase()
    if (key === "a" && (ahead3 ?? 0) > 0) go("flashcard-session", deckId, "ahead", "3")
    else if (key === "c" && allCount > 0) go("flashcard-session", deckId, "cram", "all")
    else if (key === "t") go("flashcard-test", deckId)
    else return
    event.preventDefault()
  }

  const chevron = (
    <button
      type="button"
      aria-label={fc("StudyModes")}
      className="grid w-7 place-items-center rounded-lg rounded-l-none bg-solid text-solid-fg transition-colors hover:bg-solid-hover"
    >
      <AppIcon name="common/chevron-down" size={13} />
    </button>
  )

  return (
    <div className="flex h-8 items-stretch">
      <button
        type="button"
        onClick={() => navigate("flashcard-session", deckId, "review", "due")}
        className="flex items-center gap-1.5 rounded-lg rounded-r-none bg-solid pr-2.5 pl-3 text-[13px] font-medium tracking-[-0.006em] text-solid-fg transition-colors hover:bg-solid-hover"
      >
        <AppIcon name="common/play-filled" size={13} />
        {fc("Study")}
      </button>

      {/* Hairline seam between the segments, drawn against the button's own text
          colour rather than as a themed border: it sits on one fill, not between
          two surfaces. */}
      <span className="w-px bg-solid-fg/20" />

      {look === "chooser" ? (
        <Popover
          open={open}
          onOpenChange={(next) => {
            if (next) setLeaving(false)
            setOpen(next)
          }}
        >
          <PopoverTrigger asChild>{chevron}</PopoverTrigger>
          {leaving ? null : (
            <PopoverContent align="end" className="w-[360px]" label={fc("StudyChooserLabel")}>
              <StudyChooser {...menu} />
            </PopoverContent>
          )}
        </Popover>
      ) : (
        <Menu
          open={open}
          onOpenChange={(next) => {
            if (next) setLeaving(false)
            setOpen(next)
          }}
        >
          <MenuTrigger asChild>{chevron}</MenuTrigger>
          {leaving ? null : (
            <MenuContent align="end" className={look === "tidy" ? "w-[248px]" : "w-[340px]"} onKeyDown={onMenuKey}>
              {look === "tidy" ? <StudyMenuTidy {...menu} /> : <StudyMenuDescribed {...menu} />}
            </MenuContent>
          )}
        </Menu>
      )}
    </div>
  )
}
