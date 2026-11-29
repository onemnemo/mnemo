import type { ReactNode } from "react"

import { useT } from "@/i18n/useT"
import { useShortcutLabel } from "@/keybinds/store"

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-[5px] bg-canvas-sunken px-1.5 py-0.5 font-sans text-[11px] font-medium text-ink-3">
      {children}
    </kbd>
  )
}

export function Hint({ keys, children }: { keys: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <Kbd>{keys}</Kbd>
      <span className="text-[11.5px] text-ink-3">{children}</span>
    </span>
  )
}

export function ActionHint({ action, children }: { action: string; children: ReactNode }) {
  const keys = useShortcutLabel(action)
  return keys ? <Hint keys={keys}>{children}</Hint> : null
}

export function HintLine({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">{children}</div>
}

/** The mask key only applies to hide-all occlusion cards. */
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
