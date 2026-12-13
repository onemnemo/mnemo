import { useLayoutEffect } from "react"
import { createPortal } from "react-dom"

import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { KIND_ICON } from "@/library/types"
import type { TreeDrag } from "@/library/useLibraryDrag"

import { DragChip, FolderHighlight } from "./DragChip"

// Portalled to the body so the pane overflow clip cannot cut it off.
export function TreeDragLayer({ handle, target, ghostRef, placeGhost }: TreeDrag) {
  const t = useT()
  useLayoutEffect(() => {
    if (handle) placeGhost()
  })

  if (!handle) return null
  const count = handle.group?.length ?? 1
  const overTrash = target?.mode === "trash"

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[999]">
      {target?.highlight ? <FolderHighlight box={target.highlight} /> : null}

      {target?.line ? (
        <div className="absolute rounded-full bg-accent" style={target.line}>
          <span className="absolute -left-[3px] -top-0.5 size-1.5 rounded-full border-[1.5px] border-accent bg-frame" />
        </div>
      ) : null}

      <DragChip
        chipRef={ghostRef}
        icon={count > 1 ? "layers" : handle.kind === "folder" ? "common/folder" : KIND_ICON[handle.itemKind ?? "note"]}
        label={count > 1 ? tPlural(t, "Library", "Items", count) : handle.label}
        small={overTrash}
        iconClassName={overTrash ? "text-danger-ink" : undefined}
      />
    </div>,
    document.body,
  )
}
