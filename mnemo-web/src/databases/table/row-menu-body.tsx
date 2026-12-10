/**
 * The element holding a view's rows, as the one trigger of its row menu. A menu per row sets state
 * as each row mounts, which a scrolling view pays for.
 */

import type { ComponentProps, SyntheticEvent } from "react"

const rowAt = (event: SyntheticEvent) =>
  event.target instanceof Element ? (event.target.closest("[data-row-id]")?.getAttribute("data-row-id") ?? null) : null

// The handlers are the menu trigger's. Off a row they are not run, so the press goes on to whatever is around the view.
export function RowMenuBody({ onRow, onContextMenu, onPointerDown, ...props }: ComponentProps<"div"> & { onRow: (rowId: string) => void }) {
  return (
    <div
      {...props}
      onContextMenu={(event) => {
        const rowId = rowAt(event)
        if (rowId === null) return
        onRow(rowId)
        onContextMenu?.(event)
      }}
      onPointerDown={(event) => {
        const rowId = rowAt(event)
        if (rowId === null) return
        // A long press opens the menu without a context menu event.
        if (event.pointerType !== "mouse") onRow(rowId)
        onPointerDown?.(event)
      }}
    />
  )
}
