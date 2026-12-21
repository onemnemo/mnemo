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

// Query keys for one database and what hangs off it. A schema or trash write invalidates the database's
// whole key, so its record, its row list and every cached row refetch together. Creating, editing and
// moving a row write the answer into the row caches instead.
export const databaseKey = (id: string) => [...databasesKey, "database", id] as const
export const databaseRowsKey = (id: string) => [...databaseKey(id), "rows"] as const
/** A row page sits under the rows key, so a write to the database refetches it with the rest. */
export const databaseRowsPageKey = (id: string, limit: number) => [...databaseRowsKey(id), "page", limit] as const
export const databaseRowKey = (id: string, noteId: string) => [...databaseKey(id), "row", noteId] as const

/** A cell this build can write. A `ref` or raw cell is read only, so the type leaves them out. */
export type WritableCell = Exclude<CellValue, { kind: "raw" | "ref" }>

/** A row with its cells decoded. */
export interface DatabaseRow {
  noteId: string
  /** Empty for a row nobody has named; screens show their placeholder. */
  title: string
  emoji: string | null
  createdAt: string | null
  modifiedAt: string | null
  /** When the row's cells last changed; the note's own edits are in `modifiedAt`. */
  updatedAt: string
  /** The row's place in every view it has no entry for in `orders`. */
  sortKey: string
  /** The row's key by view id, for the views it was placed in. */
  orders: Readonly<Record<string, string>>
  /** Cells by property id. A cell this build cannot read is `raw` and shown read only. */
  values: Readonly<Record<string, CellValue>>
  /** True when the trash holds the row's note. Its cells are kept and come back with it. */
  held: boolean
}

const NO_ORDERS: Readonly<Record<string, string>> = Object.freeze({})

/** The key that places a row in a view. */
export function keyIn(row: DatabaseRow, viewId: string | undefined): string {
  return (viewId === undefined ? undefined : row.orders[viewId]) ?? row.sortKey
}

/** Decodes the cells of a row. */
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

/**
 * The wire form of cells to write. A raw or `ref` cell is refused here as the host refuses it, so a
 * cell read from a newer build is never sent back.
 */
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

/** Moves a database no block shows any more to Trash. No entries when its page still shows it, or nothing was ever put in it. */
export function trashDatabase(id: string): Promise<TrashActionDto> {
  return apiFetch<TrashActionDto>(`${path(id)}/trash`, { method: "POST" })
}

/** Copies a database with its rows into a note, which then has to show it. Answers the copy's id. */
export async function duplicateDatabase(id: string, hostNoteId: string): Promise<string> {
  return (await apiFetch<{ id: string }>(`${path(id)}/duplicate`, post({ hostNoteId }))).id
}

/**
 * Moves rows of one database to the trash in one action, so one Undo restores them all. Up to 1,000 rows.
 * A row the trash already holds, or that is not a row of this database any more, comes back in `skipped`
 * and the rest are trashed. With `expect`, a row whose cells or title differ stays and comes back in
 * `changed`. A trash that failed partway answers with the rows it took and `action.failedCount`. Callers
 * raise the Undo toast only when `action.entries.length > 0`.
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
 * Puts schema fields back for an undo or a redo, in one transaction. A change that no longer fits (the
 * field changed since, the element is gone) is skipped and listed, and the rest apply.
 */
export function restoreDatabaseSchema(databaseId: string, changes: readonly SchemaRestoreChange[]): Promise<SchemaRestoreResultDto> {
  return apiFetch<SchemaRestoreResultDto>(`${path(databaseId)}/schema/restore`, post({ changes }))
}

/** The rows in order. The host leaves out a row whose note is in the trash. */
export async function fetchDatabaseRows(id: string): Promise<DatabaseRow[]> {
  const rows = await apiFetch<DatabaseRowDto[]>(`${path(id)}/rows`)
  return rows.map(rowFromDto)
}

/**
 * The first `limit` rows in order (1 to 1,000, else the host answers 400 `invalid_limit`) and how many
 * rows the database has in all, which is more than `rows.length` when the limit cut the list.
 */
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
 * Makes a database with one Table view, the Name property and no rows. A `page` database also
 * makes its note, so `title` and `folderId` apply to the note; an `inline` database needs `hostNoteId`
 * and is not live until the editor puts its block in that note. A `page` database can instead go under
 * `parentNoteId`, taking that note's folder; it is refused with 400 beside `folderId` or an `inline`
 * placement, and with 400 `unknown_note` when the parent is missing or in the trash. The host refuses
 * with 403 `databases_sync_on` while sync is on.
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

/** Adds one row with an empty title. With no neighbour it goes at the end. With a view, the neighbours are in that view and the row goes to the end of the others. */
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
 * Copies a row: its title, emoji and body, and the same cells, in a new row right after the source.
 * The host refuses a row in the trash with 409 `database_row_held`.
 */
export async function duplicateDatabaseRow(id: string, noteId: string): Promise<DatabaseRow> {
  return rowFromDto(await apiFetch<DatabaseRowDto>(`${rowPath(id, noteId)}/duplicate`, { method: "POST" }))
}

/** What a changed cell or title held before a write replaced it. `value` is null for an empty cell; a title is in `title`. */
export interface CellPrevious {
  noteId: string
  /** `title` for a row's title. */
  propertyId: string
  value: CellValue | null
  title?: string
}

export function previousFromDto(dto: CellPreviousDto): CellPrevious {
  if (dto.propertyId === "title") return { noteId: dto.noteId, propertyId: "title", value: null, title: typeof dto.value === "string" ? dto.value : "" }
  return { noteId: dto.noteId, propertyId: dto.propertyId, value: dto.value === null || dto.value === undefined ? null : decodeCell(dto.value) }
}

/** Sets and clears the cells named and leaves every other cell as stored. Also answers with what the changed cells held. */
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

/** The body of a request that was already measured, so a write is serialised once. */
const serialised = new WeakMap<BatchRequest, string>()

/** The answer of the batch route. */
export interface BatchOutcome {
  /** Every changed or created row, or empty when `refetch` is set. */
  rows: DatabaseRow[]
  created: string[]
  previous: CellPrevious[]
  skipped: { noteId: string; propertyId: string; reason: DatabaseBatchResultDto["skipped"][number]["reason"] }[]
  database?: DatabaseDto
  /** More rows changed than the answer carries: read the rows list. */
  refetch: boolean
}

/**
 * Applies a batch in one transaction. A forward write over a limit is refused with a `BatchLimitError`
 * before anything is sent; a guarded write (an undo or redo) is not held to the forward limits.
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

/** A row placed in a view, and the key it had there before, null when it had none of its own. */
export interface RowPlaced {
  readonly row: DatabaseRow
  readonly previousKey: string | null
}

function placedFromDto(dto: DatabaseRowPlacedDto): RowPlaced {
  return { row: rowFromDto(dto.row), previousKey: dto.previousKey }
}

/** Moves a row in one view: right after the row named, else right before it, else to the end. The other views keep their order. */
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
 * Puts back the key a row had in a view, or no key of its own when `set` is null. The host refuses with
 * 409 `database_row_moved` when the row's key there is no longer `expect`.
 */
export async function restoreRowPlace(id: string, noteId: string, viewId: string, expect: string | null, set: string | null): Promise<RowPlaced> {
  const body: RestoreRowPlaceDto = { viewId, expect, set }
  return placedFromDto(await apiFetch<DatabaseRowPlacedDto>(`${rowPath(id, noteId)}/position/restore`, put(body)))
}

/** Renames an inline database. The host refuses a page database; rename its note instead. */
export function renameDatabase(id: string, title: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(`${path(id)}/title`, put({ title }))
}

/** Sets a note's title and nothing else. An empty title is accepted for a database row only. */
export function setNoteTitle(noteId: string, title: string): Promise<void> {
  return apiSend(`/notes/${encodeURIComponent(noteId)}/title`, put({ title }))
}

// ---- Properties and options -----------------------------------------------------------------------

const propertyPath = (id: string, propertyId: string) => `${path(id)}/properties/${encodeURIComponent(propertyId)}`
const optionPath = (id: string, propertyId: string, optionId: string) =>
  `${propertyPath(id, propertyId)}/options/${encodeURIComponent(optionId)}`

/**
 * Adds a property. It always goes at the end of the properties. With `viewId`, a view that lists its
 * visible properties lists the new one too, after `afterPropertyId` when that id is in the list and at
 * the end otherwise, or before the first column with `atStart`. Every other view that had no visible
 * list gets one without the new property. `options` are for select, multi and status types. Answers
 * with the whole database.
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

/** Copies a property with its settings and values, right after the original, and shows the copy in one view only. */
export function duplicateDatabaseProperty(id: string, propertyId: string, request: DuplicateDatabasePropertyDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(`${path(id)}/properties/${encodeURIComponent(propertyId)}/duplicate`, post(request))
}

/** Changes the keys named in `set` and nothing else. A type change keeps the property's config keys. */
export function editDatabaseProperty(id: string, propertyId: string, change: EditDatabasePropertyDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(propertyPath(id, propertyId), put({ set: change.set, clear: change.clear }))
}

/**
 * Removes a property that is already marked deleted, for good: from the schema, every view and every
 * row, held rows included. The host refuses a live property with 409 `database_property_live` and a
 * missing one with 404. Answers with the whole database.
 */
export function deleteDatabaseProperty(id: string, propertyId: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(propertyPath(id, propertyId), { method: "DELETE" })
}

/** Adds an option to a select, multi or status property. A status option needs a `group`. */
export function addDatabaseOption(id: string, propertyId: string, request: AddDatabaseOptionDto): Promise<DatabaseDto> {
  const body: AddDatabaseOptionDto = {
    name: request.name,
    color: request.color ?? null,
    group: request.group ?? null,
    afterOptionId: request.afterOptionId ?? null,
  }
  return apiFetch<DatabaseDto>(`${propertyPath(id, propertyId)}/options`, post(body))
}

/** Changes the keys named in `set`, and removes the keys named in `clear`. */
export function editDatabaseOption(
  id: string,
  propertyId: string,
  optionId: string,
  change: EditDatabaseOptionDto,
): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(optionPath(id, propertyId, optionId), put({ set: change.set, clear: change.clear }))
}

/** Moves an option right after `afterOptionId`, or to the start when it is absent. */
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

/**
 * Changes the keys named in `set` and removes the keys named in `clear`. `widths` merges into the stored
 * widths and `group` replaces the whole group.
 */
export function editDatabaseView(id: string, viewId: string, change: EditDatabaseViewDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(viewPath(id, viewId), put({ set: change.set, clear: change.clear }))
}

/** Removes a view. The host refuses with 409 `database_last_view` when no other view this build can show would remain. */
export function deleteDatabaseView(id: string, viewId: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(viewPath(id, viewId), del)
}

/** Moves a view right after `afterViewId`, or first when it is null. */
export function moveDatabaseView(id: string, viewId: string, afterViewId: string | null): Promise<DatabaseDto> {
  const body: MoveDatabaseViewDto = { afterViewId }
  return apiFetch<DatabaseDto>(`${viewPath(id, viewId)}/position`, put(body))
}

/** Copies a view, its filters and its sorts, right after it. */
export function duplicateDatabaseView(id: string, viewId: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(`${viewPath(id, viewId)}/duplicate`, post({}))
}

/** Adds a filter after the view's others. A condition that needs no value leaves `value` out. */
export function addViewFilter(id: string, viewId: string, request: AddViewFilterDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(
    `${viewPath(id, viewId)}/filters`,
    post({ propertyId: request.propertyId, condition: request.condition, value: request.value }),
  )
}

/** Changes the keys named in `set`, and removes the value when `clear` names it. */
export function editViewFilter(id: string, viewId: string, filterId: string, change: EditViewFilterDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(filterPath(id, viewId, filterId), put({ set: change.set, clear: change.clear }))
}

export function deleteViewFilter(id: string, viewId: string, filterId: string): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(filterPath(id, viewId, filterId), del)
}

/** Adds a sort after the view's others. */
export function addViewSort(id: string, viewId: string, request: AddViewSortDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(
    `${viewPath(id, viewId)}/sorts`,
    post({ propertyId: request.propertyId, direction: request.direction }),
  )
}

export function editViewSort(id: string, viewId: string, sortId: string, change: EditViewSortDto): Promise<DatabaseDto> {
  return apiFetch<DatabaseDto>(sortPath(id, viewId, sortId), put({ set: change.set, clear: change.clear }))
}

/** Moves a sort right after `afterSortId`, or to the start when it is absent. */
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

// A database or row that is gone will not come back on a retry. Any other read stops after three, so the screen can say it failed.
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

/** Refetches one database, its rows and every cached row of it. */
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
      // A new or renamed row is a note too, so the note lists and the library follow it.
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

/** Writes the place a move or restore answered with in one view, and nothing else of the row. */
export function writeMovedRow(client: QueryClient, databaseId: string, row: DatabaseRow, viewId: string): void {
  writeRow(client, databaseId, row, { viewId })
}

/** Puts a row a mutation answered with into the cached list and row, and refreshes the in-note block. */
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
      // A new row is a note too, so the note lists and the library follow it.
      followRowNotes(client, [row.noteId])
      writeRow(client, args.databaseId, row, "create")
    },
  })
}

/** Copies a row. The copy is a note too, so the note lists follow, and it goes into the row caches. */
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
 * Sets and clears cells. The values show at once through the pending overlay. The answer, the stored
 * row, goes into the caches and then the overlay entries go. A failed write drops only its own
 * entries and reads the rows again.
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

/** The cells a batch shows at once: what it sets and clears on existing rows. A cell that names options by name shows when the answer lands. */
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

/**
 * Puts the answer of a batch into the caches in one pass. When the answer says more rows changed than it
 * carries, the rows list is read again and this resolves once it has been.
 */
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
 * Applies a batch of cell, title and row changes in one request. The cells show at once through one
 * pending overlay entry. The answer goes into the caches in one pass and then the entry goes; when the
 * answer says more rows changed than it carries, the entry stays until the rows list has been read
 * again. A failed write drops its entry and reads the rows again. A forward write over a limit fails
 * with a `BatchLimitError` before the overlay or the network is touched. The caller says what failed.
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
      // An answer to an earlier move would put the row back where the later one took it from.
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
 * Moves rows to the trash. The rows, the database list and the note lists follow. Callers raise the Undo
 * toast, only when `action.entries.length > 0`, and say what failed. Rows already in the trash are listed
 * in `skipped`, not counted in `action.skippedCount`.
 */
export function useTrashDatabaseRows() {
  return useDatabaseMutation(
    ({ databaseId, noteIds }: { databaseId: string; noteIds: readonly string[] }) => trashDatabaseRows(databaseId, noteIds),
    { notes: true, list: true, silentError: true },
  )
}

/** Writes a new title into the cached row, leaving `updatedAt` alone: a title edit does not change it. */
function writeTitle(client: QueryClient, databaseId: string, noteId: string, title: string, onlyIf?: string): DatabaseRow | undefined {
  const note = client.getQueryState<NoteDto>(noteKey(noteId))
  // An open page writes its icon and cover together with the title it holds, so it must hold this one.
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
 * Sets a row's title, the one cell that lives on the note. The title shows in the cached row at once
 * and the rows are not read again: the row's own note notice does that. A failed write puts the
 * old title back unless a later write has changed it since.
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
 * Puts a database a schema route answered with into the cache, unless the cache already holds a newer
 * one. Responses of two edits in flight can arrive out of order. Rows are not refetched, since a schema
 * edit changes none. Returns whether the cache took it.
 */
export function writeDatabaseIfNewer(client: QueryClient, database: DatabaseDto): boolean {
  const cached = client.getQueryData<DatabaseDto>(databaseKey(database.id))
  if (cached && isLaterStamp(cached.updatedAt, database.updatedAt)) return false
  client.setQueryData<DatabaseDto>(databaseKey(database.id), database)
  return true
}

/** The scope that runs one database's view writes one at a time, in the order they were made. */
const viewWriteScope = (databaseId: string) => ({ id: `database-view-writes:${databaseId}` })

/** The label an entry of a view, option or property edit carries, from the route's arguments. */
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
      // A scoped write that still has later writes queued is not shown: the cache already holds those edits, and the last answer carries them all.
      if (scopeDatabaseId !== undefined) {
        const scopeId = viewWriteScope(scopeDatabaseId).id
        if (client.isMutating({ predicate: (mutation) => mutation.options.scope?.id === scopeId }) > 1) return
      }
      writeDatabaseIfNewer(client, database)
    },
    // The cache may show the edit already, or miss the answer of an earlier one that waited for this.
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

/** The rows get the copied values, so they are read again. */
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

/** Removes a deleted property for good. Every row loses its cell, so the rows are read again. */
export function useDeleteDatabaseProperty() {
  const client = useQueryClient()
  return useMutation<DatabaseDto, ApiError, { databaseId: string; propertyId: string }>({
    mutationFn: ({ databaseId, propertyId }) => deleteDatabaseProperty(databaseId, propertyId),
    onSuccess: (database) => {
      // Rows lose their cells for good, so nothing recorded before can be put back.
      clearHistory(database.id)
      writeDatabaseIfNewer(client, database)
      void client.invalidateQueries({ queryKey: databaseRowsKey(database.id) })
      void client.invalidateQueries({ queryKey: [...databaseKey(database.id), "row"] })
    },
  })
}

/** A type change can rewrite cells (text values become options), so the rows are read again after one. */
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

/**
 * The ids of the views the cached database has, or null when it is not cached. Read before a call that
 * adds a view, so the view the answer adds can be told apart.
 */
function cachedViewIds(client: QueryClient, databaseId: string): ReadonlySet<string> | null {
  const database = client.getQueryData<DatabaseDto>(databaseKey(databaseId))
  return database ? new Set(orderedViews(decodeSchema(database)).map((view) => view.id)) : null
}

/**
 * Gives the view an answer added the row order of `fromViewId` in the cached rows, as the host did, before
 * the view is shown. Without the views from before the call the rows are read again.
 */
function followNewView(client: QueryClient, databaseId: string, before: ReadonlySet<string> | null, database: DatabaseDto, fromViewId: string): void {
  const added = before === null ? [] : orderedViews(decodeSchema(database)).filter((view) => !before.has(view.id))
  if (added.length !== 1) {
    void client.invalidateQueries({ queryKey: databaseRowsKey(databaseId) })
    return
  }
  copyViewOrder(client, databaseRowsKey(databaseId), fromViewId, added[0].id)
  // A read or a move in flight was answered before the copy and could put the old order back, so the rows are read again.
  void client.invalidateQueries({ queryKey: databaseRowsKey(databaseId), exact: true })
}

/** Adds a view. With `orderFromViewId` it starts with that view's row order. */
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

/** Copies a view. The copy starts with the row order of the view it copies. */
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
