import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import type {
  CreateDatabaseDto,
  CreateDatabaseRowDto,
  DatabaseCreatedDto,
  DatabaseDto,
  DatabaseRowDto,
  MoveDatabaseRowDto,
  SetDatabaseCellsDto,
} from "@/api/types"
import { invalidateLibrary } from "@/library/keys"
import { invalidateNote, invalidateNoteLibrary } from "@/notes/api"

import { decodeCell, encodeCell, type CellValue } from "./model/cell"

// Query keys for one database and what hangs off it. A write invalidates the database's whole key, so
// its record, its row list and every cached row refetch together.
export const databasesKey = ["databases"] as const
export const databaseKey = (id: string) => [...databasesKey, "database", id] as const
export const databaseRowsKey = (id: string) => [...databaseKey(id), "rows"] as const
export const databaseRowKey = (id: string, noteId: string) => [...databaseKey(id), "row", noteId] as const

/** `ref` and `raw` cells are read only. */
export type WritableCell = Exclude<CellValue, { kind: "raw" | "ref" }>

export interface DatabaseRow {
  noteId: string
  /** Empty for an unnamed row. The screen shows a placeholder. */
  title: string
  emoji: string | null
  createdAt: string | null
  modifiedAt: string | null
  sortKey: string
  /** By property id. A cell this build cannot read is `raw` and read only. */
  values: Readonly<Record<string, CellValue>>
  /** The row's note is in the trash. The cells are kept and return with it. */
  held: boolean
}

export function rowFromDto(dto: DatabaseRowDto): DatabaseRow {
  const values: Record<string, CellValue> = {}
  for (const [propertyId, json] of Object.entries(dto.values ?? {})) {
    values[propertyId] = decodeCell(json)
  }
  return {
    noteId: dto.noteId,
    title: dto.title,
    emoji: dto.emoji,
    createdAt: dto.createdAt,
    modifiedAt: dto.modifiedAt,
    sortKey: dto.sortKey,
    values,
    held: dto.held,
  }
}

/** Throws on `raw` and `ref` cells. This stops a cell from a newer build being sent back. */
export function cellsToWire(cells: Readonly<Record<string, WritableCell>>): Record<string, unknown> {
  const wire: Record<string, unknown> = {}
  for (const [propertyId, cell] of Object.entries(cells)) {
    if ((cell as CellValue).kind === "raw" || (cell as CellValue).kind === "ref") {
      throw new Error(`The cell for property ${propertyId} is read only.`)
    }
    wire[propertyId] = encodeCell(cell)
  }
  return wire
}

function put(body: unknown): RequestInit {
  return {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

function post(body: unknown): RequestInit {
  return { ...put(body), method: "POST" }
}

const path = (id: string) => `/databases/${encodeURIComponent(id)}`
const rowPath = (id: string, noteId: string) => `${path(id)}/rows/${encodeURIComponent(noteId)}`

// ---- Reads and writes outside React ---------------------------------------------------------------

export function fetchDatabase(id: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(path(id))
}

/** The host leaves out rows whose note is in the trash. */
export async function fetchDatabaseRows(id: string): Promise<DatabaseRow[]> {
  const rows = await apiFetch<DatabaseRowDto[]>(`${path(id)}/rows`)
  return rows.map(rowFromDto)
}

export async function fetchDatabaseRow(id: string, noteId: string): Promise<DatabaseRow> {
  return rowFromDto(await apiFetch<DatabaseRowDto>(rowPath(id, noteId)))
}

/**
 * Creates a database with one Table view, the Name property and no rows. A `page` database gets its own
 * note, and `title` and `folderId` apply to that note. An `inline` database needs `hostNoteId`. It is not
 * live until the editor adds its block to that note.
 *
 * A `page` database can go under `parentNoteId` instead and use that note's folder. The host returns 400
 * if this comes with `folderId` or `inline`. It returns 400 `unknown_note` if the parent is missing or
 * trashed. It returns 403 `databases_sync_on` while sync is on.
 */
export function createDatabase(options: {
  placement: "inline" | "page"
  hostNoteId?: string
  folderId?: string
  title?: string
}): Promise<DatabaseCreatedDto> {
  const body: CreateDatabaseDto = {
    placement: options.placement,
    hostNoteId: options.hostNoteId ?? null,
    folderId: options.folderId ?? null,
    title: options.title ?? null,
  }
  return apiFetch<DatabaseCreatedDto>("/databases", post(body))
}

/** The row goes last without a neighbour. With `viewId` the neighbours are from that view. Other views get it last. */
export async function createDatabaseRow(
  id: string,
  options: { afterRowId?: string; beforeRowId?: string; cells?: Readonly<Record<string, WritableCell>> } = {},
): Promise<DatabaseRow> {
  const body: CreateDatabaseRowDto = {
    afterRowId: options.afterRowId ?? null,
    beforeRowId: options.beforeRowId ?? null,
    cells: options.cells ? cellsToWire(options.cells) : undefined,
  }
  return rowFromDto(await apiFetch<DatabaseRowDto>(`${path(id)}/rows`, post(body)))
}

/** Other cells are not changed. Also returns the old values of the changed cells. */
export async function setDatabaseCells(
  id: string,
  noteId: string,
  change: { set?: Readonly<Record<string, WritableCell>>; clear?: readonly string[] },
): Promise<DatabaseRow> {
  const body: SetDatabaseCellsDto = {
    set: change.set ? cellsToWire(change.set) : undefined,
    clear: change.clear ? [...change.clear] : undefined,
  }
  return rowFromDto(await apiFetch<DatabaseRowDto>(`${rowPath(id, noteId)}/cells`, put(body)))
}

/** Moves a row in one view. It goes after `afterRowId`, else before `beforeRowId`, else to the end. */
export async function moveDatabaseRow(
  id: string,
  noteId: string,
  place: { afterRowId?: string; beforeRowId?: string },
): Promise<DatabaseRow> {
  const body: MoveDatabaseRowDto = { afterRowId: place.afterRowId ?? null, beforeRowId: place.beforeRowId ?? null }
  return rowFromDto(await apiFetch<DatabaseRowDto>(`${rowPath(id, noteId)}/position`, put(body)))
}

/** Inline databases only. Rename the note for a page database. */
export function renameDatabase(id: string, title: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(`${path(id)}/title`, put({ title }))
}

/** Only database rows accept an empty title. */
export function setNoteTitle(noteId: string, title: string): Promise<void> {
  return apiSend(`/notes/${encodeURIComponent(noteId)}/title`, put({ title }))
}

// ---- Properties and options -----------------------------------------------------------------------

// A missing database or row is not retried. Other errors retry three times and then the screen shows a failure.
const retryUnlessMissing = (_count: number, error: ApiError) => error.status !== 404

export function databaseQueryOptions(id: string | undefined) {
  return queryOptions<DatabaseDto, ApiError>({
    queryKey: databaseKey(id ?? ""),
    queryFn: () => fetchDatabase(id!),
    enabled: Boolean(id),
    retry: retryUnlessMissing,
  })
}

export function useDatabaseQuery(id: string | undefined) {
  return useQuery(databaseQueryOptions(id))
}

export function databaseRowsQueryOptions(id: string | undefined) {
  return queryOptions<DatabaseRow[], ApiError>({
    queryKey: databaseRowsKey(id ?? ""),
    queryFn: () => fetchDatabaseRows(id!),
    enabled: Boolean(id),
    retry: retryUnlessMissing,
  })
}

export function useDatabaseRowsQuery(id: string | undefined) {
  return useQuery(databaseRowsQueryOptions(id))
}

export function databaseRowQueryOptions(id: string | undefined, noteId: string | undefined) {
  return queryOptions<DatabaseRow, ApiError>({
    queryKey: databaseRowKey(id ?? "", noteId ?? ""),
    queryFn: () => fetchDatabaseRow(id!, noteId!),
    enabled: Boolean(id && noteId),
    retry: retryUnlessMissing,
  })
}

export function useDatabaseRowQuery(id: string | undefined, noteId: string | undefined) {
  return useQuery(databaseRowQueryOptions(id, noteId))
}

// ---- Mutations ------------------------------------------------------------------------------------

export function invalidateDatabase(client: QueryClient, id: string): Promise<void> {
  return client.invalidateQueries({ queryKey: databaseKey(id) })
}

function useDatabaseMutation<TArgs extends { databaseId: string }, TResult = unknown>(
  mutationFn: (args: TArgs) => Promise<TResult>,
  options: { notes?: boolean; noteId?: (args: TArgs) => string } = {},
) {
  const client = useQueryClient()
  return useMutation<TResult, ApiError, TArgs>({
    mutationFn,
    onSuccess: async (_result, args) => {
      // A new or renamed row is also a note.
      if (options.notes) {
        invalidateLibrary(client)
        void invalidateNoteLibrary(client)
      }
      if (options.noteId) void invalidateNote(client, options.noteId(args))
      await invalidateDatabase(client, args.databaseId)
    },
  })
}

/** Makes a database. The library follows, since a page database is a note and its row is one too. */
export function useCreateDatabase() {
  const client = useQueryClient()
  return useMutation<DatabaseCreatedDto, ApiError, Parameters<typeof createDatabase>[0]>({
    mutationFn: createDatabase,
    onSuccess: async (created) => {
      invalidateLibrary(client)
      void invalidateNoteLibrary(client)
      await invalidateDatabase(client, created.database.id)
    },
  })
}

export function useCreateDatabaseRow() {
  return useDatabaseMutation(
    ({ databaseId, ...options }: { databaseId: string; afterRowId?: string; beforeRowId?: string; cells?: Record<string, WritableCell> }) =>
      createDatabaseRow(databaseId, options),
    { notes: true },
  )
}

export function useSetDatabaseCells() {
  return useDatabaseMutation(
    ({ databaseId, noteId, ...change }: { databaseId: string; noteId: string; set?: Record<string, WritableCell>; clear?: string[] }) =>
      setDatabaseCells(databaseId, noteId, change),
  )
}

export function useMoveDatabaseRow() {
  return useDatabaseMutation(
    ({ databaseId, noteId, ...place }: { databaseId: string; noteId: string; afterRowId?: string; beforeRowId?: string }) =>
      moveDatabaseRow(databaseId, noteId, place),
  )
}

export function useRenameDatabase() {
  return useDatabaseMutation(({ databaseId, title }: { databaseId: string; title: string }) => renameDatabase(databaseId, title))
}

/** Sets a row's title, the one cell that lives on the note. */
export function useSetRowTitle() {
  return useDatabaseMutation(
    ({ noteId, title }: { databaseId: string; noteId: string; title: string }) => setNoteTitle(noteId, title),
    { notes: true, noteId: (args) => args.noteId },
  )
}
