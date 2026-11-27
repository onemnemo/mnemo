import { useLayoutEffect } from "react"
import { createPortal } from "react-dom"

import { AppIcon } from "@/components/icon/AppIcon"

import { KIND_ICON } from "@/library/types"
import type { TreeDrag } from "@/library/useLibraryDrag"

/**
 * Everything a tree drag paints over the page: the pill under the cursor, the
 * accent line where a row would land, and the block that lights up when a note
 * or folder would nest. Portalled to the body so the pane's own overflow clip
 * cannot cut it off, and inert so it never takes the pointer.
 */

export function TreeDragLayer({ handle, target, ghostRef, placeGhost }: TreeDrag) {
  useLayoutEffect(() => {
    if (handle) placeGhost()
  })

  if (!handle) return null

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[999]">
      {target?.highlight ? (
        <div
          className="absolute rounded-md border"
          style={{
            ...target.highlight,
            borderColor: "var(--accent)",
            background: "color-mix(in srgb, var(--accent) 16%, transparent)",
          }}
        />
      ) : null}

      {target?.line ? (
        <div className="absolute rounded-full" style={{ ...target.line, background: "var(--accent)" }} />
      ) : null}

      <div
        ref={ghostRef}
        className="absolute left-0 top-0 flex max-w-[240px] items-center gap-2 rounded-lg border border-line bg-surface-float px-3 py-1.5 shadow-pop"
      >
        <AppIcon
          name={handle.kind === "folder" ? "common/folder" : KIND_ICON[handle.itemKind ?? "note"]}
          size={13}
          className="shrink-0 text-ink-3"
        />
        <span className="min-w-0 truncate text-[12.5px] font-medium text-ink">{handle.label}</span>
      </div>
    </div>,
    document.body,
  )
}
