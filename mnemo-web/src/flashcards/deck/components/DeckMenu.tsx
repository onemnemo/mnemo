import { useRef, useState } from "react"

import type { DeckSummaryDto } from "@/api/types"
import { navigate } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu"
import { useOpenAfterMenu } from "@/components/ui/menu-focus"
import { Popover, PopoverAnchor } from "@/components/ui/popover"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { FolderPickerContent } from "@/library/FolderPicker"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"
import { useUndoDelete } from "@/trash/undo"

import { useDecksQuery, useDeleteDeck, useFoldersQuery, useMoveDeck, useUpdateDeck } from "../../api"
import { useCardTypeManager } from "../../cardtypes/store"
import { useReviewSettings } from "../../presets/store"
import { useTransfer } from "../../transfer/store"
import { fetchAllCardIds, useSuspendCards } from "../api"

/** The deck's own flyout, opened from the ellipsis button beside Study. */
export function DeckMenu({ deck }: { deck: DeckSummaryDto }) {
  const t = useT()
  const undo = useUndoDelete()
  const folders = useFoldersQuery()
  const decks = useDecksQuery()
  const updateDeck = useUpdateDeck()
  const moveDeck = useMoveDeck()
  const deleteDeck = useDeleteDeck()
  const suspendCards = useSuspendCards(deck.id)
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const [choosingFolder, setChoosingFolder] = useState(false)
  const moveTo = useOpenAfterMenu(() => setChoosingFolder(true))
  const trigger = useRef<HTMLButtonElement>(null)

  const rename = async () => {
    const value = await dialog.prompt({
      title: fc("RenameDeck"),
      defaultValue: deck.name,
      placeholder: fc("DeckNamePlaceholder"),
      confirmLabel: t("Common", "Save"),
      cancelLabel: t("Common", "Cancel"),
    })
    const name = value?.trim()
    if (!name || name === deck.name) return
    // Carries the icon through: the update replaces the deck header wholesale,
    // so anything left out is cleared rather than kept.
    await updateDeck.mutateAsync({
      id: deck.id,
      name,
      description: deck.description,
      tags: deck.tags,
      icon: deck.icon,
    })
  }

  const moveToFolder = async (folderId: string | null) => {
    if (folderId === deck.folderId) return
    // Land at the end of the target folder, the way a newly created deck does.
    const sortOrder =
      Math.max(-1, ...(decks.data ?? []).filter((d) => d.folderId === folderId).map((d) => d.sortOrder)) + 1
    await moveDeck.mutateAsync({ id: deck.id, folderId, sortOrder })
  }

  const suspendAll = async () => {
    const ids = await fetchAllCardIds(deck.id)
    if (ids.length === 0) return
    await suspendCards.mutateAsync({ cardIds: ids, value: true })
    // The whole deck just went quiet with nothing else on screen to show for it, unlike
    // a selection bar action where the checked rows visibly change state right there.
    toast.success(tPlural(t, "Flashcards", { one: "SuspendAllCardsDoneOne", many: "SuspendAllCardsDoneMany" }, ids.length))
  }

  const remove = async () => {
    const action = await deleteDeck.mutateAsync(deck.id)
    // Out of the deck before the toast, so undo is offered from the library rather than from a
    // page still showing the deck it just deleted.
    navigate("flashcards")
    undo(action)
  }

  return (
    <Popover open={choosingFolder} onOpenChange={setChoosingFolder}>
      <Menu>
        <PopoverAnchor asChild>
          <MenuTrigger asChild>
            <button
              ref={trigger}
              type="button"
              aria-label={fc("DeckMenu")}
              title={fc("DeckMenu")}
              className="grid size-8 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-frame-hover hover:text-ink"
            >
              <AppIcon name="common/ellipsis" size={16} />
            </button>
          </MenuTrigger>
        </PopoverAnchor>

        <MenuContent align="end" opensDialog={moveTo.opensDialog}>
          <MenuItem icon="flyout/rename" onSelect={() => void rename()}>
            {fc("RenameDeck")}
          </MenuItem>

          <MenuItem icon="common/folder" onSelect={moveTo.choose}>
            {fc("MoveToFolder")}
          </MenuItem>

          <MenuItem
            icon="settings-2"
            onSelect={() => useReviewSettings.getState().open(deck.id, deck.name)}
          >
            {fc("ReviewSettingsMenu")}
          </MenuItem>
          {/* Card types are collection wide rather than this deck's, and so is the review preset
              beside it. Both are reached from where the work is rather than from a settings page. */}
          <MenuItem icon="layers" onSelect={() => useCardTypeManager.getState().show()}>
            {fc("CardTypesMenu")}
          </MenuItem>
          <MenuItem
            icon="flyout/export"
            onSelect={() =>
              useTransfer.getState().open({
                direction: "export",
                scope: { label: deck.name, deckIds: [deck.id] },
              })
            }
          >
            {fc("Export")}
          </MenuItem>

          <MenuSeparator />
          <MenuItem icon="common/pause" onSelect={() => void suspendAll()}>
            {fc("SuspendAllCards")}
          </MenuItem>
          <MenuItem icon="common/trash" danger onSelect={() => void remove()}>
            {fc("DeleteDeck")}
          </MenuItem>
        </MenuContent>
      </Menu>
      <FolderPickerContent
        align="end"
        folders={folders.data ?? []}
        rootLabel={fc("Title")}
        rootIcon="square-stack"
        label={fc("MoveToFolder")}
        currentId={deck.folderId}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          trigger.current?.focus()
        }}
        onPick={(folderId) => {
          setChoosingFolder(false)
          void moveToFolder(folderId)
        }}
      />
    </Popover>
  )
}
