import type { TranslateFn } from "@/i18n/types"
import { toast } from "@/stores/toast"

import { useOverviewStore } from "./store"
import { findTileElement } from "./tile/find-tile"
import { findWidget } from "./widgets/registry"

/** The Undo toasts still on screen, so they can be taken down when their offer stops being valid. */
const pending = new Set<string>()

useOverviewStore.subscribe((state, previous) => {
  if (state.undoEpoch === previous.undoEpoch) return
  for (const id of pending) toast.dismiss(id)
  pending.clear()
})

/** Says what just happened and offers one Undo, which goes away with the edit session. */
export function offerUndo(t: TranslateFn, title: string, onUndo: () => void): void {
  const id = toast.info(title, {
    primary: { label: t("Common", "Undo"), onClick: onUndo },
    onDismissed: () => pending.delete(id),
  })
  pending.add(id)
}

/**
 * Removes a tile and offers to put it back. The toast is what speaks the removal, and focus moves
 * to a neighbouring tile, or to the add slot when none is left, since the tile that had it is gone.
 * A caller that keeps its own focus, the library, says so.
 */
export function removeWithUndo(t: TranslateFn, instanceId: string, options: { moveFocus?: boolean } = {}): void {
  const store = useOverviewStore.getState()
  const index = store.draft.findIndex((widget) => widget.instanceId === instanceId)
  if (index < 0) return
  const removed = store.draft[index]
  const neighbour = store.draft[index + 1] ?? store.draft[index - 1]
  const epoch = store.undoEpoch

  store.removeWidget(instanceId)

  const registration = findWidget(removed.widgetId)
  const name = registration ? t(registration.manifest.ns, registration.manifest.displayNameKey ?? "Title") : removed.widgetId
  offerUndo(t, t("Overview", "WidgetRemovedFormat", { 0: name }), () =>
    useOverviewStore.getState().restoreWidget(removed, index, epoch),
  )

  if (!store.isEditMode || options.moveFocus === false) return
  requestAnimationFrame(() => {
    const target = neighbour && findTileElement(neighbour.instanceId)
    ;(target ?? document.querySelector<HTMLElement>("[data-add-slot]"))?.focus()
  })
}
