import type { ReactNode } from "react"

import { useT } from "@/i18n/useT"
import { useShortcutLabel } from "@/keybinds/store"

/** A keycap chip, filled rather than outlined so a row of them stays quiet under the card. */
function Kbd({ children }: { children: ReactNode }) {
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
      <span className="text-[11.5px] text-ink-3">{children}</span>
    </span>
  )
}

/** A hint for a remappable action, drawn with the key the reader has bound. An unbound action shows nothing. */
export function ActionHint({ action, children }: { action: string; children: ReactNode }) {
  const keys = useShortcutLabel(action)
  return keys ? <Hint keys={keys}>{children}</Hint> : null
}

export function HintLine({ children }: { children: ReactNode }) {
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
      <ActionHint action="flashcards-session.edit">{fc("StudyHintEdit")}</ActionHint>
      {showMasks && <ActionHint action="flashcards-session.show-masks">{fc("StudyHintShowMasks")}</ActionHint>}
      <ActionHint action="flashcards-session.undo">{fc("StudyHintUndo")}</ActionHint>
      <ActionHint action="flashcards-session.close">{fc("StudyHintEnd")}</ActionHint>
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
      <ActionHint action="flashcards-session.undo">{fc("StudyHintUndo")}</ActionHint>
    </HintLine>
  )
}
