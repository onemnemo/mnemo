import type { ReactNode } from "react"

import { isMac } from "@/keybinds/chord"
import { useT } from "@/i18n/useT"
import "./looks/card-looks.css"

/** The modifier the undo hint advertises, matching what the page actually listens for. */
export const UNDO_KEY_LABEL = isMac ? "⌘Z" : "Ctrl+Z"

/** A keycap chip, filled rather than outlined so a row of them stays quiet under the card. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-[5px] bg-canvas-sunken px-1.5 py-0.5 font-sans text-[11px] font-medium text-ink-3">
      {children}
    </kbd>
  )
}

/** One key with what it does. */
export function Hint({ keys, children }: { keys: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <Kbd>{keys}</Kbd>
      <Word>{children}</Word>
    </span>
  )
}

function Word({ children }: { children: ReactNode }) {
  return <span className="text-[11.5px] text-ink-3">{children}</span>
}

function HintLine({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">{children}</div>
}

/**
 * Shown before the answer is up: what the keys do while you are still recalling. `showMasks`
 * adds the image occlusion key, which only hide-all cards answer to.
 */
export function PreRevealHint({ showMasks = false }: { showMasks?: boolean }) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  return (
    <HintLine>
      <Hint keys="E">{fc("StudyHintEdit")}</Hint>
      {showMasks && <Hint keys="M">{fc("StudyHintShowMasks")}</Hint>}
      <Hint keys={UNDO_KEY_LABEL}>{fc("StudyHintUndo")}</Hint>
      <Hint keys="Esc">{fc("StudyHintEnd")}</Hint>
    </HintLine>
  )
}

/** Shown once the answer is up: grade, the space shortcut, and undo. */
export function PostRevealHint() {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  return (
    <HintLine>
      <Hint keys={fc("StudyKeyGradeRange")}>{fc("StudyHintGrade")}</Hint>
      <Hint keys={fc("StudyKeySpace")}>{fc("StudyHintGood")}</Hint>
      <Hint keys={UNDO_KEY_LABEL}>{fc("StudyHintUndo")}</Hint>
    </HintLine>
  )
}

/** Two rows stacked in one box, the second shown once `second` is true. Both stay mounted so the swap is a crossfade. */
export function Swap({
  second,
  first,
  next,
  className,
}: {
  second: boolean
  first: ReactNode
  next: ReactNode
  className: string
}) {
  const hidden = "pointer-events-none opacity-0"
  return (
    <div className={`grid ${className}`}>
      <div inert={second} aria-hidden={second} className={`sc-swap [grid-area:1/1] ${second ? hidden : ""}`}>
        {first}
      </div>
      <div inert={!second} aria-hidden={!second} className={`sc-swap [grid-area:1/1] ${second ? "" : hidden}`}>
        {next}
      </div>
    </div>
  )
}
