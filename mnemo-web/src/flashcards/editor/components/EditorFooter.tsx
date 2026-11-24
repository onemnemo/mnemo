import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { isMac } from "@/keybinds/chord"

/** The save shortcut, spelled the way the host platform does. */
const SHORTCUT_HINT = isMac ? "⌘⏎" : "Ctrl+⏎"

/**
 * The editor's footer: what a save makes at the left, then in add mode the cards added so far.
 */
export function EditorFooter({
  isEditMode,
  sessionAdded,
  canSave,
  saving,
  onClose,
  onSave,
  leading,
}: {
  isEditMode: boolean
  sessionAdded: number
  canSave: boolean
  saving: boolean
  onClose: () => void
  onSave: () => void
  /** Sits at the left edge ahead of the session count, such as the card count. */
  leading?: ReactNode
}) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  return (
    <div className="flex flex-none items-center justify-between border-t border-line py-3 pr-3 pl-5">
      <div className="flex items-center gap-2">
        {leading}
        {!isEditMode && sessionAdded > 0 ? <SessionAdded count={sessionAdded} /> : null}
      </div>

      <div className="flex items-center gap-2">
        <Button variant="ghost" className="h-[34px] px-4" onClick={onClose}>
          {fc("CloseCard")}
        </Button>
        <Button className="h-[34px] gap-2 px-4" disabled={!canSave || saving} onClick={onSave}>
          {fc(isEditMode ? "Save" : "AddCard")}
          {!isEditMode ? (
            <span className="rounded-[5px] bg-solid-fg/15 px-1 text-[11px] font-medium">{SHORTCUT_HINT}</span>
          ) : null}
        </Button>
      </div>
    </div>
  )
}

function SessionAdded({ count }: { count: number }) {
  const t = useT()
  return (
    <span aria-live="polite" className="flex animate-menu-in items-center gap-1.5 text-[13px] text-ink-3">
      <i aria-hidden className="mx-1 h-3.5 w-px bg-line" />
      <AppIcon name="check" size={14} className="text-tone-green" />
      {tPlural(t, "Flashcards", { one: "CardEditorAddedOne", many: "CardEditorAddedMany" }, count)}
    </span>
  )
}
