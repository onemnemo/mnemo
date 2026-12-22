import { Dialog } from "radix-ui"
import { useEffect, useMemo, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { DIALOG_WIDTH_CLASS } from "@/components/ui/dialog-size"
import { useDatabasePlaces } from "@/databases/places"
import { useDecksQuery } from "@/flashcards/api"
import { useT } from "@/i18n/useT"
import { escapeHandler } from "@/lib/composing"
import { useFocusReturn } from "@/lib/return-focus"
import { useNotesQuery } from "@/notes/api"

export type RefTarget = "note" | "flashcard"

export interface RefPickerProps {
  target: RefTarget | null
  onPick: (id: string) => void
  onClose: () => void
}

interface Row {
  id: string
  label: string
  badge?: string
}

export function RefPicker({ target, onPick, onClose }: RefPickerProps) {
  const t = useT()
  const focusReturn = useFocusReturn()
  const mm = (key: string) => t("Mindmap", key)
  const [query, setQuery] = useState("")

  const notes = useNotesQuery(target === "note")
  const decks = useDecksQuery(target === "flashcard")
  const places = useDatabasePlaces(target === "note" ? notes.data : undefined)

  useEffect(() => {
    setQuery("")
  }, [target])

  const rows = useMemo((): Row[] => {
    if (target === "note") {
      return (notes.data ?? [])
        .filter((note) => !places.hides(note))
        .map((note) => ({
          id: note.id,
          label: note.title.trim() || t("Mindmap", "RefUntitled"),
          badge: places.nameFor(note),
        }))
    }
    if (target === "flashcard") {
      return (decks.data ?? []).map((deck) => ({
        id: deck.id,
        label: deck.name,
        badge:
          deck.dueCounts.total > 0 ? t("Mindmap", "DueBadge", { 0: deck.dueCounts.total }) : undefined,
      }))
    }
    return []
  }, [decks.data, notes.data, places, t, target])

  const needle = query.trim().toLowerCase()
  const shown = needle ? rows.filter((row) => row.label.toLowerCase().includes(needle)) : rows
  const pending = target === "note" ? notes.isPending : target === "flashcard" ? decks.isPending : false

  return (
    <Dialog.Root open={target != null} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim" />
        <Dialog.Content {...focusReturn} onEscapeKeyDown={escapeHandler()} className={`fixed left-1/2 top-1/2 z-50 flex max-h-[70vh] ${DIALOG_WIDTH_CLASS.sm} -translate-x-1/2 -translate-y-1/2 flex-col rounded-dialog bg-surface-float p-5 shadow-pop focus:outline-none`}>
          <Dialog.Title className="text-heading-6 font-semibold text-foreground">
            {mm(target === "flashcard" ? "PickDeckTitle" : "PickNoteTitle")}
          </Dialog.Title>

          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={mm("RefSearchPlaceholder")}
            onKeyDown={(event) => {
              if (event.key === "Enter" && shown[0]) {
                onPick(shown[0].id)
              }
            }}
            className="mt-3 w-full rounded-md border bg-[var(--text-control-background)] px-3 py-2 text-body-small text-foreground placeholder:text-[var(--text-control-placeholder-foreground)] focus:border-[var(--line)] focus:outline-none"
          />

          <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
            {pending ? (
              <p className="px-1 py-6 text-center text-body-small text-muted-foreground">{mm("Loading")}</p>
            ) : shown.length === 0 ? (
              <p className="px-1 py-6 text-center text-body-small text-muted-foreground">
                {mm("RefPickerEmpty")}
              </p>
            ) : (
              <ul className="flex flex-col gap-0.5">
                {shown.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => onPick(row.id)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-body-small text-foreground transition-colors hover:bg-secondary"
                    >
                      <AppIcon
                        name={target === "flashcard" ? "sidebar/flashcard" : "sidebar/notes"}
                        size={14}
                        className="text-muted-foreground"
                      />
                      <span className="min-w-0 flex-1 truncate">{row.label}</span>
                      {row.badge ? (
                        <span className="max-w-[45%] shrink-0 truncate text-caption text-muted-foreground">{row.badge}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md bg-secondary px-3 py-1.5 text-body-small font-medium text-secondary-foreground transition-colors hover:brightness-95"
            >
              {mm("Cancel")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
