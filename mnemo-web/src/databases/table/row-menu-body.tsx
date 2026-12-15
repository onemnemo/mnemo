/**
 * One row menu shared by all rows of a view. A menu per row sets state as each row mounts and slows
 * scrolling.
 */

import type { ComponentProps, SyntheticEvent } from "react"

const rowAt = (event: SyntheticEvent) =>
  event.target instanceof Element ? (event.target.closest("[data-row-id]")?.getAttribute("data-row-id") ?? null) : null

// The menu trigger handlers only run on a row. Elsewhere the event reaches whatever is around the view.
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
