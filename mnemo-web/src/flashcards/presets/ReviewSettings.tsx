import { useEffect, useRef, useState } from "react"
import { Dialog } from "radix-ui"

import { describeError } from "@/api/error-copy"
import { onDirtyCheck } from "@/app/shutdown"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { NESTED_MODAL_CLASS } from "@/components/ui/nested-modal"
import { useT } from "@/i18n/useT"
import { escapeHandler } from "@/lib/composing"
import { cn } from "@/lib/utils"
import { DIALOG_XL_STYLE } from "@/components/ui/dialog-size"
import { useFocusReturn } from "@/lib/return-focus"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"

import { useDiscardGuard } from "../useDiscardGuard"
import {
  assignDeckPreset,
  createPreset,
  deletePreset,
  updatePreset,
  useDeckPresetQuery,
  usePresetsQuery,
  useRefreshAfterPresetWrite,
} from "./api"
import { PresetDetails } from "./components/PresetDetails"
import { PresetSidebar } from "./components/PresetSidebar"
import {
  canSave as canSaveDrafts,
  differs,
  draftFromPreset,
  formatSteps,
  isDirty as hasUnsavedChanges,
  newDraft,
  parseSteps,
  restoreDefaults,
  toSaveDto,
  uniqueName,
  type PresetDraft,
} from "./presets"
import type { ReviewSettingsTarget } from "./store"

export function ReviewSettings({
  target,
  onClose,
}: {
  target: ReviewSettingsTarget
  onClose: () => void
}) {
  const t = useT()
  const focusReturn = useFocusReturn()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  const presets = usePresetsQuery(true)
  const deck = useDeckPresetQuery(target.deckId)
  const refresh = useRefreshAfterPresetWrite()

  const [drafts, setDrafts] = useState<PresetDraft[]>([])
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [renamingKey, setRenamingKey] = useState<string | null>(null)
  const [stepsText, setStepsText] = useState("")
  const [originalPresetId, setOriginalPresetId] = useState<string | null>(null)
  // The deck's preset once Save is pressed. Selecting a row never changes it.
  const [assignedKey, setAssignedKey] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const selected = drafts.find((draft) => draft.key === selectedKey) ?? null
  const stepsInvalid = parseSteps(stepsText) === null

  // Waits for the deck's preset. Otherwise it opens on Standard and then jumps.
  const hydrated = useRef(false)
  const presetList = presets.data
  const deckPresetId = target.deckId === null ? null : deck.data?.presetId
  useEffect(() => {
    if (hydrated.current || !presetList) return
    if (target.deckId !== null && deckPresetId === undefined) return
    hydrated.current = true

    const built = presetList.map(draftFromPreset)
    const initial =
      built.find((draft) => draft.key === deckPresetId) ??
      built.find((draft) => draft.isStandard) ??
      built[0] ??
      null

    setDrafts(built)
    setOriginalPresetId(deckPresetId ?? null)
    setAssignedKey(deckPresetId ?? null)
    setSelectedKey(initial?.key ?? null)
    setStepsText(initial ? formatSteps(initial.learningSteps) : "")
  }, [presetList, deckPresetId, target.deckId])

  // Fails fast or the placeholder stays up forever. Key on the error because fc changes each render.
  const loadError = presets.isError ? presets.error : deck.isError ? deck.error : null
  useEffect(() => {
    if (!loadError) return
    toast.warning(t("Flashcards", "ReviewSettingsLoadErrorTitle"), { description: describeError(t, loadError) })
    onClose()
  }, [loadError, onClose, t])

  // Read through a ref so the listener is not re-registered on every edit.
  const latest = useRef({ drafts, deckId: target.deckId, assignedKey, originalPresetId })
  latest.current = { drafts, deckId: target.deckId, assignedKey, originalPresetId }
  useEffect(() => onDirtyCheck(() => hasUnsavedChanges(latest.current)), [])

  const patchSelected = (patch: Partial<PresetDraft>) => {
    if (saving) return
    setDrafts((current) =>
      current.map((draft) => {
        if (draft.key !== selectedKey) return draft
        // A control reporting its current value is not an edit. Otherwise Save would offer nothing.
        const changed = Object.entries(patch).some(([key, value]) =>
          differs(draft[key as keyof PresetDraft], value),
        )
        return changed ? { ...draft, ...patch, dirty: true } : draft
      }),
    )
  }

  const selectPreset = (key: string) => {
    if (key === selectedKey) return
    const next = drafts.find((draft) => draft.key === key)
    if (!next) return
    setSelectedKey(key)
    setRenamingKey(null)
    setStepsText(formatSteps(next.learningSteps))
  }

  const changeStepsText = (next: string) => {
    if (saving) return
    setStepsText(next)
    const parsed = parseSteps(next)
    // Only a readable list reaches the draft. Unreadable text locks Save.
    if (parsed) patchSelected({ learningSteps: parsed })
  }

  const createDraft = () => {
    if (saving) return
    const name = uniqueName(fc("ReviewSettingsNewPreset"), drafts.map((draft) => draft.name))
    const draft = newDraft(`new:${crypto.randomUUID()}`, name)
    setDrafts((current) => [...current, draft])
    setSelectedKey(draft.key)
    setStepsText(formatSteps(draft.learningSteps))
    // Opens rename straight away like the desktop does.
    setRenamingKey(draft.key)
  }

  const commitRename = (key: string, name: string) => {
    const trimmed = name.trim()
    setRenamingKey(null)
    if (saving || !trimmed) return
    setDrafts((current) =>
      current.map((draft) =>
        draft.key === key && draft.name !== trimmed ? { ...draft, name: trimmed, dirty: true } : draft,
      ),
    )
  }

  const removeDraft = async (key: string) => {
    const draft = drafts.find((item) => item.key === key)
    if (saving || !draft) return

    const dropLocally = () => {
      if (key === assignedKey) setAssignedKey(originalPresetId)
      setDrafts((current) => {
        const index = current.findIndex((item) => item.key === key)
        const next = current.filter((item) => item.key !== key)
        if (key === selectedKey) {
          const fallback = next[Math.min(index, next.length - 1)] ?? null
          setSelectedKey(fallback?.key ?? null)
          setStepsText(fallback ? formatSteps(fallback.learningSteps) : "")
        }
        return next
      })
    }

    // Never persisted. There is nothing to confirm with the server.
    if (!draft.serverId) {
      dropLocally()
      return
    }

    const confirmed = await dialog.confirm({
      title: fc("ReviewSettingsDeleteConfirmTitle"),
      message: fc("ReviewSettingsDeleteConfirmMessage", { 0: draft.name }),
      confirmLabel: fc("ReviewSettingsDelete"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
    })
    if (!confirmed) return

    try {
      await deletePreset(draft.serverId)
    } catch (error) {
      // The server refuses a preset decks still use. The row stays with its count.
      toast.warning(fc("ReviewSettingsDeleteBlockedTitle"), {
        description: describeError(t, error, { preset_in_use: fc("ReviewSettingsDeleteBlockedMessage") }),
      })
      return
    }

    dropLocally()
    await refresh()
  }

  const canSave = canSaveDrafts({
    drafts,
    stepsValid: !stepsInvalid,
    deckId: target.deckId,
    assignedKey,
    originalPresetId,
  })
  const requestClose = useDiscardGuard({
    isDirty: () => hasUnsavedChanges({ drafts, deckId: target.deckId, assignedKey, originalPresetId }),
    onClose,
    confirmation: {
      title: fc("ReviewSettingsDiscardTitle"),
      message: fc("ReviewSettingsDiscardMessage"),
      confirmLabel: fc("ReviewSettingsDiscardConfirm"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
    },
  })

  const save = async () => {
    if (!canSave || saving) return
    setSaving(true)
    try {
      // A new preset gets its real id here. The binding must look it up.
      const savedIds = new Map<string, string>()
      for (const draft of drafts.filter((item) => item.dirty)) {
        const saved = draft.serverId
          ? await updatePreset(draft.serverId, toSaveDto(draft))
          : await createPreset(toSaveDto(draft))
        savedIds.set(draft.key, saved.id)
        // Marked clean as each saves. A retry never creates a saved preset twice.
        setDrafts((current) =>
          current.map((item) =>
            item.key === draft.key ? { ...item, serverId: saved.id, dirty: false } : item,
          ),
        )
      }

      if (target.deckId && assignedKey) {
        const boundId =
          savedIds.get(assignedKey) ?? drafts.find((item) => item.key === assignedKey)?.serverId
        if (boundId && boundId !== originalPresetId) {
          await assignDeckPreset(target.deckId, boundId)
          setOriginalPresetId(boundId)
        }
      }

      onClose()
    } catch (error) {
      // Stays open after a failed save so the edits are kept.
      toast.warning(fc("ReviewSettingsSaveErrorTitle"), {
        description: describeError(t, error),
      })
    } finally {
      setSaving(false)
      // Refreshed on both paths. The loop is not a transaction and a partial save leaves rows stale.
      await refresh()
    }
  }

  return (
    <Dialog.Root open onOpenChange={(next) => { if (!next) void requestClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className={cn("fixed inset-0 bg-scrim", NESTED_MODAL_CLASS)} />
        <Dialog.Content
          {...focusReturn}
          aria-describedby={undefined}
          onEscapeKeyDown={escapeHandler((event) => {
            // Radix hears Escape on the document. The dialog declines it while renaming.
            if (document.activeElement?.closest("[data-inline-editor]")) event.preventDefault()
          })}
          style={DIALOG_XL_STYLE}
          className={cn(
            "fixed left-1/2 top-1/2 flex max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-dialog border border-line-soft bg-canvas shadow-pop focus:outline-none",
            NESTED_MODAL_CLASS,
          )}
        >
          <div className="flex items-start gap-3.5 border-b border-line-soft px-5 py-3.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <Dialog.Title className="text-[14px] font-semibold text-ink">{fc("ReviewSettingsTitle")}</Dialog.Title>
              {target.deckName ? <div className="truncate text-[12px] text-ink-3">{target.deckName}</div> : null}
            </div>
            <Dialog.Close asChild>
              <IconButton icon="common/x" iconSize={14} label={t("Common", "Close")} />
            </Dialog.Close>
          </div>

          <div className="flex min-h-0 flex-1">
            {selected ? (
              <>
                <PresetSidebar
                  drafts={drafts}
                  selectedKey={selectedKey}
                  renamingKey={renamingKey}
                  inUseKey={target.deckId ? assignedKey : null}
                  useFor={target.deckId ? { deckName: target.deckName, onUse: setAssignedKey } : null}
                  onSelect={selectPreset}
                  onBeginRename={setRenamingKey}
                  onCommitRename={commitRename}
                  onCancelRename={() => setRenamingKey(null)}
                  onCreate={createDraft}
                  onDelete={(key) => void removeDraft(key)}
                />
                <PresetDetails
                  draft={selected}
                  stepsText={stepsText}
                  stepsInvalid={stepsInvalid}
                  onPatch={patchSelected}
                  onStepsTextChange={changeStepsText}
                />
              </>
            ) : (
              <div className="grid h-full w-full place-items-center text-ink-3">{fc("StudyLoading")}</div>
            )}
          </div>

          <div className="flex items-center border-t border-line-soft px-5 py-3">
            <Button
              variant="ghost"
              className="h-[34px] px-0 text-[12.5px]"
              disabled={!selected || saving}
              onClick={() => {
                if (!selected || saving) return
                setDrafts((current) =>
                  current.map((draft) => (draft.key === selected.key ? restoreDefaults(draft) : draft)),
                )
                setStepsText(formatSteps(restoreDefaults(selected).learningSteps))
              }}
            >
              {fc("ReviewSettingsRestoreDefaults")}
            </Button>

            <div className="flex-1" />

            <div className="flex items-center gap-2">
              <Button variant="ghost" className="h-[34px] px-4" onClick={() => void requestClose()}>
                {t("Common", "Cancel")}
              </Button>
              <Button
                className="h-[34px] px-[18px]"
                disabled={!canSave || saving}
                onClick={() => void save()}
              >
                {fc("Save")}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
