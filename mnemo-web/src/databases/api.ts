import { notifyManager, queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"

import { apiFetch, apiFetchResponse, apiSend, ApiError } from "@/api/client"
import type {
  AddDatabaseOptionDto,
  AddDatabasePropertyDto,
  AddDatabaseViewDto,
  AddViewFilterDto,
  AddViewSortDto,
  CreateDatabaseDto,
  CreateDatabaseRowDto,
  DatabaseCreatedDto,
  CellPreviousDto,
  DatabaseBatchResultDto,
  DatabaseDto,
  DatabaseRowDto,
  DatabaseRowPlacedDto,
  EditDatabaseOptionDto,
  DuplicateDatabasePropertyDto,
  EditDatabasePropertyDto,
  EditDatabaseViewDto,
  EditViewFilterDto,
  EditViewSortDto,
  MoveDatabaseOptionDto,
  MoveDatabaseRowDto,
  MoveDatabaseViewDto,
  MoveViewSortDto,
  NoteDto,
  RestoreRowPlaceDto,
  SetDatabaseCellsDto,
  SchemaRestoreChange,
  SchemaRestoreResultDto,
  TrashDatabaseRowsDto,
  TrashDatabaseRowsResultDto,
} from "@/api/types"
import { invalidateLibrary } from "@/library/keys"
import { invalidateNote, invalidateNoteLibrary, noteKey } from "@/notes/api"
import type { TrashActionDto } from "@/trash/types"

import { decodeCell, encodeCell, type CellValue } from "./model/cell"
import { decodeSchema, orderedViews } from "./model/schema"
import { copyViewOrder, fetchRowMerged, fetchRowsMerged, finishMove, isLaterStamp, startMove, writeRowToCaches, writeRowsToCaches, type RowAnswer } from "./rows-cache"
import { assertForwardWithinLimits, assertUndoRowsFit, batchToWire, type BatchRequest } from "./batch"
import { addPending, addPendingBatch, nextMutationId, settlePending } from "./rows-overlay"
import { clearHistory } from "./history"
import { followRowNotes, supersedeRowNote } from "./row-notes"
import { recordSchemaEdit } from "./history-schema"
import { databaseListKey, databasesKey } from "./list"

export { databaseListKey, databasesKey, fetchDatabases } from "./list"

// Schema and trash writes invalidate databaseKey. That refetches everything under it.
// Creating, editing and moving a row write the answer into the row caches instead.
export const databaseKey = (id: string) => [...databasesKey, "database", id] as const
export const databaseRowsKey = (id: string) => [...databaseKey(id), "rows"] as const
/** A row page sits under the rows key, so a write to the database refetches it with the rest. */
export const databaseRowsPageKey = (id: string, limit: number) => [...databaseRowsKey(id), "page", limit] as const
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
  /** When the row's cells last changed. Note edits are in `modifiedAt`. */
  updatedAt: string
  /** Used in views that have no entry in `orders`. */
  sortKey: string
  /** Sort key by view id. Only views the row was placed in have one. */
  orders: Readonly<Record<string, string>>
  /** By property id. A cell this build cannot read is `raw` and read only. */
  values: Readonly<Record<string, CellValue>>
  /** The row's note is in the trash. The cells are kept and return with it. */
  held: boolean
}

const NO_ORDERS: Readonly<Record<string, string>> = Object.freeze({})

export function keyIn(row: DatabaseRow, viewId: string | undefined): string {
  return (viewId === undefined ? undefined : row.orders[viewId]) ?? row.sortKey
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
    updatedAt: dto.updatedAt,
    sortKey: dto.sortKey,
    orders: dto.orders ?? NO_ORDERS,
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

/** Moves a database that no block shows to Trash. No entries if its page still shows it or it was always empty. */
export function trashDatabase(id: string): Promise<TrashActionDto> {
  return apiFetch<TrashActionDto>(`${path(id)}/trash`, { method: "POST" })
}

/** The caller must then add the copy to the note. Returns the copy's id. */
export async function duplicateDatabase(id: string, hostNoteId: string): Promise<string> {
  return (await apiFetch<{ id: string }>(`${path(id)}/duplicate`, post({ hostNoteId }))).id
}

/**
 * Trashes up to 1,000 rows in one action so one Undo restores them all. Rows that are already trashed or
 * no longer in the database are listed in `skipped`. With `expect`, rows whose cells or title differ are
 * kept and listed in `changed`. After a partial failure `action.failedCount` is set. Show the Undo toast
 * only if `action.entries.length > 0`.
 */
export function trashDatabaseRows(
  databaseId: string,
  noteIds: readonly string[],
  expect?: TrashDatabaseRowsDto["expect"],
): Promise<TrashDatabaseRowsResultDto> {
  const body: TrashDatabaseRowsDto = { noteIds: [...noteIds], ...(expect ? { expect } : {}) }
  return apiFetch<TrashDatabaseRowsResultDto>(`${path(databaseId)}/rows/trash`, post(body))
}

/**
 * Restores schema fields for undo or redo in one transaction. Changes that no longer apply are skipped
 * and listed.
 */
export function restoreDatabaseSchema(databaseId: string, changes: readonly SchemaRestoreChange[]): Promise<SchemaRestoreResultDto> {
  return apiFetch<SchemaRestoreResultDto>(`${path(databaseId)}/schema/restore`, post({ changes }))
}

/** The host leaves out rows whose note is in the trash. */
export async function fetchDatabaseRows(id: string): Promise<DatabaseRow[]> {
  const rows = await apiFetch<DatabaseRowDto[]>(`${path(id)}/rows`)
  return rows.map(rowFromDto)
}

/** `limit` must be 1 to 1,000 or the host returns 400 `invalid_limit`. `total` counts all rows. */
export async function fetchDatabaseRowsPage(id: string, limit: number): Promise<{ rows: DatabaseRow[]; total: number }> {
  const response = await apiFetchResponse(`${path(id)}/rows?limit=${limit}`)
  const header = response.headers.get("X-Total-Count")
  const total = header === null ? Number.NaN : Number(header)
  if (!Number.isFinite(total)) throw new Error("The host sent no usable X-Total-Count header.")

  const rows = ((await response.json()) as DatabaseRowDto[]).map(rowFromDto)
  return { rows, total }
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
  parentNoteId?: string
}): Promise<DatabaseCreatedDto> {
  const body: CreateDatabaseDto = {
    placement: options.placement,
    hostNoteId: options.hostNoteId ?? null,
    folderId: options.folderId ?? null,
    title: options.title ?? null,
    parentNoteId: options.parentNoteId,
  }
  return apiFetch<DatabaseCreatedDto>("/databases", post(body))
}

/** The row goes last without a neighbour. With `viewId` the neighbours are from that view. Other views get it last. */
export async function createDatabaseRow(
  id: string,
  options: {
    afterRowId?: string
    beforeRowId?: string
    viewId?: string
    cells?: Readonly<Record<string, WritableCell>>
    clear?: readonly string[]
  } = {},
): Promise<DatabaseRow> {
  const body: CreateDatabaseRowDto = {
    afterRowId: options.afterRowId ?? null,
    beforeRowId: options.beforeRowId ?? null,
    ...(options.viewId === undefined ? {} : { viewId: options.viewId }),
    cells: options.cells ? cellsToWire(options.cells) : undefined,
    ...(options.clear && options.clear.length > 0 ? { clear: [...options.clear] } : {}),
  }
  return rowFromDto(await apiFetch<DatabaseRowDto>(`${path(id)}/rows`, post(body)))
}

/**
 * Copies the row's title, emoji, body and cells into a new row right after it. The host returns 409
 * `database_row_held` for a trashed row.
 */
export async function duplicateDatabaseRow(id: string, noteId: string): Promise<DatabaseRow> {
  return rowFromDto(await apiFetch<DatabaseRowDto>(`${rowPath(id, noteId)}/duplicate`, { method: "POST" }))
}

/** The old value of a changed cell or title. `value` is null for an empty cell. Titles are in `title`. */
export interface CellPrevious {
  noteId: string
  /** "title" for the row's title. */
  propertyId: string
  value: CellValue | null
  title?: string
}

export function previousFromDto(dto: CellPreviousDto): CellPrevious {
  if (dto.propertyId === "title") return { noteId: dto.noteId, propertyId: "title", value: null, title: typeof dto.value === "string" ? dto.value : "" }
  return { noteId: dto.noteId, propertyId: dto.propertyId, value: dto.value === null || dto.value === undefined ? null : decodeCell(dto.value) }
}

/** Other cells are not changed. Also returns the old values of the changed cells. */
export async function setDatabaseCellsWithPrevious(
  id: string,
  noteId: string,
  change: { set?: Readonly<Record<string, WritableCell>>; clear?: readonly string[] },
): Promise<{ row: DatabaseRow; previous: CellPrevious[] }> {
  const body: SetDatabaseCellsDto = {
    set: change.set ? cellsToWire(change.set) : undefined,
    clear: change.clear ? [...change.clear] : undefined,
  }
  const dto = await apiFetch<DatabaseRowDto>(`${rowPath(id, noteId)}/cells`, put(body))
  return { row: rowFromDto(dto), previous: (dto.previous ?? []).map(previousFromDto) }
}

/** Bodies of requests already measured, to avoid serialising twice. */
const serialised = new WeakMap<BatchRequest, string>()

export interface BatchOutcome {
  /** Changed and created rows. Empty when `refetch` is set. */
  rows: DatabaseRow[]
  created: string[]
  previous: CellPrevious[]
  skipped: { noteId: string; propertyId: string; reason: DatabaseBatchResultDto["skipped"][number]["reason"] }[]
  database?: DatabaseDto
  /** Set when the answer cannot carry all changed rows. Read the rows list. */
  refetch: boolean
}

/**
 * Applies a batch in one transaction. Throws `BatchLimitError` before sending if the write is over a
 * limit. Guarded writes (undo and redo) skip these limits.
 */
export async function batchDatabaseCells(id: string, request: BatchRequest): Promise<BatchOutcome> {
  const json = serialised.get(request) ?? JSON.stringify(batchToWire(request))
  if (!request.guarded) assertForwardWithinLimits(request, json)
  const dto = await apiFetch<DatabaseBatchResultDto>(`${path(id)}/cells/batch`, { method: "POST", headers: { "Content-Type": "application/json" }, body: json })
  return {
    rows: dto.rows.map(rowFromDto),
    created: dto.created,
    previous: dto.previous.map(previousFromDto),
    skipped: dto.skipped,
    database: dto.database,
    refetch: dto.refetch === true,
  }
}

/** `previousKey` is null if the row had no key of its own in the view. */
export interface RowPlaced {
  readonly row: DatabaseRow
  readonly previousKey: string | null
}

function placedFromDto(dto: DatabaseRowPlacedDto): RowPlaced {
  return { row: rowFromDto(dto.row), previousKey: dto.previousKey }
}

/** Moves a row in one view. It goes after `afterRowId`, else before `beforeRowId`, else to the end. */
export async function moveDatabaseRow(
  id: string,
  noteId: string,
  viewId: string,
  place: { afterRowId?: string; beforeRowId?: string },
): Promise<RowPlaced> {
  const body: MoveDatabaseRowDto = { afterRowId: place.afterRowId ?? null, beforeRowId: place.beforeRowId ?? null, viewId }
  return placedFromDto(await apiFetch<DatabaseRowPlacedDto>(`${rowPath(id, noteId)}/position`, put(body)))
}

/**
 * Restores the row's key in a view. A null `set` removes the key. The host returns 409
 * `database_row_moved` if the current key is not `expect`.
 */
export async function restoreRowPlace(id: string, noteId: string, viewId: string, expect: string | null, set: string | null): Promise<RowPlaced> {
  const body: RestoreRowPlaceDto = { viewId, expect, set }
  return placedFromDto(await apiFetch<DatabaseRowPlacedDto>(`${rowPath(id, noteId)}/position/restore`, put(body)))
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

const propertyPath = (id: string, propertyId: string) => `${path(id)}/properties/${encodeURIComponent(propertyId)}`
const optionPath = (id: string, propertyId: string, optionId: string) =>
  `${propertyPath(id, propertyId)}/options/${encodeURIComponent(optionId)}`

/**
 * Adds the property at the end of the schema. With `viewId`, a view with a visible list also shows it,
 * after `afterPropertyId` or at the end. `atStart` puts it before the first column. Other views that had no
 * visible list get one without the new property. `options` are for select, multi and status types.
 */
export function addDatabaseProperty(id: string, request: AddDatabasePropertyDto): Promise<DatabaseDto> {
  const body: AddDatabasePropertyDto = {
    name: request.name,
    type: request.type,
    viewId: request.viewId ?? null,
    afterPropertyId: request.afterPropertyId ?? null,
    ...(request.atStart ? { atStart: true } : {}),
    options: request.options,
  }
  return apiFetch<DatabaseDto>(`${path(id)}/properties`, post(body))
}

/** Copies settings and values. The copy goes right after the original and is shown in one view only. */
export function duplicateDatabaseProperty(id: string, propertyId: string, request: DuplicateDatabasePropertyDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(`${path(id)}/properties/${encodeURIComponent(propertyId)}/duplicate`, post(request))
}

/** Only the named keys change. A type change keeps the config keys. */
export function editDatabaseProperty(id: string, propertyId: string, change: EditDatabasePropertyDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(propertyPath(id, propertyId), put({ set: change.set, clear: change.clear }))
}

/**
 * Permanently removes a property already marked deleted. It is removed from views and rows too, including
 * trashed rows. The host returns 409 `database_property_live` for a live property and 404 for a missing
 * one.
 */
export function deleteDatabaseProperty(id: string, propertyId: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(propertyPath(id, propertyId), { method: "DELETE" })
}

/** A status option needs a `group`. */
export function addDatabaseOption(id: string, propertyId: string, request: AddDatabaseOptionDto): Promise<DatabaseDto> {
  const body: AddDatabaseOptionDto = {
    name: request.name,
    color: request.color ?? null,
    group: request.group ?? null,
    afterOptionId: request.afterOptionId ?? null,
  }
  return apiFetch<DatabaseDto>(`${propertyPath(id, propertyId)}/options`, post(body))
}

export function editDatabaseOption(
  id: string,
  propertyId: string,
  optionId: string,
  change: EditDatabaseOptionDto,
): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(optionPath(id, propertyId, optionId), put({ set: change.set, clear: change.clear }))
}

/** Without `afterOptionId` the option moves to the start. */
export function moveDatabaseOption(
  id: string,
  propertyId: string,
  optionId: string,
  place: { afterOptionId?: string } = {},
): Promise<DatabaseDto> {
  const body: MoveDatabaseOptionDto = { afterOptionId: place.afterOptionId ?? null }
  return apiFetch<DatabaseDto>(`${optionPath(id, propertyId, optionId)}/position`, put(body))
}

// ---- Views, filters and sorts ---------------------------------------------------------------------

const viewPath = (id: string, viewId: string) => `${path(id)}/views/${encodeURIComponent(viewId)}`
const filterPath = (id: string, viewId: string, filterId: string) =>
  `${viewPath(id, viewId)}/filters/${encodeURIComponent(filterId)}`
const sortPath = (id: string, viewId: string, sortId: string) => `${viewPath(id, viewId)}/sorts/${encodeURIComponent(sortId)}`

const del: RequestInit = { method: "DELETE" }

/** Adds a view after the others. */
export function addDatabaseView(id: string, request: AddDatabaseViewDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(
    `${path(id)}/views`,
    post({ name: request.name, layout: request.layout, ...(request.orderFromViewId ? { orderFromViewId: request.orderFromViewId } : {}) }),
  )
}

/** `widths` is merged into the stored widths. `group` replaces the whole group. */
export function editDatabaseView(id: string, viewId: string, change: EditDatabaseViewDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(viewPath(id, viewId), put({ set: change.set, clear: change.clear }))
}

/** The host returns 409 `database_last_view` if no other view this build can show would remain. */
export function deleteDatabaseView(id: string, viewId: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(viewPath(id, viewId), del)
}

/** A null `afterViewId` moves the view first. */
export function moveDatabaseView(id: string, viewId: string, afterViewId: string | null): Promise<DatabaseDto> {
  const body: MoveDatabaseViewDto = { afterViewId }
  return apiFetch<DatabaseDto>(`${viewPath(id, viewId)}/position`, put(body))
}

/** Copies the filters and sorts too. The copy goes right after the original. */
export function duplicateDatabaseView(id: string, viewId: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(`${viewPath(id, viewId)}/duplicate`, post({}))
}

/** The new filter goes last. Leave `value` out for conditions that need none. */
export function addViewFilter(id: string, viewId: string, request: AddViewFilterDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(
    `${viewPath(id, viewId)}/filters`,
    post({ propertyId: request.propertyId, condition: request.condition, value: request.value }),
  )
}

/** `clear` can remove the value. */
export function editViewFilter(id: string, viewId: string, filterId: string, change: EditViewFilterDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(filterPath(id, viewId, filterId), put({ set: change.set, clear: change.clear }))
}

export function deleteViewFilter(id: string, viewId: string, filterId: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(filterPath(id, viewId, filterId), del)
}

/** The new sort goes last. */
export function addViewSort(id: string, viewId: string, request: AddViewSortDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(
    `${viewPath(id, viewId)}/sorts`,
    post({ propertyId: request.propertyId, direction: request.direction }),
  )
}

export function editViewSort(id: string, viewId: string, sortId: string, change: EditViewSortDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(sortPath(id, viewId, sortId), put({ set: change.set, clear: change.clear }))
}

/** Without `afterSortId` the sort moves to the start. */
export function moveViewSort(
  id: string,
  viewId: string,
  sortId: string,
  place: { afterSortId?: string } = {},
): Promise<DatabaseDto> {
  const body: MoveViewSortDto = { afterSortId: place.afterSortId ?? null }
  return apiFetch<DatabaseDto>(`${sortPath(id, viewId, sortId)}/position`, put(body))
}

export function deleteViewSort(id: string, viewId: string, sortId: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(sortPath(id, viewId, sortId), del)
}

// ---- Queries --------------------------------------------------------------------------------------

// A missing database or row is not retried. Other errors retry three times and then the screen shows a failure.
const retryUnlessMissing = (count: number, error: ApiError) => error.status !== 404 && count < 3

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
    queryFn: ({ client }) => fetchRowsMerged(client, id!, databaseRowsKey(id!), () => fetchDatabaseRows(id!)),
    enabled: Boolean(id),
    retry: retryUnlessMissing,
  })
}

/** The first rows of a database and its row count, which the block in a note draws. It is not the row list. */
export function databaseRowsPageQueryOptions(id: string, limit: number) {
  return queryOptions<{ rows: DatabaseRow[]; total: number }, ApiError>({
    queryKey: databaseRowsPageKey(id, limit),
    queryFn: () => fetchDatabaseRowsPage(id, limit),
    retry: retryUnlessMissing,
  })
}

export function useDatabaseRowsQuery(id: string | undefined) {
  return useQuery(databaseRowsQueryOptions(id))
}

export function databaseRowQueryOptions(id: string | undefined, noteId: string | undefined) {
  return queryOptions<DatabaseRow, ApiError>({
    queryKey: databaseRowKey(id ?? "", noteId ?? ""),
    queryFn: ({ client }) =>
      fetchRowMerged(client, id!, noteId!, databaseRowKey(id!, noteId!), () => fetchDatabaseRow(id!, noteId!)),
    enabled: Boolean(id && noteId),
    retry: retryUnlessMissing,
  })
}

// ---- Mutations ------------------------------------------------------------------------------------

export function invalidateDatabase(client: QueryClient, id: string): Promise<void> {
  return client.invalidateQueries({ queryKey: databaseKey(id) })
}

function useDatabaseMutation<TArgs extends { databaseId: string }, TResult = unknown>(
  mutationFn: (args: TArgs) => Promise<TResult>,
  options: { notes?: boolean; list?: boolean; noteId?: (args: TArgs) => string; recorded?: (result: TResult, args: TArgs) => void; silentError?: boolean } = {},
) {
  const client = useQueryClient()
  return useMutation<TResult, ApiError, TArgs>({
    mutationFn,
    meta: { silentError: options.silentError },
    onSuccess: async (result, args) => {
      options.recorded?.(result, args)
      // A new or renamed row is also a note.
      if (options.notes) {
        invalidateLibrary(client)
        void invalidateNoteLibrary(client)
      }
      if (options.noteId) void invalidateNote(client, options.noteId(args))
      if (options.list) void client.invalidateQueries({ queryKey: databaseListKey })
      await invalidateDatabase(client, args.databaseId)
    },
  })
}

/** Writes only the row's place in that view. */
export function writeMovedRow(client: QueryClient, databaseId: string, row: DatabaseRow, viewId: string): void {
  writeRow(client, databaseId, row, { viewId })
}

function writeRow(client: QueryClient, databaseId: string, row: DatabaseRow, kind: RowAnswer): void {
  writeRowToCaches(client, databaseId, row, { rows: databaseRowsKey(databaseId), row: databaseRowKey(databaseId, row.noteId) }, kind)
  // The block in a note reads a short page of rows under its own key, which no write here updates.
  void client.invalidateQueries({ queryKey: [...databaseRowsKey(databaseId), "page"] })
}

export function useCreateDatabaseRow() {
  const client = useQueryClient()
  return useMutation<
    DatabaseRow,
    ApiError,
    { databaseId: string; afterRowId?: string; beforeRowId?: string; viewId?: string; cells?: Record<string, WritableCell>; clear?: string[] }
  >({
    mutationFn: ({ databaseId, ...options }) => createDatabaseRow(databaseId, options),
    onSuccess: (row, args) => {
      followRowNotes(client, [row.noteId])
      writeRow(client, args.databaseId, row, "create")
    },
  })
}

export function useDuplicateDatabaseRow() {
  const client = useQueryClient()
  return useMutation<DatabaseRow, ApiError, { databaseId: string; noteId: string }>({
    mutationFn: ({ databaseId, noteId }) => duplicateDatabaseRow(databaseId, noteId),
    onSuccess: (row, args) => {
      followRowNotes(client, [row.noteId])
      writeRow(client, args.databaseId, row, "create")
    },
  })
}

/**
 * Values show at once through the pending overlay. On success the stored row goes into the cache and the
 * overlay entries are removed. On failure only this write's entries are removed and the rows are refetched.
 */
export function useSetDatabaseCells() {
  const client = useQueryClient()
  return useMutation<
    { row: DatabaseRow; previous: CellPrevious[] },
    ApiError,
    { databaseId: string; noteId: string; set?: Record<string, WritableCell>; clear?: string[] },
    { mutationId: number }
  >({
    mutationFn: ({ databaseId, noteId, ...change }) => setDatabaseCellsWithPrevious(databaseId, noteId, change),
    onMutate: ({ databaseId, noteId, ...change }) => {
      const mutationId = nextMutationId()
      addPending(databaseId, mutationId, noteId, change)
      return { mutationId }
    },
    onSuccess: ({ row }, args, context) => {
      notifyManager.batch(() => {
        writeRow(client, args.databaseId, row, "cells")
        settlePending(args.databaseId, context.mutationId)
      })
    },
    onError: (_error, args, context) => {
      notifyManager.batch(() => {
        if (context) settlePending(args.databaseId, context.mutationId)
        void client.invalidateQueries({ queryKey: databaseRowsKey(args.databaseId) })
        void client.invalidateQueries({ queryKey: databaseRowKey(args.databaseId, args.noteId) })
      })
    },
  })
}

/** The cells a batch shows before the answer. Cells that name options by name wait for the answer. */
function pendingOf(request: BatchRequest): Map<string, Map<string, WritableCell | null>> {
  const cells = new Map<string, Map<string, WritableCell | null>>()
  for (const write of request.writes) {
    const row = new Map<string, WritableCell | null>()
    for (const propertyId of write.clear ?? []) row.set(propertyId, null)
    for (const [propertyId, cell] of Object.entries(write.set ?? {})) {
      if ("kind" in cell && cell.kind === "named") row.delete(propertyId)
      else row.set(propertyId, cell as WritableCell)
    }
    if (row.size > 0) cells.set(write.noteId, row)
  }
  return cells
}

/** If `outcome.refetch` is set, resolves only after the rows have been read again. */
export async function writeBatchOutcome(client: QueryClient, databaseId: string, outcome: BatchOutcome): Promise<void> {
  notifyManager.batch(() => {
    if (outcome.database) writeDatabaseIfNewer(client, outcome.database)
    writeRowsToCaches(
      client,
      databaseId,
      outcome.rows,
      { rows: databaseRowsKey(databaseId), row: (noteId) => databaseRowKey(databaseId, noteId) },
      "cells",
    )
    const renamed = outcome.previous.filter((entry) => entry.propertyId === "title").map((entry) => entry.noteId)
    followRowNotes(client, [...new Set([...outcome.created, ...renamed])])
    void client.invalidateQueries({ queryKey: [...databaseRowsKey(databaseId), "page"] })
  })
  if (outcome.refetch) await client.refetchQueries({ queryKey: databaseRowsKey(databaseId), exact: true })
}

/**
 * Cells show at once through one overlay entry. If the rows must be read again, the entry stays until
 * that is done. A forward write over a limit fails with `BatchLimitError` before the overlay or network is
 * touched. The caller must report errors.
 */
export function useApplyDatabaseBatch() {
  const client = useQueryClient()
  return useMutation<BatchOutcome, ApiError, { databaseId: string; request: BatchRequest }, { mutationId: number }>({
    mutationFn: ({ databaseId, request }) => batchDatabaseCells(databaseId, request),
    meta: { silentError: true },
    onMutate: ({ databaseId, request }) => {
      if (!request.guarded) {
        const cached = new Map((client.getQueryData<DatabaseRow[]>(databaseRowsKey(databaseId)) ?? []).map((row) => [row.noteId, row]))
        const json = JSON.stringify(batchToWire(request))
        assertForwardWithinLimits(request, json)
        serialised.set(request, json)
        assertUndoRowsFit(request, cached)
      }
      const mutationId = nextMutationId()
      addPendingBatch(databaseId, mutationId, pendingOf(request))
      return { mutationId }
    },
    onSuccess: async (outcome, args, context) => {
      await writeBatchOutcome(client, args.databaseId, outcome)
      settlePending(args.databaseId, context.mutationId)
    },
    onError: (_error, args, context) => {
      if (!context) return
      notifyManager.batch(() => {
        settlePending(args.databaseId, context.mutationId)
        void client.invalidateQueries({ queryKey: databaseRowsKey(args.databaseId) })
      })
    },
  })
}

export function useMoveDatabaseRow() {
  const client = useQueryClient()
  return useMutation<
    RowPlaced,
    ApiError,
    { databaseId: string; noteId: string; viewId: string; afterRowId?: string; beforeRowId?: string },
    { moveNumber: number }
  >({
    mutationFn: ({ databaseId, noteId, viewId, ...place }) => moveDatabaseRow(databaseId, noteId, viewId, place),
    onMutate: ({ databaseId, noteId, viewId }) => ({ moveNumber: startMove(databaseId, noteId, viewId) }),
    onSuccess: ({ row }, args, context) => {
      // Ignore answers to earlier moves. They would undo a later move.
      if (finishMove(args.databaseId, args.noteId, args.viewId, context.moveNumber)) writeRow(client, args.databaseId, row, { viewId: args.viewId })
    },
    onError: (_error, args, context) => {
      if (context) finishMove(args.databaseId, args.noteId, args.viewId, context.moveNumber)
      void client.invalidateQueries({ queryKey: databaseRowsKey(args.databaseId) })
      void client.invalidateQueries({ queryKey: databaseRowKey(args.databaseId, args.noteId) })
    },
  })
}

export function useRenameDatabase() {
  return useDatabaseMutation(({ databaseId, title }: { databaseId: string; title: string }) => renameDatabase(databaseId, title), {
    list: true,
    recorded: (database) => recordSchemaEdit(database.id, "Title", database, { group: "title" }),
  })
}

/**
 * Callers show the Undo toast only if `action.entries.length > 0` and report errors. Rows already in the
 * trash are listed in `skipped` and not counted in `action.skippedCount`.
 */
export function useTrashDatabaseRows() {
  return useDatabaseMutation(
    ({ databaseId, noteIds }: { databaseId: string; noteIds: readonly string[] }) => trashDatabaseRows(databaseId, noteIds),
    { notes: true, list: true, silentError: true },
  )
}

/** `updatedAt` stays as it is because title edits do not change it. */
function writeTitle(client: QueryClient, databaseId: string, noteId: string, title: string, onlyIf?: string): DatabaseRow | undefined {
  const note = client.getQueryState<NoteDto>(noteKey(noteId))
  // An open page saves its icon and cover along with its title. That title must be current.
  if (note?.data && note.data.title !== title && (onlyIf === undefined || note.data.title === onlyIf) && !note.isInvalidated) {
    client.setQueryData<NoteDto>(noteKey(noteId), { ...note.data, title }, { updatedAt: note.dataUpdatedAt })
  }

  const keys = { rows: databaseRowsKey(databaseId), row: databaseRowKey(databaseId, noteId) }
  const current =
    client.getQueryData<DatabaseRow[]>(keys.rows)?.find((row) => row.noteId === noteId) ?? client.getQueryData<DatabaseRow>(keys.row)
  if (current === undefined || current.title === title) return undefined
  if (onlyIf !== undefined && current.title !== onlyIf) return undefined
  writeRowToCaches(client, databaseId, { ...current, title }, keys, "cells")
  return current
}

/**
 * The title is the one cell stored on the note. It shows in the cached row at once. The rows are not
 * refetched here because the note change notice does that. A failed write restores the old title unless a
 * later write changed it.
 */
export function useSetRowTitle() {
  const client = useQueryClient()
  return useMutation<void, ApiError, { databaseId: string; noteId: string; title: string }, { previous: string | undefined }>({
    mutationFn: ({ noteId, title }) => setNoteTitle(noteId, title),
    onMutate: ({ databaseId, noteId, title }) => {
      supersedeRowNote(noteId)
      return { previous: writeTitle(client, databaseId, noteId, title)?.title }
    },
    onSuccess: (_result, args) => {
      followRowNotes(client, [args.noteId])
      // The block in a note reads a short page of rows under its own key.
      void client.invalidateQueries({ queryKey: [...databaseRowsKey(args.databaseId), "page"] })
    },
    onError: (_error, args, context) => {
      if (context?.previous !== undefined) writeTitle(client, args.databaseId, args.noteId, context.previous, args.title)
      followRowNotes(client, [args.noteId])
    },
  })
}

/**
 * Caches the database unless the cache holds a newer one. Two edits can be answered out of order. Rows are not
 * refetched because schema edits change none. Returns true if the database was cached.
 */
export function writeDatabaseIfNewer(client: QueryClient, database: DatabaseDto): boolean {
  const cached = client.getQueryData<DatabaseDto>(databaseKey(database.id))
  if (cached && isLaterStamp(cached.updatedAt, database.updatedAt)) return false
  client.setQueryData<DatabaseDto>(databaseKey(database.id), database)
  return true
}

/** Runs one database's view writes one at a time, in order. */
const viewWriteScope = (databaseId: string) => ({ id: `database-view-writes:${databaseId}` })

/** The history label, based on the route arguments. */
function schemaLabel(args: object): string {
  if ("viewId" in args) return "View"
  return "propertyId" in args ? "Option" : "Property"
}

function useSchemaMutation<TArgs extends { databaseId: string }>(
  mutationFn: (args: TArgs) => Promise<DatabaseDto>,
  scopeDatabaseId?: string,
  label?: string,
) {
  const client = useQueryClient()
  return useMutation<DatabaseDto, ApiError, TArgs>({
    mutationFn,
    ...(scopeDatabaseId === undefined ? {} : { scope: viewWriteScope(scopeDatabaseId) }),
    onSuccess: (database, args) => {
      recordSchemaEdit(database.id, label ?? schemaLabel(args), database, { request: args })
      // Skip this answer if later writes are queued. The cache already shows their edits and the last answer includes them all.
      if (scopeDatabaseId !== undefined) {
        const scopeId = viewWriteScope(scopeDatabaseId).id
        if (client.isMutating({ predicate: (mutation) => mutation.options.scope?.id === scopeId }) > 1) return
      }
      writeDatabaseIfNewer(client, database)
    },
    // Refetch. The cache may show the failed edit or lack the answer of an earlier one that was skipped.
    onError: (_error, args) => void invalidateDatabase(client, args.databaseId),
  })
}

export function useAddDatabaseProperty() {
  return useSchemaMutation(
    ({ databaseId, ...request }: { databaseId: string } & AddDatabasePropertyDto) => addDatabaseProperty(databaseId, request),
    undefined,
    "Property",
  )
}

/** Rows are refetched because they get the copied values. */
export function useDuplicateDatabaseProperty() {
  const client = useQueryClient()
  return useMutation<DatabaseDto, ApiError, { databaseId: string; propertyId: string } & DuplicateDatabasePropertyDto>({
    mutationFn: ({ databaseId, propertyId, ...request }) => duplicateDatabaseProperty(databaseId, propertyId, request),
    onSuccess: (database) => {
      recordSchemaEdit(database.id, "Property", database)
      writeDatabaseIfNewer(client, database)
      void client.invalidateQueries({ queryKey: databaseRowsKey(database.id) })
      void client.invalidateQueries({ queryKey: [...databaseKey(database.id), "row"] })
    },
  })
}

export function useDeleteDatabaseProperty() {
  const client = useQueryClient()
  return useMutation<DatabaseDto, ApiError, { databaseId: string; propertyId: string }>({
    mutationFn: ({ databaseId, propertyId }) => deleteDatabaseProperty(databaseId, propertyId),
    onSuccess: (database) => {
      // Rows lose their cells permanently. Earlier history cannot be undone.
      clearHistory(database.id)
      writeDatabaseIfNewer(client, database)
      void client.invalidateQueries({ queryKey: databaseRowsKey(database.id) })
      void client.invalidateQueries({ queryKey: [...databaseKey(database.id), "row"] })
    },
  })
}

/** A type change can rewrite cells, such as text values becoming options. Rows are then refetched. */
export function useEditDatabaseProperty() {
  const client = useQueryClient()
  return useMutation<DatabaseDto, ApiError, { databaseId: string; propertyId: string } & EditDatabasePropertyDto>({
    mutationFn: ({ databaseId, propertyId, ...change }) => editDatabaseProperty(databaseId, propertyId, change),
    onSuccess: (database, args) => {
      recordSchemaEdit(database.id, "Property", database)
      writeDatabaseIfNewer(client, database)
      if (args.set?.type === undefined) return
      void client.invalidateQueries({ queryKey: databaseRowsKey(database.id) })
      void client.invalidateQueries({ queryKey: [...databaseKey(database.id), "row"] })
    },
  })
}

export function useAddDatabaseOption() {
  return useSchemaMutation(
    ({ databaseId, propertyId, ...request }: { databaseId: string; propertyId: string } & AddDatabaseOptionDto) =>
      addDatabaseOption(databaseId, propertyId, request),
  )
}

export function useEditDatabaseOption() {
  return useSchemaMutation(
    ({
      databaseId,
      propertyId,
      optionId,
      ...change
    }: { databaseId: string; propertyId: string; optionId: string } & EditDatabaseOptionDto) =>
      editDatabaseOption(databaseId, propertyId, optionId, change),
  )
}

export function useMoveDatabaseOption() {
  return useSchemaMutation(
    ({ databaseId, propertyId, optionId, ...place }: { databaseId: string; propertyId: string; optionId: string; afterOptionId?: string }) =>
      moveDatabaseOption(databaseId, propertyId, optionId, place),
  )
}

/** Null when not cached. Call before adding a view so the new view can be identified. */
function cachedViewIds(client: QueryClient, databaseId: string): ReadonlySet<string> | null {
  const database = client.getQueryData<DatabaseDto>(databaseKey(databaseId))
  return database ? new Set(orderedViews(decodeSchema(database)).map((view) => view.id)) : null
}

/**
 * Copies the row order of `fromViewId` to the new view in cached rows, as the host does. Refetches instead
 * if the new view cannot be identified.
 */
function followNewView(client: QueryClient, databaseId: string, before: ReadonlySet<string> | null, database: DatabaseDto, fromViewId: string): void {
  const added = before === null ? [] : orderedViews(decodeSchema(database)).filter((view) => !before.has(view.id))
  if (added.length !== 1) {
    void client.invalidateQueries({ queryKey: databaseRowsKey(databaseId) })
    return
  }
  copyViewOrder(client, databaseRowsKey(databaseId), fromViewId, added[0].id)
  // Refetch. A read or move in flight may predate the copy and restore the old order.
  void client.invalidateQueries({ queryKey: databaseRowsKey(databaseId), exact: true })
}

export function useAddDatabaseView() {
  const client = useQueryClient()
  return useSchemaMutation(
    async ({ databaseId, ...request }: { databaseId: string } & AddDatabaseViewDto) => {
      const before = cachedViewIds(client, databaseId)
      const database = await addDatabaseView(databaseId, request)
      if (request.orderFromViewId) followNewView(client, databaseId, before, database, request.orderFromViewId)
      return database
    },
    undefined,
    "View",
  )
}

export function useEditDatabaseView(scopeId: string) {
  return useSchemaMutation(
    ({ databaseId, viewId, ...change }: { databaseId: string; viewId: string } & EditDatabaseViewDto) =>
      editDatabaseView(databaseId, viewId, change),
    scopeId,
  )
}

export function useDeleteDatabaseView(scopeId: string) {
  return useSchemaMutation(
    ({ databaseId, viewId }: { databaseId: string; viewId: string }) => deleteDatabaseView(databaseId, viewId),
    scopeId,
  )
}

export function useMoveDatabaseView(scopeId: string) {
  return useSchemaMutation(
    ({ databaseId, viewId, afterViewId }: { databaseId: string; viewId: string; afterViewId: string | null }) =>
      moveDatabaseView(databaseId, viewId, afterViewId),
    scopeId,
  )
}

export function useDuplicateDatabaseView(scopeId: string) {
  const client = useQueryClient()
  return useSchemaMutation(
    async ({ databaseId, viewId }: { databaseId: string; viewId: string }) => {
      const before = cachedViewIds(client, databaseId)
      const database = await duplicateDatabaseView(databaseId, viewId)
      followNewView(client, databaseId, before, database, viewId)
      return database
    },
    scopeId,
  )
}

export function useAddViewFilter(scopeId: string) {
  return useSchemaMutation(
    ({ databaseId, viewId, ...request }: { databaseId: string; viewId: string } & AddViewFilterDto) =>
      addViewFilter(databaseId, viewId, request),
    scopeId,
  )
}

export function useEditViewFilter(scopeId: string) {
  return useSchemaMutation(
    ({ databaseId, viewId, filterId, ...change }: { databaseId: string; viewId: string; filterId: string } & EditViewFilterDto) =>
      editViewFilter(databaseId, viewId, filterId, change),
    scopeId,
  )
}

export function useDeleteViewFilter(scopeId: string) {
  return useSchemaMutation(
    ({ databaseId, viewId, filterId }: { databaseId: string; viewId: string; filterId: string }) => deleteViewFilter(databaseId, viewId, filterId),
    scopeId,
  )
}

export function useAddViewSort(scopeId: string) {
  return useSchemaMutation(
    ({ databaseId, viewId, ...request }: { databaseId: string; viewId: string } & AddViewSortDto) =>
      addViewSort(databaseId, viewId, request),
    scopeId,
  )
}

export function useEditViewSort(scopeId: string) {
  return useSchemaMutation(
    ({ databaseId, viewId, sortId, ...change }: { databaseId: string; viewId: string; sortId: string } & EditViewSortDto) =>
      editViewSort(databaseId, viewId, sortId, change),
    scopeId,
  )
}

export function useMoveViewSort(scopeId: string) {
  return useSchemaMutation(
    ({ databaseId, viewId, sortId, ...place }: { databaseId: string; viewId: string; sortId: string; afterSortId?: string }) =>
      moveViewSort(databaseId, viewId, sortId, place),
    scopeId,
  )
}

export function useDeleteViewSort(scopeId: string) {
  return useSchemaMutation(
    ({ databaseId, viewId, sortId }: { databaseId: string; viewId: string; sortId: string }) => deleteViewSort(databaseId, viewId, sortId),
    scopeId,
  )
}
