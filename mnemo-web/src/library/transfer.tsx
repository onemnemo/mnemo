import { lazy, Suspense } from "react"

import { useMindmapTransfer } from "@/mindmap/transfer/store"
import { useNoteTransfer } from "@/notes/transfer/store"
import { useTransfer } from "@/flashcards/transfer/store"

import { subtreeItemIds } from "./subtree"
import type { LibraryFolder, LibraryItem, LibraryKind } from "./types"

const NoteOverlay = lazy(() =>
  import("@/notes/transfer/NoteTransferOverlay").then((m) => ({ default: m.NoteTransferOverlay })),
)
const MindmapOverlay = lazy(() =>
  import("@/mindmap/transfer/MindmapTransferOverlay").then((m) => ({ default: m.MindmapTransferOverlay })),
)

/**
 * The note and mind map transfer dialogs, mounted once at the shell. The sidebar tree and its
 * Import row raise them from every page, so they can no longer live inside the page that used to
 * own them. Each loads only when its store holds a target.
 */
export function LibraryTransferOverlays() {
  const note = useNoteTransfer((state) => state.target)
  const map = useMindmapTransfer((state) => state.target)
  return (
    <>
      {note ? (
        <Suspense fallback={null}>
          <NoteOverlay />
        </Suspense>
      ) : null}
      {map ? (
        <Suspense fallback={null}>
          <MindmapOverlay />
        </Suspense>
      ) : null}
    </>
  )
}

/** The import dialog of the mode the sidebar is in. Home takes notes, whose dialog reads packages. */
export function openImport(mode: "home" | "notes" | "decks" | "maps"): void {
  if (mode === "decks") useTransfer.getState().open({ direction: "import", scope: null })
  else if (mode === "maps") useMindmapTransfer.getState().open({ direction: "import", scope: null })
  else useNoteTransfer.getState().open({ direction: "import", scope: null })
}

/** The folder's name with its parents in front, so the dialog says where the import lands. */
function folderPath(folder: LibraryFolder, folders: readonly LibraryFolder[]): string {
  const byId = new Map(folders.map((candidate) => [candidate.id, candidate]))
  const names: string[] = []
  const seen = new Set<string>()
  for (let at: LibraryFolder | undefined = folder; at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
    seen.add(at.id)
    names.unshift(at.name)
  }
  return names.join(" / ")
}

/** Opens the import dialog of one kind with the folder as the place its content lands. */
export function importIntoFolder(kind: LibraryKind, folder: LibraryFolder, folders: readonly LibraryFolder[]): void {
  const destination = { folderId: folder.id, label: folderPath(folder, folders) }
  if (kind === "deck") useTransfer.getState().open({ direction: "import", scope: null, destination })
  else if (kind === "map") useMindmapTransfer.getState().open({ direction: "import", scope: null, destination })
  else useNoteTransfer.getState().open({ direction: "import", scope: null, destination })
}

/** Opens the export dialog of one kind for everything of that kind under the folder, structure included. */
export function exportFolderOf(
  kind: LibraryKind,
  folder: LibraryFolder,
  folders: readonly LibraryFolder[],
  items: readonly LibraryItem[],
): void {
  const ids = subtreeItemIds(kind, folder.id, folders, items)
  const base = { label: folder.name, folderIds: [folder.id] }
  if (kind === "deck") useTransfer.getState().open({ direction: "export", scope: { ...base, deckIds: ids } })
  else if (kind === "map") useMindmapTransfer.getState().open({ direction: "export", scope: { ...base, mapIds: ids } })
  else useNoteTransfer.getState().open({ direction: "export", scope: { ...base, noteIds: ids } })
}
