import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { RefObject } from "react"

import { dropRoots } from "@/components/transfer/folder-walk"

import { overZone } from "./drop-zone"
import { importDropped } from "./transfer"
import type { Box } from "./tree/geometry"
import type { LibraryFilter, LibraryFolder } from "./types"

// A still pointer repeats dragover about every 350 ms.
const HIDE_AFTER_MS = 400
const CHIP_GAP = { x: 12, y: 8 }

export interface TreeFileDrag {
  count: number
  // Null imports at the top level.
  folderId: string | null
  box: Box | null
  overZone: boolean
}

// An image dragged out of a page also carries a file. Only a file manager sends files alone.
function carriesOnlyFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types
  return types !== undefined && types.includes("Files") && !types.includes("text/html")
}

function same(a: TreeFileDrag | null, b: TreeFileDrag): boolean {
  return (
    a !== null &&
    a.count === b.count &&
    a.folderId === b.folderId &&
    a.overZone === b.overZone &&
    a.box?.top === b.box?.top &&
    a.box?.height === b.box?.height
  )
}

export function useTreeFileDrop({
  areaRef,
  folders,
  filter,
  folderBox,
}: {
  areaRef: RefObject<HTMLElement | null> | undefined
  folders: readonly LibraryFolder[]
  filter: LibraryFilter
  folderBox: (folderId: string) => Box | null
}): { files: TreeFileDrag | null; chipRef: RefObject<HTMLDivElement | null> } {
  const [files, setFiles] = useState<TreeFileDrag | null>(null)
  const chipRef = useRef<HTMLDivElement>(null)
  const pointer = useRef({ x: 0, y: 0 })
  const latest = useRef({ folders, filter, folderBox })
  useLayoutEffect(() => {
    latest.current = { folders, filter, folderBox }
  })

  const placeChip = () => {
    if (!chipRef.current) return
    const { x, y } = pointer.current
    chipRef.current.style.transform = `translate3d(${x + CHIP_GAP.x}px, ${y + CHIP_GAP.y}px, 0)`
  }
  useLayoutEffect(placeChip)

  useEffect(() => {
    const area = areaRef?.current
    if (!area) return
    let timer = 0

    const folderAt = (target: EventTarget | null): LibraryFolder | null => {
      const row = target instanceof Element ? target.closest<HTMLElement>("[data-tree-key]") : null
      return latest.current.folders.find((folder) => folder.id === row?.dataset.rowFolder) ?? null
    }
    const end = () => {
      window.clearTimeout(timer)
      setFiles(null)
    }
    const onDragOver = (event: DragEvent) => {
      if (!carriesOnlyFiles(event)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer!.dropEffect = "copy"
      pointer.current = { x: event.clientX, y: event.clientY }
      placeChip()
      const folder = folderAt(event.target)
      const next: TreeFileDrag = {
        count: Array.from(event.dataTransfer!.items).filter((item) => item.kind === "file").length,
        folderId: folder?.id ?? null,
        box: folder ? latest.current.folderBox(folder.id) : null,
        overZone: overZone("import", pointer.current),
      }
      setFiles((current) => (same(current, next) ? current : next))
      window.clearTimeout(timer)
      timer = window.setTimeout(end, HIDE_AFTER_MS)
    }
    const onDragLeave = (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node) || !area.contains(event.relatedTarget)) end()
    }
    const onDrop = (event: DragEvent) => {
      if (!carriesOnlyFiles(event)) return
      event.preventDefault()
      event.stopPropagation()
      end()
      const { folders: all, filter: shown } = latest.current
      importDropped(dropRoots(event.dataTransfer!), folderAt(event.target), all, shown)
    }

    area.addEventListener("dragover", onDragOver)
    area.addEventListener("dragleave", onDragLeave)
    area.addEventListener("drop", onDrop)
    return () => {
      end()
      area.removeEventListener("dragover", onDragOver)
      area.removeEventListener("dragleave", onDragLeave)
      area.removeEventListener("drop", onDrop)
    }
  }, [areaRef])

  return { files, chipRef }
}
