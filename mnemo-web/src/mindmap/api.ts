import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"

import { apiFetch, apiFetchExpecting, apiSend } from "@/api/client"
import { invalidateLibrary } from "@/library/keys"
import type { TrashActionDto } from "@/trash/types"

import { applyDelta, type MindmapDocumentOrder, type MindmapRestoreDelta } from "./model/delta"
import type {
  MindmapDocument,
  MindmapDocumentSummary,
  MindmapLibraryEntry,
  StyleTemplate,
} from "./model/document"
import type { MindmapOp } from "./model/ops"

export const mindmapKey = ["mindmap"] as const
export const mindmapLibraryKey = [...mindmapKey, "library"] as const
export const mindmapListKey = [...mindmapKey, "list"] as const
export const mindmapTemplatesKey = [...mindmapKey, "templates"] as const

export const mapKey = (id: string) => [...mindmapKey, "map", id] as const
const MAP_STALE_MS = 5 * 60_000

export interface MindmapOpsResult {
  revision: number
  /** This can differ from the sent revision when a batch was rebased onto a newer one. */
  baseRevision: number
  createdIds: Record<string, string>
  deletedCount: number
  undo: MindmapRestoreDelta | null
  redo: MindmapRestoreDelta | null
  order: MindmapDocumentOrder | null
}

export interface MindmapRestoreResult {
  revision: number
  baseRevision: number
  order: MindmapDocumentOrder | null
}

export interface MindmapEditError {
  code: "rev_conflict" | "not_found" | "would_cycle" | "bad_content_type" | "validation_error"
  message: string
  revision: number
  failedOpIndex: number | null
  contendedIds: string[] | null
  suggestions: string[] | null
}

/** Both refusals make the caller refetch. The edit was painted first. */
export type EditOutcome =
  | { status: "applied"; result: MindmapOpsResult }
  | { status: "conflict"; error: MindmapEditError }
  | { status: "rejected"; error: MindmapEditError }

export function fetchMindmap(id: string): Promise<MindmapDocument> {
  return apiFetch<MindmapDocument>(`/mindmaps/${encodeURIComponent(id)}`)
}

export function fetchMindmapLibrary(): Promise<MindmapLibraryEntry[]> {
  return apiFetch<MindmapLibraryEntry[]>("/mindmaps/library")
}

export function fetchMindmapList(): Promise<MindmapDocumentSummary[]> {
  return apiFetch<MindmapDocumentSummary[]>("/mindmaps")
}

export interface MindmapTemplates {
  defaultId: string
  templates: StyleTemplate[]
  builtInIds: string[]
}

export function fetchMindmapTemplates(): Promise<MindmapTemplates> {
  return apiFetch<MindmapTemplates>("/mindmaps/templates")
}

export interface MindmapCaptureInfo {
  /** The server omits default values. An unstyled branch arrives as an empty object. */
  availableLevels?: number
}

export function fetchMindmapCaptureInfo(mapId: string, rootId: string): Promise<MindmapCaptureInfo> {
  return apiFetch<MindmapCaptureInfo>(
    `/mindmaps/${encodeURIComponent(mapId)}/style-capture/${encodeURIComponent(rootId)}`,
  )
}

export function saveMindmapTemplate(
  mapId: string,
  body: { rootId: string; name: string; levels: number },
): Promise<StyleTemplate> {
  return apiFetch<StyleTemplate>(`/mindmaps/${encodeURIComponent(mapId)}/style-capture`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

export function deleteMindmapTemplate(id: string): Promise<void> {
  return apiSend(`/mindmaps/templates/${encodeURIComponent(id)}`, { method: "DELETE" })
}

/** Throws only on a transport failure. Protocol refusals come back as values. */
export async function applyMindmapOps(
  id: string,
  expectedRevision: number,
  ops: MindmapOp[],
): Promise<EditOutcome> {
  const { status, data } = await apiFetchExpecting<MindmapOpsResult | MindmapEditError>(
    `/mindmaps/${encodeURIComponent(id)}/ops`,
    [400, 404, 409],
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedRevision, ops }),
    },
  )

  if (status === 200) {
    return { status: "applied", result: data as MindmapOpsResult }
  }
  return {
    status: status === 409 ? "conflict" : "rejected",
    error: data as MindmapEditError,
  }
}

/** Sizes come from the client because only it can measure a node's text width. */
export async function arrangeMindmap(
  id: string,
  expectedRevision: number,
  sizes: Record<string, [number, number]>,
  algorithm?: string,
): Promise<EditOutcome> {
  const { status, data } = await apiFetchExpecting<MindmapOpsResult | MindmapEditError>(
    `/mindmaps/${encodeURIComponent(id)}/arrange`,
    [400, 404, 409],
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedRevision, algorithm, sizes }),
    },
  )

  if (status === 200) {
    return { status: "applied", result: data as MindmapOpsResult }
  }
  return {
    status: status === 409 ? "conflict" : "rejected",
    error: data as MindmapEditError,
  }
}

export interface ArrangeCount {
  revision: number
  moves: number
}

/** Null when the map moved past `expectedRevision` or is gone. */
export async function countArrange(
  id: string,
  expectedRevision: number,
  sizes: Record<string, [number, number]>,
  signal?: AbortSignal,
): Promise<ArrangeCount | null> {
  const { status, data } = await apiFetchExpecting<ArrangeCount | MindmapEditError>(
    `/mindmaps/${encodeURIComponent(id)}/arrange`,
    [400, 404, 409],
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedRevision, sizes, dryRun: true }),
      signal,
    },
  )
  if (status !== 200) return null
  const count = data as Partial<ArrangeCount>
  return { revision: count.revision ?? expectedRevision, moves: count.moves ?? 0 }
}

/** Any refusal other than a stale revision comes back as rejected rather than thrown. */
export async function restoreMindmap(
  id: string,
  expectedRevision: number,
  delta: MindmapRestoreDelta,
): Promise<
  | { status: "applied"; result: MindmapRestoreResult }
  | { status: "conflict"; error: MindmapEditError }
  | { status: "rejected"; error: MindmapEditError }
> {
  const { status, data } = await apiFetchExpecting<MindmapRestoreResult | MindmapEditError>(
    `/mindmaps/${encodeURIComponent(id)}/restore`,
    [400, 404, 409],
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedRevision, delta }),
    },
  )

  if (status === 200) {
    return { status: "applied", result: data as MindmapRestoreResult }
  }
  return { status: status === 409 ? "conflict" : "rejected", error: data as MindmapEditError }
}

export function createMindmap(body: {
  title?: string
  layoutAlgorithm?: string
  templateId?: string
  folderId?: string | null
}): Promise<MindmapDocument> {
  return apiFetch<MindmapDocument>("/mindmaps", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

/** Answers like an edit batch. The same cache fold applies. */
export function renameMindmap(id: string, title: string): Promise<MindmapOpsResult> {
  return apiFetch<MindmapOpsResult>(`/mindmaps/${encodeURIComponent(id)}/title`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  })
}

export function duplicateMindmap(id: string, title?: string): Promise<MindmapDocument> {
  return apiFetch<MindmapDocument>(`/mindmaps/${encodeURIComponent(id)}/duplicate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  })
}

/** Moves the map to the trash rather than deleting it outright. */
export function deleteMindmap(id: string): Promise<TrashActionDto> {
  return apiFetch<TrashActionDto>(`/mindmaps/${encodeURIComponent(id)}`, { method: "DELETE" })
}

/** Returns false when the caller must refetch. A delta on another revision renders but is wrong. */
export function foldEditIntoCache(client: QueryClient, id: string, result: MindmapOpsResult): boolean {
  if (!result.redo || !result.order) {
    return false
  }
  return foldInto(client, id, result.redo, result.baseRevision, result.revision, result.order)
}

export function foldRestoreIntoCache(
  client: QueryClient,
  id: string,
  delta: MindmapRestoreDelta,
  result: MindmapRestoreResult,
): boolean {
  return foldInto(client, id, delta, result.baseRevision, result.revision, result.order)
}

export function foldNoticeIntoCache(
  client: QueryClient,
  id: string,
  redo: MindmapRestoreDelta,
  baseRevision: number,
  revision: number,
  order: MindmapDocumentOrder,
): boolean {
  return foldInto(client, id, redo, baseRevision, revision, order)
}

function foldInto(
  client: QueryClient,
  id: string,
  delta: MindmapRestoreDelta,
  baseRevision: number,
  revision: number,
  order: MindmapDocumentOrder | null,
): boolean {
  const current = client.getQueryData<MindmapDocument>(mapKey(id))
  if (!current || current.revision !== baseRevision) {
    return false
  }

  client.setQueryData<MindmapDocument>(mapKey(id), {
    ...applyDelta(current, delta, revision, order ?? undefined),
    modifiedAt: new Date().toISOString(),
  })
  return true
}

export function useMindmapLibrary() {
  return useQuery({ queryKey: mindmapLibraryKey, queryFn: fetchMindmapLibrary })
}

export function useMindmapListQuery() {
  return useQuery({ queryKey: mindmapListKey, queryFn: fetchMindmapList })
}

/** Not retried on a 4xx. A map draws with theme defaults while templates load. */
export function useMindmapTemplates() {
  return useQuery({
    queryKey: mindmapTemplatesKey,
    queryFn: fetchMindmapTemplates,
    staleTime: Infinity,
    retry: (count, error) => count < 1 && !isClientError(error),
  })
}

function isClientError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 500
  )
}

/** Not cached because an older answer could offer a level the document no longer styles. */
export function useMindmapCaptureInfo(mapId: string, rootId: string | null) {
  return useQuery({
    queryKey: [...mindmapKey, "capture", mapId, rootId ?? ""] as const,
    queryFn: () => fetchMindmapCaptureInfo(mapId, rootId!),
    enabled: rootId != null,
    gcTime: 0,
  })
}

/** Refetched rather than patched because the server names the template. */
export function useSaveMindmapTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ mapId, ...body }: { mapId: string; rootId: string; name: string; levels: number }) =>
      saveMindmapTemplate(mapId, body),
    onSuccess: () => void client.invalidateQueries({ queryKey: mindmapTemplatesKey }),
  })
}

export function useDeleteMindmapTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: deleteMindmapTemplate,
    // Maps keep the deleted id. The cascade falls back to the document template.
    onSuccess: () => void client.invalidateQueries({ queryKey: mindmapTemplatesKey }),
  })
}

export function mindmapQueryOptions(id: string | null) {
  return queryOptions({
    queryKey: mapKey(id ?? ""),
    queryFn: () => fetchMindmap(id!),
    enabled: id != null,
    // Edits fold into this cache or invalidate it, so a remount within this time can skip the read.
    staleTime: MAP_STALE_MS,
    retry: (_count: number, error: Error) => !("status" in error && error.status === 404),
  })
}

export function useMindmap(id: string | null) {
  return useQuery(mindmapQueryOptions(id))
}

function invalidateMaps(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: mindmapKey })
  invalidateLibrary(client)
}

export function useCreateMindmap() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: createMindmap,
    // Every caller reports the failure itself.
    meta: { silentError: true },
    onSuccess: (document) => {
      client.setQueryData(mapKey(document.id), document)
      invalidateMaps(client)
    },
  })
}

export function useRenameMindmap() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => renameMindmap(id, title),
    onSuccess: (result, { id }) => {
      if (!foldEditIntoCache(client, id, result)) {
        void client.invalidateQueries({ queryKey: mapKey(id) })
      }
      void client.invalidateQueries({ queryKey: mindmapLibraryKey })
      invalidateLibrary(client)
      void client.invalidateQueries({ queryKey: mindmapListKey })
    },
  })
}

export function useDuplicateMindmap({ silentError = false }: { silentError?: boolean } = {}) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title?: string }) => duplicateMindmap(id, title),
    meta: silentError ? { silentError: true } : undefined,
    onSuccess: () => {
      invalidateMaps(client)
    },
  })
}

export function setMindmapFavourite(id: string, isFavorite: boolean): Promise<void> {
  return apiSend(`/mindmaps/${encodeURIComponent(id)}/favorite`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ isFavorite }),
  })
}

// The list is patched first so the star answers at once.
export function useSetMapFavourite() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, isFavorite }: { id: string; isFavorite: boolean }) => setMindmapFavourite(id, isFavorite),
    onMutate: async ({ id, isFavorite }) => {
      await client.cancelQueries({ queryKey: mindmapListKey })
      client.setQueryData<MindmapDocumentSummary[]>(mindmapListKey, (list) =>
        list?.map((map) => (map.id === id ? { ...map, isFavorite } : map)),
      )
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: mindmapListKey })
      void client.invalidateQueries({ queryKey: mindmapLibraryKey })
    },
  })
}

export function useMapFavourite(id: string): { favourite: boolean; toggle: () => void } {
  const list = useMindmapListQuery()
  const set = useSetMapFavourite()
  const favourite = list.data?.some((map) => map.id === id && map.isFavorite) ?? false
  return { favourite, toggle: () => set.mutate({ id, isFavorite: !favourite }) }
}

export function useDeleteMindmap() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: deleteMindmap,
    onSuccess: (_action, id) => {
      client.removeQueries({ queryKey: mapKey(id) })
      invalidateMaps(client)
    },
  })
}

