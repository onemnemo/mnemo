import type { RefObject } from "react"

import { useT } from "@/i18n/useT"

import type { TreeDrag } from "@/library/useLibraryDrag"
import type { FolderRowModel, LibraryRow } from "../tree"
import { DeckRow } from "./DeckRow"
import { FolderRow } from "./FolderRow"
import { RETENTION_CELL } from "./rowLayout"

// Right-aligned over a 28px count, so a longer word runs out to the left.
const COUNT_HEADING = "flex w-7 justify-end whitespace-nowrap"

export function LibraryTree({
  rows,
  onOpenDeck,
  onToggleFolder,
  onImportFolder,
  onExportFolder,
  onDeleteFolder,
  drag,
  surfaceRef,
}: {
  rows: LibraryRow[]
  onOpenDeck: (id: string) => void
  onToggleFolder: (id: string) => void
  onImportFolder: (row: FolderRowModel) => void
  onExportFolder: (row: FolderRowModel) => void
  onDeleteFolder: (row: FolderRowModel) => void
  drag: TreeDrag
  surfaceRef: RefObject<HTMLDivElement | null>
}) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)

  return (
    <div ref={surfaceRef}>
      <div className="flex h-7 items-center gap-3 pr-2 pl-2.5 text-[11.5px] text-ink-3">
        <span className="flex-1" />
        <span className="flex items-center gap-4">
          <span className={COUNT_HEADING}>{fc("ColNew")}</span>
          <span className={COUNT_HEADING}>{fc("ColLearn")}</span>
          <span className={COUNT_HEADING}>{fc("ColDue")}</span>
        </span>
        <span className={RETENTION_CELL}>{fc("ColRetention")}</span>
        <span className="size-7 shrink-0" />
      </div>

      <div role="rowgroup">
        {rows.map((row) =>
          row.kind === "folder" ? (
            <FolderRow key={`folder:${row.id}`} row={row} onToggle={onToggleFolder} onImport={onImportFolder} onExport={onExportFolder} onDelete={onDeleteFolder} drag={drag} />
          ) : (
            <DeckRow key={`deck:${row.id}`} row={row} onOpen={onOpenDeck} drag={drag} />
          ),
        )}
      </div>
    </div>
  )
}
