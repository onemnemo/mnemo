import { useState, type KeyboardEvent } from "react"

import { navigate } from "@/app/router"
import { SplitButton } from "@/components/ui/split-button"
import { useT } from "@/i18n/useT"

import { studyMenuItems } from "../study-menu"
import { StudyMenu, type StudyGo } from "./StudyMenu"

export function StudySplitButton({
  deckId,
  dueCount,
  allCount,
  ahead3,
  ahead7,
}: {
  deckId: string
  dueCount: number
  allCount: number
  /** Cards due on the next 3 and 7 days. Null while the forecast loads. */
  ahead3: number | null
  ahead7: number | null
}) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  const [open, setOpen] = useState(false)
  // Unmounts the menu on select. No close animation plays over the next screen.
  const [leaving, setLeaving] = useState(false)

  const go: StudyGo = (...route) => {
    setLeaving(true)
    setOpen(false)
    navigate(...route)
  }

  const items = studyMenuItems(deckId, dueCount, allCount, { ahead3, ahead7 })

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const key = event.key.toLowerCase()
    const item = items.find((candidate) => candidate.shortcut === key)
    // A count still loading leaves its item clickable but not on a key.
    if (!item || item.disabled || item.count === null) return
    event.preventDefault()
    go(...item.route)
  }

  return (
    <SplitButton
      label={fc("Study")}
      icon="common/play-filled"
      iconSize={13}
      onClick={() => navigate("flashcard-session", deckId, "review", "due")}
      className="gap-1.5 pr-2.5 pl-3 text-[13px] font-medium"
      menu={<StudyMenu items={items} go={go} />}
      menuLabel={fc("StudyModes")}
      menuOpen={open}
      onMenuOpenChange={(next) => {
        if (next) setLeaving(false)
        setOpen(next)
      }}
      menuHidden={leaving}
      menuClassName="w-[184px] min-w-0 [&_[role=menuitem]]:min-h-[28px] [&_[role=menuitem]]:py-0"
      onMenuKeyDown={onMenuKey}
    />
  )
}
