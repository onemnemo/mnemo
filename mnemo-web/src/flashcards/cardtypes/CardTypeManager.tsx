import { useEffect, useRef, useState } from "react"
import { Dialog } from "radix-ui"

import { describeError } from "@/api/error-copy"
import type { CardTypeLayoutDto } from "@/api/types"
import { onDirtyCheck } from "@/app/shutdown"
import { Button } from "@/components/ui/button"
import { DIALOG_WIDTH_CLASS, DIALOG_XL_HEIGHT_CLASS } from "@/components/ui/dialog-size"
import { IconButton } from "@/components/ui/icon-button"
import { InfoTip } from "@/components/ui/info-tip"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"

import {
  deleteCardType,
  previewCardTypeSave,
  saveCardType,
  useCardTypesQuery,
  useRefreshAfterFactWrite,
} from "../facts/api"
import { cardTypeName } from "./builtin-names"
import { useDiscardGuard } from "../useDiscardGuard"
import {
  addField,
  addLayout,
  canSave as canSaveDrafts,
  draftFromSummary,
  isDirty as draftsAreDirty,
  moveField,
  newDraft,
  patchField,
  patchLayout,
  removeField,
  removeLayout,
  removedLayouts,
  requiredFieldChanges,
  toSaveDto,
  uniqueName,
  type CardTypeDraft,
} from "./card-types"
import { CardTypeDetails } from "./components/CardTypeDetails"
import { CardTypeSidebar } from "./components/CardTypeSidebar"

export function CardTypeManager({
  initialTypeId,
  onClose,
}: {
  initialTypeId: string | null
  onClose: () => void
}) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  const types = useCardTypesQuery()
  const refresh = useRefreshAfterFactWrite()

  const [drafts, setDrafts] = useState<CardTypeDraft[]>([])
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const selected = drafts.find((draft) => draft.key === selectedKey) ?? null

  // Built once the types arrive. A background refetch must not overwrite edits in progress, so
  // this runs a single time rather than on every new query identity.
  const hydrated = useRef(false)
  const content = useRef<HTMLDivElement>(null)
  const typeList = types.data
  useEffect(() => {
    if (hydrated.current || !typeList) return
    hydrated.current = true

    const built = typeList.map(draftFromSummary)
    const initial = built.find((draft) => draft.key === initialTypeId) ?? built[0] ?? null
    setDrafts(built)
    setSelectedKey(initial?.key ?? null)
  }, [typeList, initialTypeId])

  // Nothing to manage if the types never arrived, and the screen behind this dialog is already the
  // right place to be. Keyed on the error alone, since fc is a new function every render.
  const loadError = types.isError ? types.error : null
  useEffect(() => {
    if (!loadError) return
    toast.warning(t("Flashcards", "CardTypesLoadErrorTitle"), { description: describeError(t, loadError) })
    onClose()
  }, [loadError, onClose, t])

  // Read current state through a ref without re-registering on every edit.
  const latestDrafts = useRef(drafts)
  latestDrafts.current = drafts
  useEffect(() => onDirtyCheck(() => draftsAreDirty(latestDrafts.current)), [])

  const patchSelected = (transform: (draft: CardTypeDraft) => CardTypeDraft) => {
    if (saving) return
    setDrafts((current) => current.map((draft) => (draft.key === selectedKey ? transform(draft) : draft)))
  }

  const createDraft = () => {
    if (saving) return
    const name = uniqueName(fc("CardTypesNewType"), drafts.map((draft) => draft.name))
    const draft = newDraft(name, fc("ColFront"), fc("ColBack"), fc("CardTypesFirstCardName"))
    setDrafts((current) => [...current, draft])
    setSelectedKey(draft.key)
  }

  const removeDraft = async (key: string) => {
    const draft = drafts.find((item) => item.key === key)
    if (saving || !draft) return

    const dropLocally = () => {
      setDrafts((current) => {
        const index = current.findIndex((item) => item.key === key)
        const next = current.filter((item) => item.key !== key)
        if (key === selectedKey) setSelectedKey(next[Math.min(index, next.length - 1)]?.key ?? null)
        return next
      })
    }

    // Never saved, so there is nothing to confirm and nothing to ask the server.
    if (!draft.serverId) {
      dropLocally()
      return
    }

    const confirmed = await dialog.confirm({
      title: fc("CardTypesDeleteTitle"),
      message: fc("CardTypesDeleteMessage", { 0: cardTypeName(t, draft.serverId, draft.name, draft.isBuiltIn) }),
      confirmLabel: t("Common", "Delete"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
    })
    if (!confirmed) return

    try {
      await deleteCardType(draft.serverId)
    } catch (error) {
      // Kept visible, and worded here for the one refusal this surface understands better than
      // the shared sentence does: material, trash included, still hangs off the type.
      toast.warning(fc("CardTypesDeleteBlockedTitle"), {
        description: describeError(t, error, { card_type_in_use: fc("CardTypesDeleteBlockedMessage") }),
      })
      return
    }

    dropLocally()
    await refresh()
  }

  const canSave = canSaveDrafts(drafts)
  const requestClose = useDiscardGuard({
    isDirty: () => draftsAreDirty(drafts),
    onClose,
    confirmation: {
      title: fc("CardTypesDiscardTitle"),
      message: fc("CardTypesDiscardMessage"),
      confirmLabel: fc("CardTypesDiscardConfirm"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
    },
  })

  /**
   * Confirm every card loss before saving any type, since each save commits independently.
   *
   * Two edits cost cards: dropping a layout, which takes its card from all the material using the
   * type, and pointing a layout at a field it now requires, which takes its card from whichever
   * material leaves that field empty. The second keeps the layout's id, so no diff of the draft
   * sees it, and only the server can say how much material it reaches.
   */
  const confirmRemovedCards = async (): Promise<boolean> => {
    const stored = new Map((types.data ?? []).map((summary) => [summary.type.id, summary]))

    for (const draft of drafts) {
      if (!draft.dirty || !draft.serverId) continue

      const before = stored.get(draft.serverId)
      // Nothing live is using the type, and the sweep only reaches live material.
      if (!before || before.factCount === 0) continue

      const removed = removedLayouts(before.type, draft)
      const required = requiredFieldChanges(before.type, draft)

      let count: number
      try {
        count = (await previewCardTypeSave(draft.serverId, toSaveDto(draft))).removedCardCount
      } catch (error) {
        // There is nothing honest to put in front of somebody without the count, and a save
        // nobody can describe is not one to wave through.
        toast.warning(fc("CardTypesSaveErrorTitle"), {
          description: describeError(t, error),
        })
        return false
      }

      // Nothing is actually lost: a layout no material was making, or a field every piece of it
      // already fills in.
      if (count === 0) continue

      // One question per type, because the count is what the whole save costs and two dialogs
      // naming it would read as twice the loss. A removal is the stricter of the two, since those
      // cards cannot be restored until the card is back on the type, so it is the one asked.
      const confirmed =
        removed.length > 0
          ? await ask("CardTypesRemoveCards", removed, cardTypeName(t, draft.serverId, draft.name, draft.isBuiltIn), count)
          : required.length > 0
            ? await ask("CardTypesRequiresChange", required, cardTypeName(t, draft.serverId, draft.name, draft.isBuiltIn), count)
            : await dialog.confirm({
                title: fc("CardTypesUnlistedCardsTitle"),
                message: tPlural(
                  t,
                  "Flashcards",
                  "CardTypesUnlistedCards",
                  count,
                  { 0: cardTypeName(t, draft.serverId, draft.name, draft.isBuiltIn).trim() },
                ),
                confirmLabel: fc("CardTypesUnlistedCardsConfirm"),
                cancelLabel: t("Common", "Cancel"),
                destructive: true,
              })
      if (!confirmed) return false
    }

    return true
  }

  const ask = (
    key: string,
    layouts: readonly CardTypeLayoutDto[],
    typeName: string,
    count: number,
  ): Promise<boolean> =>
    dialog.confirm({
      title: fc(`${key}Title`),
      message: fc(`${key}Message`, {
        0: layouts
          .map((layout) => layout.name.trim())
          .filter((name) => name.length > 0)
          .join(", "),
        1: typeName.trim(),
        2: count,
      }),
      confirmLabel: fc(`${key}Confirm`),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
    })

  const save = async () => {
    if (!canSave || saving) return
    if (!(await confirmRemovedCards())) return
    setSaving(true)
    try {
      for (const draft of drafts.filter((item) => item.dirty)) {
        const saved = await saveCardType(toSaveDto(draft))
        // Marked clean as each one lands rather than all at the end. The dialog stays open when a
        // save fails so the work is not lost, which makes Save the retry, and a retry must not
        // create the types that already succeeded a second time.
        setDrafts((current) =>
          current.map((item) =>
            item.key === draft.key ? { ...item, serverId: saved.id, dirty: false } : item,
          ),
        )
      }
      onClose()
    } catch (error) {
      // Left open so the edits survive, the way a failed material save keeps the material.
      toast.warning(fc("CardTypesSaveErrorTitle"), {
        description: describeError(t, error),
      })
    } finally {
      setSaving(false)
      // Refreshed on both paths: the loop is not one transaction, so a failure part way through
      // still leaves earlier types written, and every card those types make is downstream of them.
      await refresh()
    }
  }

  return (
    <Dialog.Root open onOpenChange={(next) => { if (!next) void requestClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content
          ref={content}
          aria-describedby={undefined}
          // The dialog itself takes focus, so no control wears a ring until the keyboard moves.
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            content.current?.focus()
          }}
          className={`fixed left-1/2 top-1/2 z-50 flex ${DIALOG_WIDTH_CLASS.xl} ${DIALOG_XL_HEIGHT_CLASS} -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line-soft bg-canvas shadow-pop focus:outline-none`}
        >
          <div className="flex items-center gap-3.5 border-b border-line-soft px-5 py-3.5">
            <Dialog.Title className="min-w-0 flex-1 text-[14px] font-semibold text-ink">{fc("CardTypesTitle")}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton icon="common/x" iconSize={14} label={t("Common", "Close")} />
            </Dialog.Close>
          </div>

          <div className="flex min-h-0 flex-1">
            {selected ? (
              <>
                <CardTypeSidebar
                  drafts={drafts}
                  selectedKey={selectedKey}
                  onSelect={setSelectedKey}
                  onCreate={createDraft}
                  onDelete={(key) => void removeDraft(key)}
                />
                <CardTypeDetails
                  draft={selected}
                  onRename={(name) => patchSelected((draft) => ({ ...draft, name, dirty: true }))}
                  onPatchField={(fieldId, patch) => patchSelected((draft) => patchField(draft, fieldId, patch))}
                  onMoveField={(fieldId, delta) => patchSelected((draft) => moveField(draft, fieldId, delta))}
                  onRemoveField={(fieldId) => patchSelected((draft) => removeField(draft, fieldId))}
                  onAddField={() => patchSelected((draft) => addField(draft, fc("CardTypesNewFieldName")))}
                  onPatchLayout={(layoutId, patch) => patchSelected((draft) => patchLayout(draft, layoutId, patch))}
                  onRemoveLayout={(layoutId) => patchSelected((draft) => removeLayout(draft, layoutId))}
                  onAddLayout={() => patchSelected((draft) => addLayout(draft, fc("CardTypesNewCardName")))}
                />
              </>
            ) : (
              <div className="grid h-full w-full place-items-center text-ink-3">{fc("StudyLoading")}</div>
            )}
          </div>

          <div className="flex items-center border-t border-line-soft px-5 py-3">
            <InfoTip label={fc("CardTypesSaveNoteLabel")}>{fc("CardTypesSaveNote")}</InfoTip>
            <div className="flex-1" />
            <div className="flex items-center gap-2">
              <Button variant="ghost" className="h-[34px] px-4" onClick={() => void requestClose()}>
                {t("Common", "Cancel")}
              </Button>
              <Button className="h-[34px] px-[18px]" disabled={!canSave || saving} onClick={() => void save()}>
                {fc("Save")}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
