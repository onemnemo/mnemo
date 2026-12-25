import { useEffect, useMemo, useRef, useState } from "react"
import { Dialog } from "radix-ui"

import { ApiError } from "@/api/client"
import { describeError } from "@/api/error-copy"
import { onDirtyCheck } from "@/app/shutdown"
import { DIALOG_WIDTH_CLASS } from "@/components/ui/dialog-size"
import { useT } from "@/i18n/useT"
import { escapeHandler } from "@/lib/composing"
import { usePageCover } from "@/lib/modal"
import { useFocusReturn } from "@/lib/return-focus"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"

import { useDecksQuery, useFoldersQuery } from "../api"
import { uploadCardAsset } from "../editor/assets"
import { EditorFooter } from "../editor/components/EditorFooter"
import { TagEditor } from "../editor/components/TagEditor"
import { deckOptions } from "../editor/deck-options"
import { draftFromUpload, type DraftAttachment } from "../editor/draft"
import { MAX_ATTACHMENTS_PER_SIDE } from "../editor/editor-state"
import type { CardEditorTarget } from "../editor/store"
import { removalMessage } from "../occlusion/editor/chrome/removal"
import { OcclusionLayout } from "../occlusion/editor/chrome/OcclusionLayout"
import { useDiscardGuard } from "../useDiscardGuard"
import { clearSyncConflict, saveFact, useCardTypesQuery, useFactForCardQuery, useRefreshAfterFactWrite } from "./api"
import { CardCount } from "./components/CardCount"
import { FactEditorHeader } from "./components/FactEditorHeader"
import { FieldEditor } from "./components/FieldEditor"
import {
  cardLoss,
  canSaveFact,
  draftFromFact,
  emptyDraft,
  factDraftIsDirty,
  resolveDraftDeck,
  restoreOcclusion,
  retypeDraft,
  snapshotFactDraft,
  stashOcclusion,
  toSaveFact,
  type FactDraft,
  type OcclusionStash,
} from "./fact-draft"
import { cardTypeName, displayNames, localizeCardType } from "../cardtypes/builtin-names"
import { optionalFieldIds, typeIcon, waitingFields, type FieldWaiting } from "./fact-fields"
import { CLOZE_GENERATOR, OCCLUSION_GENERATOR } from "./generation"
import { OCCLUSION_IMAGE_FIELD, OCCLUSION_MASKS_FIELD, parseOcclusion, serializeOcclusion } from "./occlusion"

const DEFAULT_TYPE_ID = "basic"

export function FactEditor({ target, onClose }: { target: CardEditorTarget; onClose: () => void }) {
  const t = useT()
  const focusReturn = useFocusReturn()
  usePageCover(true)
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  const isEditMode = target.kind === "edit"
  const decks = useDecksQuery()
  const folders = useFoldersQuery()
  const types = useCardTypesQuery()
  const fact = useFactForCardQuery(isEditMode ? target.cardId : null)
  const refresh = useRefreshAfterFactWrite()

  const [draft, setDraft] = useState<FactDraft>(() => emptyDraft(target.deckId, DEFAULT_TYPE_ID))
  const [sessionAdded, setSessionAdded] = useState(0)
  const [saving, setSaving] = useState(false)
  // A counter so each request can repeat.
  const [focusFirst, setFocusFirst] = useState(0)
  // An edit form waits for the material and type list so the wrong layout does not flash.
  const [hydratedOnce, setHydratedOnce] = useState(!isEditMode)

  // Hydrates once. A background refetch must not overwrite typed text.
  const loaded = fact.data
  const hydrated = useRef<string | null>(null)
  const [conflicts, setConflicts] = useState<Record<string, string>>({})
  const baseline = useRef(snapshotFactDraft(emptyDraft(target.deckId, DEFAULT_TYPE_ID)))
  useEffect(() => {
    if (!loaded || hydrated.current === loaded.id) return
    hydrated.current = loaded.id
    const next = draftFromFact(loaded)
    setDraft(next)
    // The marks belong to the values the draft starts from. Marks added by a later sync show when the editor
    // opens again. This keeps them off text they were not about.
    setConflicts(loaded.syncConflicts ?? {})
    setHydratedOnce(true)
    baseline.current = snapshotFactDraft(next)
  }, [loaded])

  // Shows the reason first. Closing alone looks like the click did nothing.
  const loadFailedTitle = fc("CardEditorLoadErrorMessage")
  const warnedLoadFailure = useRef(false)
  useEffect(() => {
    // A filled form can hold typed text. It stays open and saving reports the problem.
    if (!fact.isError || hydratedOnce) return
    if (!warnedLoadFailure.current) toast.warning(loadFailedTitle)
    warnedLoadFailure.current = true
    onClose()
  }, [fact.isError, hydratedOnce, onClose, loadFailedTitle])

  const latestDraft = useRef(draft)
  latestDraft.current = draft
  useEffect(
    () => onDirtyCheck(() => factDraftIsDirty(baseline.current, snapshotFactDraft(latestDraft.current))),
    [],
  )

  const options = useMemo(() => deckOptions(decks.data ?? [], folders.data ?? []), [decks.data, folders.data])
  const deckId = resolveDraftDeck(draft.deckId, options.map((option) => option.id), target.deckId)
  const typeList = useMemo(() => (types.data ?? []).map((summary) => summary.type), [types.data])
  const type = typeList.find((candidate) => candidate.id === draft.typeId)

  // The type list loads after the first paint. The draft moves to a real type once it can.
  useEffect(() => {
    if (isEditMode || typeList.length === 0) return
    setDraft((current) =>
      typeList.some((candidate) => candidate.id === current.typeId)
        ? current
        : { ...current, typeId: typeList[0].id },
    )
  }, [isEditMode, typeList])

  // Bumped when the draft is replaced. An older upload must not end up in the new draft.
  const draftGeneration = useRef(0)
  const stash = useRef<OcclusionStash | null>(null)

  const setValue = (fieldId: string, value: string) =>
    setDraft((current) => ({ ...current, values: { ...current.values, [fieldId]: value } }))

  // Fields whose text two devices changed at once. Keeping the shown text clears the mark at once. Taking the
  // other text puts it in the field and the server clears the mark when that is saved. Closing without saving
  // keeps both versions.
  const settleConflict = (fieldId: string, choice: "other" | "keep") => {
    const other = conflicts[fieldId]
    if (other === undefined || !loaded) return
    setConflicts(({ [fieldId]: _settled, ...rest }) => rest)
    if (choice === "other") {
      setValue(fieldId, other)
      return
    }
    clearSyncConflict(loaded.id, fieldId).then(refresh, (error: unknown) => {
      // Already gone. Another device or a sync settled it in the meantime.
      if (error instanceof ApiError && error.status === 404) return refresh()
      setConflicts((current) => ({ ...current, [fieldId]: other }))
      toast.warning(fc("CardEditorSaveErrorTitle"), { description: describeError(t, error) })
    })
  }

  const attachFiles = async (fieldId: string, files: File[]) => {
    // Trimmed up front so no file uploads without room. The cap is enforced again in the updater.
    const room = MAX_ATTACHMENTS_PER_SIDE - (draft.media[fieldId]?.length ?? 0)
    // Read once per batch so later uploads do not adopt a newer generation.
    const generation = draftGeneration.current
    for (const file of files.slice(0, Math.max(0, room))) {
      try {
        const asset = await uploadCardAsset(file)
        if (generation !== draftGeneration.current) return
        setDraft((current) => {
          const existing: DraftAttachment[] = current.media[fieldId] ?? []
          if (existing.length >= MAX_ATTACHMENTS_PER_SIDE) return current
          // The side is a placeholder because the server sets it per card.
          const next = [...existing, draftFromUpload(asset, "front")]
          return { ...current, media: { ...current.media, [fieldId]: next } }
        })
      } catch {
        // A rejected upload is skipped silently. The desktop does the same.
      }
    }
  }

  const uploadingImage = useRef(false)
  const setImage = async (file: File) => {
    // A second pick would race the first upload and orphan one asset.
    if (uploadingImage.current) return
    // Masks are fractions of the picture. A new picture clears them.
    const current = latestDraft.current
    const masks = parseOcclusion(current.values[OCCLUSION_MASKS_FIELD] ?? "").masks.length
    const replacing = masks > 0 && (current.media[OCCLUSION_IMAGE_FIELD]?.length ?? 0) > 0
    if (
      replacing &&
      !(await dialog.confirm({
        title: fc("OcclusionReplaceImageTitle"),
        message: fc("OcclusionReplaceImageMessage", { 0: masks }),
        confirmLabel: fc("OcclusionReplaceImageConfirm"),
        cancelLabel: t("Common", "Cancel"),
        destructive: true,
      }))
    )
      return
    uploadingImage.current = true
    const generation = draftGeneration.current
    try {
      const asset = await uploadCardAsset(file)
      if (generation !== draftGeneration.current) return
      setDraft((latest) => ({
        ...latest,
        values: replacing
          ? {
              ...latest.values,
              [OCCLUSION_MASKS_FIELD]: serializeOcclusion({ ...parseOcclusion(latest.values[OCCLUSION_MASKS_FIELD] ?? ""), masks: [] }),
            }
          : latest.values,
        media: { ...latest.media, [OCCLUSION_IMAGE_FIELD]: [draftFromUpload(asset, "front")] },
      }))
    } catch (error) {
      toast.warning(fc("OcclusionImageErrorTitle"), { description: describeError(t, error) })
    } finally {
      uploadingImage.current = false
    }
  }

  const removeAttachment = (fieldId: string, key: string) =>
    setDraft((current) => ({
      ...current,
      media: {
        ...current.media,
        [fieldId]: (current.media[fieldId] ?? []).filter((attachment) => attachment.key !== key),
      },
    }))

  // Field ids belong to their type. Changing type moves the material to the new fields.
  const changeType = (typeId: string) => {
    const next = typeList.find((candidate) => candidate.id === typeId)
    if (!next) return
    const current = latestDraft.current
    const previous = typeList.find((candidate) => candidate.id === current.typeId)
    if (previous?.generator === OCCLUSION_GENERATOR && previous.id !== next.id) stash.current = stashOcclusion(current)
    let moved = retypeDraft(current, previous, next)
    if (stash.current?.typeId === next.id) moved = restoreOcclusion(moved, stash.current)
    setDraft(moved)
  }

  const canSave = canSaveFact(type, draft)

  // Compares generated keys. This can overcount trashed cards and miss restored ones.
  const loss = useMemo(() => cardLoss(loaded, typeList, type, draft), [loaded, typeList, type, draft])

  const confirmCardLoss = async (): Promise<boolean> => {
    if (loss.removed.length === 0) return true

    const retyped = draft.typeId !== loaded?.typeId
    // Cancel has focus so Enter does not remove cards.
    const byMask = type?.generator === OCCLUSION_GENERATOR && !retyped
    return dialog.confirm({
      title: fc(retyped ? "CardTypeChangeTitle" : "CardEditorCardLossTitle"),
      message: byMask
        ? removalMessage(t, loss.removed, loss.kept)
        : fc(retyped ? "CardTypeChangeMessage" : "CardEditorCardLossMessage", { 0: loss.removed.length }),
      confirmLabel: fc(retyped ? "CardTypeChangeConfirm" : "CardEditorCardLossConfirm"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
      ...(byMask ? { initialFocus: "cancel" as const } : {}),
    })
  }

  const save = async () => {
    // An upload landing after the send would change the form.
    if (!canSave || saving || uploadingImage.current) return
    if (!(await confirmCardLoss())) return
    // The form goes inert while saving and drops focus. A failed save hands it back.
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const sent = latestDraft.current
    setSaving(true)
    try {
      await saveFact(toSaveFact(isEditMode ? (loaded?.id ?? null) : null, { ...sent, deckId }))
      refresh()
    } catch (error) {
      // The dialog stays open so nothing typed is lost. The desktop does the same.
      toast.warning(fc("CardEditorSaveErrorTitle"), {
        description: describeError(t, error),
      })
      window.setTimeout(() => focused?.isConnected && focused.focus(), 0)
      return
    } finally {
      setSaving(false)
    }

    if (isEditMode) {
      onClose()
      return
    }

    draftGeneration.current += 1
    stash.current = null
    setSessionAdded((count) => count + 1)
    setDraft((current) => ({ ...current, values: {}, media: {} }))
    baseline.current = snapshotFactDraft({ ...sent, values: {}, media: {} })
    setFocusFirst((signal) => signal + 1)
  }

  const discardGuard = useDiscardGuard({
    isDirty: () => factDraftIsDirty(baseline.current, snapshotFactDraft(draft)),
    onClose,
    confirmation: {
      title: fc("CardEditorDiscardTitle"),
      message: fc("CardEditorDiscardMessage"),
      confirmLabel: fc("CardEditorDiscardConfirm"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
    },
  })

  // A save in flight finishes regardless. Closing now would look like a discard.
  const requestClose = () => (saving ? Promise.resolve() : discardGuard())

  const sourceFieldId = type ? (type.generateFrom || type.sortFieldId) : ""

  // Retyping a saved occlusion fact drops its image and masks. The trash cannot restore them.
  const savedOcclusion =
    isEditMode && typeList.find((candidate) => candidate.id === loaded?.typeId)?.generator === OCCLUSION_GENERATOR

  const header = {
    title: fc(isEditMode ? "CardEditorTitleEdit" : "CardEditorTitleNew"),
    deckId,
    deckOptions: options,
    onDeck: (next: string) => setDraft((current) => ({ ...current, deckId: next })),
    typeId: draft.typeId,
    typeChoices: typeList.map((candidate) => ({ value: candidate.id, label: cardTypeName(t, candidate.id, candidate.name, candidate.isBuiltIn), icon: typeIcon(candidate) })),
    onType: changeType,
    typeLockedReason: savedOcclusion ? fc("CardTypeLockedOcclusion") : undefined,
  }

  if (!hydratedOnce || (isEditMode && typeList.length === 0)) return null

  const occlusion = type?.generator === OCCLUSION_GENERATOR ? type : null
  const shownType = type ? localizeCardType(t, type) : undefined
  const optional = type ? optionalFieldIds(type) : new Set<string>()
  const names = type ? displayNames(t, type) : null
  const waiting =
    type && names
      ? waitingFields(type, draft, (field, layout) =>
          fc("FactWaitingFormat", { 0: names.field(field), 1: names.layout(layout) }),
        )
      : new Map<string, FieldWaiting>()

  return (
    <Dialog.Root open onOpenChange={(next) => { if (!next) void requestClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim" />
        {occlusion ? (
          <OcclusionLayout
            header={header}
            type={occlusion}
            draft={{ ...draft, deckId }}
            loss={loss}
            isEditMode={isEditMode}
            sessionAdded={sessionAdded}
            canSave={canSave}
            saving={saving}
            onValue={setValue}
            onTags={(tags) => setDraft((current) => ({ ...current, tags }))}
            onImage={(file) => void setImage(file)}
            onSave={() => void save()}
            onClose={() => void requestClose()}
          />
        ) : (
          <>
            <Dialog.Content
              aria-describedby={undefined}
              onCloseAutoFocus={focusReturn.onCloseAutoFocus}
              onOpenAutoFocus={(event) => {
                focusReturn.onOpenAutoFocus(event)
                event.preventDefault()
                setFocusFirst((signal) => signal + 1)
              }}
              onEscapeKeyDown={escapeHandler((event) => {
                // Radix catches Escape on the document in capture. Preventing the dismiss lets the field's own handler run.
                if (document.activeElement?.closest("[data-inline-editor]")) event.preventDefault()
              })}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                  event.preventDefault()
                  void save()
                }
              }}
              className={`fixed left-1/2 top-1/2 z-50 flex h-[min(560px,86vh)] ${DIALOG_WIDTH_CLASS.lg} -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-dialog border border-line-soft bg-canvas shadow-pop focus:outline-none`}
            >
              <div className="contents" inert={saving}>
                <FactEditorHeader {...header} />
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-5 pt-1 pb-3" inert={saving}>
                {(shownType?.fields ?? []).map((field, index) => (
                  <FieldEditor
                    key={field.id}
                    field={field}
                    value={draft.values[field.id] ?? ""}
                    isCloze={type?.generator === CLOZE_GENERATOR && field.id === sourceFieldId}
                    focusSignal={index === 0 ? focusFirst : undefined}
                    primary={index === 0}
                    waiting={waiting.get(field.id)}
                    optional={optional.has(field.id)}
                    attachments={draft.media[field.id] ?? []}
                    conflict={conflicts[field.id]}
                    onConflict={(choice) => settleConflict(field.id, choice)}
                    onChange={(value) => setValue(field.id, value)}
                    onAttachFiles={(fieldId, files) => void attachFiles(fieldId, files)}
                    onRemoveAttachment={removeAttachment}
                  />
                ))}

                <TagEditor tags={draft.tags} onChange={(tags) => setDraft((current) => ({ ...current, tags }))} />
              </div>

              <EditorFooter
                isEditMode={isEditMode}
                sessionAdded={sessionAdded}
                canSave={canSave}
                saving={saving}
                leading={<CardCount type={type} draft={draft} />}
                onClose={() => void requestClose()}
                onSave={() => void save()}
              />
            </Dialog.Content>
          </>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  )
}
