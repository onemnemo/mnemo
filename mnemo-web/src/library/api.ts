import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import { readNoteSummary } from "@/notes/api"
import { metadataUpdateOf } from "@/notes/note-metadata"
import type { TrashActionDto } from "@/trash/types"

import { libraryKey } from "./keys"
import { effectiveParentId } from "./tree-model"
import type { QueryClient } from "@tanstack/react-query"
import type { LibraryFolder, LibraryItem } from "./types"

const foldersKey = [...libraryKey, "folders"] as const
const itemsKey = [...libraryKey, "items"] as const

function json(body: unknown, method = "POST"): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
}

export interface LibraryData {
  folders: LibraryFolder[]
  items: LibraryItem[]
  loading: boolean
  /** The tree could not be read. Distinct from an empty tree. */
  failed: boolean
  retry: () => void
}

export function useLibraryData(): LibraryData {
  const folders = useQuery<LibraryFolder[], ApiError>({
    queryKey: foldersKey,
    queryFn: () => apiFetch<LibraryFolder[]>("/library/folders"),
  })
  const items = useQuery<LibraryItem[], ApiError>({
    queryKey: itemsKey,
    queryFn: () => apiFetch<LibraryItem[]>("/library/items"),
  })
  return {
    folders: folders.data ?? EMPTY_FOLDERS,
    items: items.data ?? EMPTY_ITEMS,
    loading: folders.isPending || items.isPending,
    failed: folders.isError || items.isError,
    retry: () => {
      if (folders.isError) void folders.refetch()
      if (items.isError) void items.refetch()
    },
  }
}

const EMPTY_FOLDERS: LibraryFolder[] = []
const EMPTY_ITEMS: LibraryItem[] = []

/**
 * Everything a folder write can change. Each module keeps lists and folder queries of its own, so
 * refreshing only the shared tree leaves the notes, decks and maps pages showing the old shape.
 */
function refreshAfterFolderWrite(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: libraryKey })
  for (const queryKey of [["notes"], ["flashcards"], ["mindmap"]]) void client.invalidateQueries({ queryKey })
}

export function useCreateLibraryFolder() {
  const client = useQueryClient()
  return useMutation<LibraryFolder, ApiError, { name: string; parentId: string | null }>({
    mutationFn: (body) => apiFetch<LibraryFolder>("/library/folders", json(body)),
    onSuccess: () => refreshAfterFolderWrite(client),
  })
}

/** A folder update always names its parent: a missing parent moves the folder to the root. */
export interface FolderWrite {
  id: string
  name?: string
  parentId: string | null
  order?: number
}

export function writeFolder({ id, ...body }: FolderWrite): Promise<void> {
  return apiSend(`/library/folders/${id}`, json(body, "PUT"))
}

export function useDeleteLibraryFolder() {
  const client = useQueryClient()
  return useMutation<TrashActionDto, ApiError, string>({
    mutationFn: (id) => apiFetch<TrashActionDto>(`/library/folders/${id}`, { method: "DELETE" }),
    onSuccess: () => refreshAfterFolderWrite(client),
  })
}

export function useRenameLibraryFolder() {
  const client = useQueryClient()
  return useMutation<void, ApiError, { folder: LibraryFolder; name: string }>({
    mutationFn: ({ folder, name }) => {
      const cached = client.getQueryData<LibraryFolder[]>(foldersKey)
      const parentId = cached ? effectiveParentId(folder, new Set(cached.map((other) => other.id))) : folder.parentId
      return writeFolder({ id: folder.id, name, parentId })
    },
    onSuccess: () => refreshAfterFolderWrite(client),
  })
}

/** One item moved into a folder at a position. Maps keep no position, so they only change folder. */
export interface ItemMove {
  kind: LibraryItem["kind"]
  id: string
  folderId: string | null
  order: number
}

export async function writeItemMove(move: ItemMove): Promise<void> {
  if (move.kind === "deck") {
    await apiSend(`/decks/${move.id}/move`, json({ folderId: move.folderId, sortOrder: move.order }))
  } else if (move.kind === "map") {
    await apiSend(`/mindmaps/${encodeURIComponent(move.id)}/folder`, json({ folderId: move.folderId }, "PUT"))
  } else {
    const note = await readNoteSummary(move.id)
    if (!note) return
    const { id, ...body } = metadataUpdateOf(note, { folderId: move.folderId, order: move.order })
    await apiSend(`/notes/${id}/metadata`, json(body, "PUT"))
  }
}

export interface LibraryMovePlan {
  folderWrites: FolderWrite[]
  itemMoves: ItemMove[]
}

/**
 * One drag's worth of writes, in series and refetched once at the end. A partial refetch mid
 * batch would draw an order that never existed on the server.
 */
export function useApplyLibraryMove() {
  const client = useQueryClient()
  return useMutation<void, ApiError, LibraryMovePlan>({
    mutationFn: async ({ folderWrites, itemMoves }) => {
      for (const write of folderWrites) await writeFolder(write)
      for (const move of itemMoves) await writeItemMove(move)
    },
    onSettled: () => refreshAfterFolderWrite(client),
    meta: { silentError: true },
  })
}
