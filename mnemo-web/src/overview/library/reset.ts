import type { TranslateFn } from "@/i18n/types"
import { dialog } from "@/stores/dialog"

import { offerUndo } from "../removal"
import { useOverviewStore } from "../store"
import { findTileElement } from "../tile/find-tile"

// The offer lasts only for the edit session. Done ends it.
export async function resetWithUndo(t: TranslateFn): Promise<void> {
  const confirmed = await dialog.confirm({
    title: t("Overview", "ResetConfirmTitle"),
    message: t("Overview", "ResetConfirmBody"),
    confirmLabel: t("Overview", "ResetConfirm"),
    cancelLabel: t("Common", "Cancel"),
    initialFocus: "cancel",
  })
  if (!confirmed) return

  const before = useOverviewStore.getState()
  if (!before.isEditMode) return
  const previous = structuredClone(before.draft)
  before.resetLayout()

  const after = useOverviewStore.getState()
  // The store declines a reset it cannot seed. The epoch stays unchanged.
  if (after.undoEpoch === before.undoEpoch) return

  after.closeLibrary()
  // The library's trigger is gone. Focus moves to the first tile.
  const first = after.draft[0]
  if (first) requestAnimationFrame(() => findTileElement(first.instanceId)?.focus())
  const epoch = after.undoEpoch
  offerUndo(t, t("Overview", "LayoutResetToast"), () => useOverviewStore.getState().restoreLayout(previous, epoch))
}
