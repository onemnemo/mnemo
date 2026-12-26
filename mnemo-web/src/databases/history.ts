/**
 * One undo and redo history per database. Every view of it in this window shares it. It is kept in memory
 * only. There is no React or HTTP here. `use-history.ts` provides the calls through `HistoryApi`.
 *
 * An entry is one user action. It is recorded as `pending` when the action is sent. An undo started before
 * the response waits for it. Undo and redo send guarded writes. A value edited since then is not overwritten.
 */

import type { SchemaRestoreChange, SchemaRestoreResultDto, TrashDatabaseRowsResultDto } from "@/api/types"
import type { TrashRestoreResultDto } from "@/trash/types"

import type { BatchOutcome } from "./api"
import { batchToWire, MAX_TRASH_ROWS, UNDO_CHUNK_BYTES, UNDO_CHUNK_ROWS, type BatchRequest, type BatchWrite } from "./batch"
import type { CellValue } from "./model/cell"

export const MAX_ENTRIES = 100
const MAX_CELL_CHANGES = 200_000

// ---- Parts -------------------------------------------------------------------------------------------

/** `before` and `after` are both normalised. */
export interface CellChange {
  readonly noteId: string
  readonly propertyId: string
  readonly before: CellValue | null
  readonly after: CellValue | null
}

export interface TitleChange {
  readonly noteId: string
  readonly before: string
  readonly after: string
}

/** A row with the values it was created with. Undo skips the row if they have changed. */
export interface CreatedRow {
  readonly noteId: string
  readonly title: string
  readonly values: Readonly<Record<string, CellValue>>
}

export interface SchemaStep {
  readonly undo: SchemaRestoreChange
  readonly redo: SchemaRestoreChange
}

export type Part =
  | { readonly kind: "cells"; readonly cells: readonly CellChange[]; readonly titles: readonly TitleChange[] }
  | { readonly kind: "rows-created"; readonly rows: readonly CreatedRow[]; readonly batchIds: readonly string[] }
  | { readonly kind: "rows-trashed"; readonly noteIds: readonly string[]; readonly batchIds: readonly string[] }
  /** `before` and `after` are the row's order keys in the view. Null if the row had no key of its own. */
  | { readonly kind: "row-moved"; readonly noteId: string; readonly viewId: string; readonly before: string | null; readonly after: string | null }
  | { readonly kind: "schema"; readonly steps: readonly SchemaStep[] }

export interface Entry {
  readonly id: number
  readonly label: string
  parts: Part[]
  state: "pending" | "done"
  group?: string
  /** The toast with this entry's undo button. It is closed however the entry is undone. */
  toastId?: string
  /** Time of the last edit in a grouped entry, in ms. */
  touched?: number
  /** Resolves when the entry has finished recording. Undo waits for it. */
  settled: Promise<void>
}

export interface HistoryApi {
  batch(databaseId: string, request: BatchRequest): Promise<BatchOutcome>
  trash(databaseId: string, noteIds: readonly string[], expect?: Readonly<Record<string, CreatedRow>>): Promise<TrashDatabaseRowsResultDto>
  restoreBatch(batchId: string): Promise<{ pendingCount: number; results: readonly Pick<TrashRestoreResultDto, "itemId" | "outcome">[] }>
  restoreSchema(databaseId: string, changes: readonly SchemaRestoreChange[]): Promise<SchemaRestoreResultDto>
  /** A null `set` removes the key. Fails with a client error if the current key is not `expect`. */
  restorePlace(databaseId: string, noteId: string, viewId: string, expect: string | null, set: string | null): Promise<void>
  dismiss(toastId: string): void
  /** Shows that an undo or redo is still running. Returns the toast id. */
  busy?(direction: "undo" | "redo"): string
  say(message: "partial" | "nothing" | "failed" | "incomplete", label: string): void
}

let api: HistoryApi | null = null

export function setHistoryApi(next: HistoryApi | null): void {
  api = next
}

function client(): HistoryApi {
  if (!api) throw new Error("The history has no API.")
  return api
}

// ---- The store ---------------------------------------------------------------------------------------

interface Stacks {
  undo: Entry[]
  redo: Entry[]
  snapshot: Snapshot
}

export interface Snapshot {
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly undoLabel: string | null
  readonly redoLabel: string | null
}

const EMPTY: Snapshot = { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null }
const stacksOf = new Map<string, Stacks>()
const listeners = new Set<() => void>()
let nextEntryId = 1
const queues = new Map<string, Promise<unknown>>()

function stacks(databaseId: string): Stacks {
  let found = stacksOf.get(databaseId)
  if (!found) {
    found = { undo: [], redo: [], snapshot: EMPTY }
    stacksOf.set(databaseId, found)
  }
  return found
}

function publish(databaseId: string): void {
  const entry = stacks(databaseId)
  const top = entry.undo.at(-1)
  const next = entry.redo.at(-1)
  entry.snapshot = {
    canUndo: top !== undefined,
    canRedo: next !== undefined,
    undoLabel: top?.label ?? null,
    redoLabel: next?.label ?? null,
  }
  for (const listener of [...listeners]) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getSnapshot(databaseId: string): Snapshot {
  return stacksOf.get(databaseId)?.snapshot ?? EMPTY
}

export { EMPTY as EMPTY_SNAPSHOT, subscribe as subscribeHistory }

export function resetHistoryForTests(): void {
  stacksOf.clear()
  queues.clear()
  listeners.clear()
  nextEntryId = 1
  api = null
}

export function entriesForTests(databaseId: string): { undo: readonly Entry[]; redo: readonly Entry[] } {
  const found = stacks(databaseId)
  return { undo: found.undo, redo: found.redo }
}

/** Closes the toast at once if the entry is no longer on the undo stack. */
export function attachToast(databaseId: string, entryId: number, toastId: string): void {
  const entry = stacks(databaseId).undo.find((candidate) => candidate.id === entryId)
  if (entry) entry.toastId = toastId
  else api?.dismiss(toastId)
}

export function hasUndoEntry(databaseId: string, entryId: number): boolean {
  return stacks(databaseId).undo.some((entry) => entry.id === entryId)
}

/** Removes an entry without running it. For a rolled back action that must not be redone. */
export function forgetEntry(databaseId: string, entryId: number): void {
  const found = stacks(databaseId)
  found.undo = found.undo.filter((entry) => entry.id !== entryId)
  found.redo = found.redo.filter((entry) => entry.id !== entryId)
  publish(databaseId)
}

/** For an edit that cannot be undone and would make the older entries wrong. */
export function clearHistory(databaseId: string): void {
  const found = stacks(databaseId)
  for (const entry of found.undo) closeToast(entry)
  found.undo = []
  found.redo = []
  publish(databaseId)
}

function closeToast(entry: Entry): void {
  if (entry.toastId !== undefined) api?.dismiss(entry.toastId)
}

function changeCount(entry: Entry): number {
  let count = 0
  for (const part of entry.parts) {
    if (part.kind === "cells") count += part.cells.length + part.titles.length
    else if (part.kind === "rows-created") for (const row of part.rows) count += Object.keys(row.values).length
    else if (part.kind === "schema") for (const { undo } of part.steps) count += undo.kind === "cells" ? Object.keys(undo.set).length : 0
  }
  return count
}

function trim(databaseId: string): void {
  const found = stacks(databaseId)
  let total = found.undo.reduce((sum, entry) => sum + changeCount(entry), 0)
  while (found.undo.length > 1 && (found.undo.length > MAX_ENTRIES || total > MAX_CELL_CHANGES)) {
    const dropped = found.undo.shift()!
    closeToast(dropped)
    total -= changeCount(dropped)
  }
}

/** Edits in one group merge into one entry if they are this close together. */
const GROUP_MS = 3000

type SchemaPart = Extract<Part, { kind: "schema" }>

/** Merges two title edits into one step. Returns null for any other pair. */
function mergeSteps(first: SchemaPart, next: SchemaPart): SchemaPart | null {
  if (first.steps.length !== 1 || next.steps.length !== 1) return null
  const a = first.steps[0]
  const b = next.steps[0]
  if (a.undo.kind !== "title" || b.undo.kind !== "title" || a.redo.kind !== "title" || b.redo.kind !== "title") return null
  return { kind: "schema", steps: [{ undo: { kind: "title", expect: b.undo.expect, set: a.undo.set }, redo: { kind: "title", expect: a.redo.expect, set: b.redo.set } }] }
}

// ---- Recording ---------------------------------------------------------------------------------------

export interface Recorder {
  readonly entryId: number
  /** Call after the part's request has succeeded. */
  add(part: Part): void
  /** An entry with no parts is removed. */
  finish(): void
  /** For a failed action. Removes the entry. */
  cancel(): void
}

/**
 * Clears redo. An entry that ends without a change restores it. Title edits with the same `group` made close
 * together merge into one entry.
 */
export function beginEntry(databaseId: string, label: string, options?: { group?: string }): Recorder {
  const found = stacks(databaseId)
  let release: () => void = () => undefined
  const settled = new Promise<void>((resolve) => (release = resolve))
  const entry: Entry = { id: nextEntryId++, label, parts: [], state: "pending", settled, ...(options?.group === undefined ? {} : { group: options.group }) }
  const merge = options?.group !== undefined ? found.undo.at(-1) : undefined
  const mergeable =
    merge !== undefined && merge.state === "done" && merge.group === options?.group && Date.now() - (merge.touched ?? 0) < GROUP_MS ? merge : undefined
  const redoBefore = found.redo
  const cleared: Entry[] = []
  found.undo.push(entry)
  found.redo = cleared
  publish(databaseId)
  let over = false
  let merged = false

  const remove = () => {
    const at = found.undo.indexOf(entry)
    if (at >= 0) found.undo.splice(at, 1)
    closeToast(entry)
    // Another edit, an undo or a cleared history has replaced or filled the redo list since.
    const untouched = found.redo === cleared && cleared.length === 0
    if (untouched && !merged && entry.parts.length === 0) found.redo = redoBefore
  }

  return {
    entryId: entry.id,
    add(part) {
      if (over) return
      if (mergeable && mergeable.parts.length === 1) {
        const last = mergeable.parts[0]
        const steps = last.kind === "schema" && part.kind === "schema" ? mergeSteps(last, part) : null
        if (steps) {
          mergeable.parts = [steps]
          mergeable.touched = Date.now()
          merged = true
          return
        }
      }
      entry.parts.push(part)
      if (options?.group !== undefined) entry.touched = Date.now()
    },
    finish() {
      if (over) return
      over = true
      if (entry.parts.length === 0 && found.undo.includes(entry)) remove()
      entry.state = "done"
      trim(databaseId)
      publish(databaseId)
      release()
    },
    cancel() {
      if (over) return
      over = true
      remove()
      publish(databaseId)
      release()
    },
  }
}

// ---- Running -----------------------------------------------------------------------------------------

type Direction = "undo" | "redo"

/** A toast is shown if an undo or redo takes longer than this. */
const SLOW_MS = 400

interface PartRun {
  /** The changes that succeeded, as a part that can be run in the other direction. Null if none did. */
  applied: Part | null
  /** The changes to retry after a temporary failure. */
  remaining: Part | null
  /** Some or all of the part was skipped because the data has changed since. */
  kept: boolean
  incomplete?: boolean
}

/** A 5xx, a network error or any other failure that is not a 4xx. */
class TransientHistoryError extends Error {
  readonly run: PartRun
  constructor(run: PartRun, cause: unknown) {
    super("The history could not finish a change.", { cause })
    this.name = "TransientHistoryError"
    this.run = run
  }
}

/**
 * The host refused the request. The caller then drops the step for good. The host also refuses a request over
 * one of its limits. A large step must be split before it is sent.
 */
function isClientError(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status
  return typeof status === "number" && status >= 400 && status < 500
}

function cellsWrites(part: Extract<Part, { kind: "cells" }>, direction: Direction): BatchWrite[] {
  const writes = new Map<string, { set: Record<string, CellValue>; clear: string[]; expect: Record<string, CellValue | null>; title?: string; expectTitle?: string }>()
  const of = (noteId: string) => {
    let write = writes.get(noteId)
    if (!write) {
      write = { set: {}, clear: [], expect: {} }
      writes.set(noteId, write)
    }
    return write
  }
  for (const change of part.cells) {
    const target = direction === "undo" ? change.before : change.after
    const expected = direction === "undo" ? change.after : change.before
    const write = of(change.noteId)
    if (target === null) write.clear.push(change.propertyId)
    else write.set[change.propertyId] = target
    write.expect[change.propertyId] = expected
  }
  for (const change of part.titles) {
    const write = of(change.noteId)
    write.title = direction === "undo" ? change.before : change.after
    write.expectTitle = direction === "undo" ? change.after : change.before
  }
  return [...writes].map(([noteId, write]) => ({
    noteId,
    ...(Object.keys(write.set).length > 0 ? { set: write.set as BatchWrite["set"] } : {}),
    ...(write.clear.length > 0 ? { clear: write.clear } : {}),
    expect: write.expect,
    ...(write.title === undefined ? {} : { title: write.title, expectTitle: write.expectTitle }),
  }))
}

export function chunkWrites(writes: readonly BatchWrite[]): BatchWrite[][] {
  const chunks: BatchWrite[][] = []
  let current: BatchWrite[] = []
  let bytes = 0
  for (const write of writes) {
    const size = JSON.stringify(batchToWire({ writes: [write], guarded: true })).length
    if (current.length > 0 && (current.length >= UNDO_CHUNK_ROWS || bytes + size > UNDO_CHUNK_BYTES)) {
      chunks.push(current)
      current = []
      bytes = 0
    }
    current.push(write)
    bytes += size
  }
  if (current.length > 0) chunks.push(current)
  return chunks
}

async function runCells(databaseId: string, part: Extract<Part, { kind: "cells" }>, direction: Direction): Promise<PartRun> {
  const chunks = chunkWrites(cellsWrites(part, direction))
  const skippedCells = new Set<string>()
  const skippedRows = new Set<string>()
  const doneRows = new Set<string>()
  for (let index = 0; index < chunks.length; index++) {
    let outcome: BatchOutcome
    try {
      outcome = await client().batch(databaseId, { writes: chunks[index], guarded: true })
    } catch (error) {
      const rest = new Set(chunks.slice(index).flatMap((chunk) => chunk.map((write) => write.noteId)))
      if (isClientError(error)) {
        for (const noteId of rest) skippedRows.add(noteId)
        break
      }
      const split = (inRest: boolean) => ({
        kind: "cells" as const,
        cells: part.cells.filter((change) => rest.has(change.noteId) === inRest && !skippedRows.has(change.noteId)),
        titles: part.titles.filter((change) => rest.has(change.noteId) === inRest && !skippedRows.has(change.noteId)),
      })
      const applied = split(false)
      const remaining = split(true)
      throw new TransientHistoryError(
        {
          applied: applied.cells.length + applied.titles.length > 0 ? applied : null,
          remaining: remaining.cells.length + remaining.titles.length > 0 ? remaining : null,
          kept: skippedCells.size > 0 || skippedRows.size > 0,
        },
        error,
      )
    }
    for (const write of chunks[index]) doneRows.add(write.noteId)
    for (const skip of outcome.skipped) {
      if (skip.propertyId === "") skippedRows.add(skip.noteId)
      else skippedCells.add(`${skip.noteId}\n${skip.propertyId}`)
    }
  }
  const cells = part.cells.filter((change) => !skippedRows.has(change.noteId) && !skippedCells.has(`${change.noteId}\n${change.propertyId}`))
  const titles = part.titles.filter((change) => !skippedRows.has(change.noteId) && !skippedCells.has(`${change.noteId}\ntitle`))
  const kept = cells.length !== part.cells.length || titles.length !== part.titles.length
  return { applied: cells.length + titles.length > 0 ? { kind: "cells", cells, titles } : null, remaining: null, kept }
}

/** Restores one batch at a time. A missing batch does not stop the others. Temporary failures can be retried. */
async function restoreBatches(part: Extract<Part, { kind: "rows-trashed" | "rows-created" }>): Promise<PartRun> {
  const restored = new Set<string>()
  const batches: string[] = []
  const later: string[] = []
  let pending = 0
  let failure: unknown = null
  for (const batchId of part.batchIds) {
    try {
      const answer = await client().restoreBatch(batchId)
      pending += answer.pendingCount
      const before = restored.size
      for (const result of answer.results) {
        if (result.outcome === "restored" || result.outcome === "rooted") restored.add(result.itemId)
      }
      if (restored.size > before) batches.push(batchId)
    } catch (error) {
      if (isClientError(error)) continue
      later.push(batchId)
      failure = error
    }
  }
  // A row restored separately is no longer in the batch. Redo must leave it alone.
  const subset = (batchIds: string[], applied: boolean) =>
    part.kind === "rows-trashed"
      ? { ...part, batchIds, noteIds: part.noteIds.filter((id) => restored.has(id) === applied) }
      : { ...part, batchIds, rows: part.rows.filter((row) => restored.has(row.noteId) === applied) }
  const done = subset(batches, true)
  const count = done.kind === "rows-trashed" ? done.noteIds.length : done.rows.length
  const run: PartRun = {
    applied: count > 0 ? done : null,
    remaining: later.length > 0 ? subset(later, false) : null,
    kept: count < (part.kind === "rows-trashed" ? part.noteIds.length : part.rows.length),
    incomplete: pending > 0,
  }
  if (run.remaining) throw new TransientHistoryError(run, failure)
  return run
}

async function runRowsTrashed(databaseId: string, part: Extract<Part, { kind: "rows-trashed" }>, direction: Direction): Promise<PartRun> {
  if (direction === "undo") return restoreBatches(part)
  const noteIds: string[] = []
  const batchIds: string[] = []
  const applied = (): Part | null => (batchIds.length > 0 ? { kind: "rows-trashed", noteIds, batchIds } : null)
  for (let at = 0; at < part.noteIds.length; at += MAX_TRASH_ROWS) {
    const chunk = part.noteIds.slice(at, at + MAX_TRASH_ROWS)
    try {
      const { action } = await client().trash(databaseId, chunk)
      if (action.entries.length === 0) continue
      const taken = new Set(action.entries.map((entry) => entry.itemId))
      noteIds.push(...chunk.filter((id) => taken.has(id)))
      batchIds.push(action.batchId)
    } catch (error) {
      if (isClientError(error)) continue
      const remaining: Part = { ...part, noteIds: part.noteIds.slice(at) }
      throw new TransientHistoryError({ applied: applied(), remaining, kept: noteIds.length < at }, error)
    }
  }
  return { applied: applied(), remaining: null, kept: noteIds.length !== part.noteIds.length }
}

async function runRowsCreated(databaseId: string, part: Extract<Part, { kind: "rows-created" }>, direction: Direction): Promise<PartRun> {
  if (direction === "redo") return restoreBatches(part)
  try {
    const expect = Object.fromEntries(part.rows.map((row) => [row.noteId, row]))
    const answer = await client().trash(databaseId, part.rows.map((row) => row.noteId), expect)
    const taken = new Set(answer.action.entries.map((entry) => entry.itemId))
    const rows = part.rows.filter((row) => taken.has(row.noteId))
    const kept = rows.length !== part.rows.length
    if (rows.length === 0) return { applied: null, remaining: null, kept }
    return { applied: { kind: "rows-created", rows, batchIds: [answer.action.batchId] }, remaining: null, kept }
  } catch (error) {
    if (isClientError(error)) return { applied: null, remaining: null, kept: true }
    throw new TransientHistoryError({ applied: null, remaining: part, kept: false }, error)
  }
}

async function runRowMoved(databaseId: string, part: Extract<Part, { kind: "row-moved" }>, direction: Direction): Promise<PartRun> {
  try {
    // The host refuses if the row has been moved in this view since then.
    const [expect, set] = direction === "undo" ? [part.after, part.before] : [part.before, part.after]
    await client().restorePlace(databaseId, part.noteId, part.viewId, expect, set)
    return { applied: part, remaining: null, kept: false }
  } catch (error) {
    if (isClientError(error)) return { applied: null, remaining: null, kept: true }
    throw new TransientHistoryError({ applied: null, remaining: part, kept: false }, error)
  }
}

async function runSchema(databaseId: string, part: Extract<Part, { kind: "schema" }>, direction: Direction): Promise<PartRun> {
  // Undo runs the steps in reverse. A later change to a field must be reverted before an earlier one.
  const steps = direction === "undo" ? [...part.steps].reverse() : [...part.steps]
  try {
    const answer = await client().restoreSchema(databaseId, steps.map((step) => step[direction]))
    const applied = new Set(answer.applied)
    const kept = steps.filter((_, index) => applied.has(index))
    const original = direction === "undo" ? [...kept].reverse() : kept
    return { applied: kept.length > 0 ? { kind: "schema", steps: original } : null, remaining: null, kept: kept.length !== steps.length }
  } catch (error) {
    if (isClientError(error)) return { applied: null, remaining: null, kept: true }
    throw new TransientHistoryError({ applied: null, remaining: part, kept: false }, error)
  }
}

function runPart(databaseId: string, part: Part, direction: Direction): Promise<PartRun> {
  switch (part.kind) {
    case "cells":
      return runCells(databaseId, part, direction)
    case "rows-trashed":
      return runRowsTrashed(databaseId, part, direction)
    case "rows-created":
      return runRowsCreated(databaseId, part, direction)
    case "row-moved":
      return runRowMoved(databaseId, part, direction)
    case "schema":
      return runSchema(databaseId, part, direction)
  }
}

function enqueue<T>(databaseId: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(databaseId) ?? Promise.resolve()
  const next = previous.then(task, task)
  queues.set(databaseId, next.catch(() => undefined))
  return next
}

/** Resolves when every undo and redo asked for so far is done. */
export async function historyIdle(): Promise<void> {
  await Promise.all(queues.values())
}

function entryOf(databaseId: string, entryId: number | undefined, from: "undo" | "redo"): Entry | undefined {
  const list = stacks(databaseId)[from]
  return entryId === undefined ? list.at(-1) : list.find((entry) => entry.id === entryId)
}

/** Undoing an older entry by id clears redo. Resolves true if anything was changed back. */
async function run(databaseId: string, direction: Direction, entryId?: number): Promise<boolean> {
  const from = direction
  const to = direction === "undo" ? "redo" : "undo"
  const found = stacks(databaseId)
  const first = entryOf(databaseId, entryId, from)
  if (!first) return false

  // For a slow undo the undo toast is closed early because the rows are already changing.
  // The timer also covers the wait for an entry that is still being saved.
  let progress: string | undefined
  const slow = setTimeout(() => {
    if (direction === "undo" && first.toastId !== undefined) client().dismiss(first.toastId)
    progress = client().busy?.(direction)
  }, SLOW_MS)
  const endProgress = () => {
    clearTimeout(slow)
    if (progress !== undefined) client().dismiss(progress)
  }

  await first.settled
  const entry = entryOf(databaseId, first.id, from)
  if (!entry) {
    endProgress()
    return false
  }
  const alone = entryId !== undefined && found[from].at(-1) !== entry
  const order = direction === "undo" ? [...entry.parts].reverse() : [...entry.parts]
  const applied: Part[] = []
  let kept = false
  let incomplete = false
  let rest: Part[] = []

  for (let index = 0; index < order.length; index++) {
    try {
      const result = await runPart(databaseId, order[index], direction)
      if (result.applied) applied.push(result.applied)
      kept ||= result.kept
      incomplete ||= result.incomplete === true
    } catch (error) {
      if (!(error instanceof TransientHistoryError)) {
        kept = true
        continue
      }
      if (error.run.applied) applied.push(error.run.applied)
      rest = [...(error.run.remaining ? [error.run.remaining] : []), ...order.slice(index + 1)]
      break
    }
  }
  endProgress()

  const list = found[from]
  const at = list.indexOf(entry)
  // The history was cleared while this ran. Do not add the entry back.
  if (at < 0) {
    publish(databaseId)
    return applied.length > 0
  }
  list.splice(at, 1)
  if (rest.length > 0) {
    // Temporary failure. The parts that did not run stay on the same stack.
    entry.parts = direction === "undo" ? [...rest].reverse() : rest
    list.splice(at, 0, entry)
    if (applied.length > 0) {
      const parts = direction === "undo" ? [...applied].reverse() : applied
      found[to].push({ ...entry, toastId: undefined, id: nextEntryId++, parts, state: "done", settled: Promise.resolve() })
    }
    publish(databaseId)
    client().say("failed", entry.label)
    return applied.length > 0
  }

  if (direction === "undo" && entry.toastId !== undefined) client().dismiss(entry.toastId)
  if (applied.length === 0) {
    publish(databaseId)
    client().say("nothing", entry.label)
    return false
  }

  const moved: Entry = { ...entry, toastId: undefined, parts: direction === "undo" ? [...applied].reverse() : applied, state: "done", settled: Promise.resolve() }
  if (alone) found.redo = []
  else found[to].push(moved)
  if (direction === "redo" || !alone) trim(databaseId)
  publish(databaseId)
  if (kept) client().say("partial", entry.label)
  if (incomplete) client().say("incomplete", entry.label)
  return true
}

export function undo(databaseId: string, entryId?: number): Promise<boolean> {
  return enqueue(databaseId, () => run(databaseId, "undo", entryId))
}

export function redo(databaseId: string): Promise<boolean> {
  return enqueue(databaseId, () => run(databaseId, "redo"))
}
