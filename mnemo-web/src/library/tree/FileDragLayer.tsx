import type { RefObject } from "react"
import { createPortal } from "react-dom"

import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import type { TreeFileDrag } from "@/library/useTreeFileDrop"

import { DragChip, FolderHighlight } from "./DragChip"
import type { Box } from "./geometry"

// A long folder runs past the scroll area so its box is cut to what shows.
function visiblePart(box: Box, clip: Element | null): Box | null {
  if (!clip) return box
  const { top, bottom } = clip.getBoundingClientRect()
  const from = Math.max(box.top, top)
  const height = Math.min(box.top + box.height, bottom) - from
  return height > 0 ? { ...box, top: from, height } : null
}

export function FileDragLayer({
  files,
  chipRef,
  clipRef,
}: {
  files: TreeFileDrag | null
  chipRef: RefObject<HTMLDivElement | null>
  clipRef: RefObject<HTMLElement | null>
}) {
  const t = useT()
  if (!files) return null
  const box = files.box ? visiblePart(files.box, clipRef.current) : null

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[999]">
      {box ? <FolderHighlight box={box} /> : null}
      <DragChip
        chipRef={chipRef}
        icon="notes/page"
        label={tPlural(t, "Library", "Files", Math.max(files.count, 1))}
        small={files.overZone}
        iconClassName={files.overZone ? "text-accent-ink" : undefined}
      />
    </div>,
    document.body,
  )
}
