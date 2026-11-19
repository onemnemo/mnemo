import type { TranslateFn } from "@/i18n/types"
import { dialog } from "@/stores/dialog"

import { offerUndo } from "../removal"
import { useOverviewStore } from "../store"
import { findTileElement } from "../tile/find-tile"

/**
 * Asks first, then puts the starter board back and offers one Undo that returns the board exactly
 * as it was. Both live in the edit session only, like every other edit: Done ends the offer.
 */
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
  // The store declines a reset it cannot seed, and says nothing was reset by leaving the epoch alone.
  if (after.undoEpoch === before.undoEpoch) return

  after.closeLibrary()
  // The library's trigger is gone, so focus goes to the first tile of the new board.
  const first = after.draft[0]
  if (first) requestAnimationFrame(() => findTileElement(first.instanceId)?.focus())
  const epoch = after.undoEpoch
  offerUndo(t, t("Overview", "LayoutResetToast"), () => useOverviewStore.getState().restoreLayout(previous, epoch))
}
