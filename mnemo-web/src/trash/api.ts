import { useCallback } from "react"
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"

import { apiFetch, apiFetchExpecting, type ApiError } from "@/api/client"
import { libraryKey } from "@/library/keys"
import { PartialRestoreError } from "@/trash/restore-error"
import type {
  TrashCountDto,
  TrashEmptyResultDto,
  TrashPageDto,
  TrashPurgeResultDto,
  TrashRestoreResponseDto,
} from "@/trash/types"

// A restore can write into any module so every change invalidates the whole key.
export const trashKey = ["trash"] as const
const countKey = [...trashKey, "count"] as const
const listKey = [...trashKey, "list"] as const

// Refreshing one list alone would leave other views stale after a restore.
const OWNER_KEYS = [["flashcards"], ["notes"], ["mindmap"], ["databases"], libraryKey] as const

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ""
}

export function fetchTrash(options: { cursor?: string; limit?: number; kind?: string; query?: string } = {}) {
  return apiFetch<TrashPageDto>(`/trash${query(options)}`)
}

export function fetchTrashCount() {
  return apiFetch<TrashCountDto>("/trash/count")
}

export function restoreEntries(entryIds: string[], destinationId?: string) {
  return apiFetch<TrashRestoreResponseDto>("/trash/restore", json({ entryIds, destinationId: destinationId ?? null }))
}

export async function restoreBatch(batchId: string) {
  // A delete of more than one host call's worth of rows (database rows go in chunks) joins its batch ids with commas.
  // Every id is tried, so one failed chunk does not leave the ones after it in Trash.
  let last: TrashRestoreResponseDto | undefined
  let failure: unknown
  let pendingCount = 0
  for (const id of batchId.split(",")) {
    try {
      last = await apiFetch<TrashRestoreResponseDto>(`/trash/batches/${encodeURIComponent(id)}/restore`, { method: "POST" })
      pendingCount += last.pendingCount
    } catch (error) {
      failure = error
    }
  }
  if (failure) throw last ? new PartialRestoreError() : failure
  return { ...last!, pendingCount }
}

// A 409 means another entry still holds content so it is not treated as an error.
export async function purgeEntry(entryId: string): Promise<TrashPurgeResultDto> {
  const { data } = await apiFetchExpecting<TrashPurgeResultDto>(`/trash/${encodeURIComponent(entryId)}`, [409], {
    method: "DELETE",
  })
  return data
}

export function resetUnfilteredTrashList(client: QueryClient) {
  return client.resetQueries({ queryKey: [...listKey, "", ""], exact: true })
}

export function emptyTrash() {
  return apiFetch<TrashEmptyResultDto>("/trash/empty", { method: "POST" })
}

// Pages use a cursor because the expiry sweep removes rows from the far end.
export function useTrashQuery(filters: { kind?: string; query?: string } = {}) {
  return useInfiniteQuery({
    queryKey: [...listKey, filters.kind ?? "", filters.query ?? ""],
    queryFn: ({ pageParam }: { pageParam: string | undefined }) => fetchTrash({ ...filters, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: TrashPageDto) => last.nextCursor ?? undefined,
  })
}

// Refetched on focus since expiry runs on the host and other windows can delete content.
export function useTrashCountQuery(enabled = true) {
  return useQuery<TrashCountDto, ApiError>({
    queryKey: countKey,
    queryFn: fetchTrashCount,
    enabled,
    refetchOnWindowFocus: true,
  })
}

export function invalidateTrash(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: trashKey })
  for (const key of OWNER_KEYS) void client.invalidateQueries({ queryKey: key })
}

// The callback is stable so it can sit in a memoized handler.
export function useTrashInvalidator() {
  const client = useQueryClient()
  return useCallback(() => invalidateTrash(client), [client])
}

export function useRestoreMutation() {
  const invalidate = useTrashInvalidator()
  return useMutation<TrashRestoreResponseDto, ApiError, { entryIds: string[]; destinationId?: string }>({
    mutationFn: ({ entryIds, destinationId }) => restoreEntries(entryIds, destinationId),
    onSuccess: invalidate,
  })
}

export function usePurgeMutation() {
  const invalidate = useTrashInvalidator()
  return useMutation<TrashPurgeResultDto, ApiError, string>({
    mutationFn: purgeEntry,
    onSuccess: invalidate,
  })
}

export function useEmptyTrashMutation() {
  const invalidate = useTrashInvalidator()
  return useMutation<TrashEmptyResultDto, ApiError, void>({
    mutationFn: emptyTrash,
    onSuccess: invalidate,
  })
}
