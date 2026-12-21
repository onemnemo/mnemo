/**
 * One undo and redo history per database, shared by every view of it in this window. No React and no HTTP
 * in here: the calls the parts make go through `HistoryApi`, which `use-history.ts` fills in. Nothing is
 * written to disk, so a reload empties every history.
 *
 * An entry is one user action. It is recorded when the action is sent, `pending`, so an undo pressed
 * before the answer waits for it, and each part settles on its own when its request answers. Undo and
 * redo send guarded writes that name what they expect to find, so a value edited since is kept.
 */

import type { SchemaRestoreChange, SchemaRestoreResultDto, TrashDatabaseRowsResultDto } from "@/api/types"

import type { BatchOutcome, DatabaseRow } from "./api"
import { batchToWire, UNDO_CHUNK_BYTES, UNDO_CHUNK_ROWS, type BatchRequest, type BatchWrite } from "./batch"
import type { CellValue } from "./model/cell"

export const MAX_ENTRIES = 100
export const MAX_CELL_CHANGES = 200_000

// ---- Parts -------------------------------------------------------------------------------------------

/** One cell of one row: what it held before an action and what the action left, both normalised. */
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

export interface RowPlace {
  readonly afterRowId?: string
  readonly beforeRowId?: string
}

/** A row an action made, with what it held then. Its undo leaves the row alone when it holds something else. */
export interface CreatedRow {
  readonly noteId: string
  readonly title: string
  readonly values: Readonly<Record<string, CellValue>>
}

/** One schema change with the call that undoes it and the call that redoes it. */
export interface SchemaStep {
  readonly undo: SchemaRestoreChange
  readonly redo: SchemaRestoreChange
}

export type Part =
  | { readonly kind: "cells"; readonly cells: readonly CellChange[]; readonly titles: readonly TitleChange[] }
  | { readonly kind: "rows-created"; readonly rows: readonly CreatedRow[]; readonly batchIds: readonly string[] }
  | { readonly kind: "rows-trashed"; readonly noteIds: readonly string[]; readonly batchIds: readonly string[] }
  /** `fromKey` and `toKey` are the row's sort keys before and after the move. */
  | { readonly kind: "row-moved"; readonly noteId: string; readonly back: RowPlace; readonly forward: RowPlace; readonly fromKey: string; readonly toKey: string }
  | { readonly kind: "schema"; readonly steps: readonly SchemaStep[] }

export interface Entry {
  readonly id: number
  readonly label: string
  parts: Part[]
  state: "pending" | "done"
  group?: string
  /** The toast that offers this entry's undo, closed when the entry is undone by any path. */
  toastId?: string
  /** When a grouped entry last took an edit, in ms. */
  touched?: number
  /** Settles when the entry has finished recording, so an undo can wait for it. */
  settled: Promise<void>
}

/** What the history calls. Everything else in this file is plain data. */
export interface HistoryApi {
  batch(databaseId: string, request: BatchRequest): Promise<BatchOutcome>
  trash(databaseId: string, noteIds: readonly string[], expect?: Readonly<Record<string, CreatedRow>>): Promise<TrashDatabaseRowsResultDto>
  restoreBatch(batchId: string): Promise<{ pendingCount: number }>
  restoreSchema(databaseId: string, changes: readonly SchemaRestoreChange[]): Promise<SchemaRestoreResultDto>
  moveRow(databaseId: string, noteId: string, place: RowPlace): Promise<DatabaseRow>
  /** The sort key of a row, read from the host when the row is not cached. Null when the row is gone. */
  sortKeyOf(databaseId: string, noteId: string): Promise<string | null>
  /** Closes a toast. */
  dismiss(toastId: string): void
  /** Says an undo or redo is still running. Returns the id of the toast that says so. */
  busy?(direction: "undo" | "redo"): string
  /** Tells the person what happened when something was not undone as asked. */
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

/** Ties a toast to an entry, so undoing the entry another way closes it. */
export function attachToast(databaseId: string, entryId: number, toastId: string): void {
  const entry = stacks(databaseId).undo.find((candidate) => candidate.id === entryId)
  if (entry) entry.toastId = toastId
  else api?.dismiss(toastId)
}

/** The id of the newest entry on the undo stack, or null. */
export function newestEntryId(databaseId: string): number | null {
  return stacks(databaseId).undo.at(-1)?.id ?? null
}

/** Whether the entry is still on the undo stack. */
export function hasUndoEntry(databaseId: string, entryId: number): boolean {
  return stacks(databaseId).undo.some((entry) => entry.id === entryId)
}

/** Takes an entry off both stacks without running it, for an action that was rolled back and is not to be redone. */
export function forgetEntry(databaseId: string, entryId: number): void {
  const found = stacks(databaseId)
  found.undo = found.undo.filter((entry) => entry.id !== entryId)
  found.redo = found.redo.filter((entry) => entry.id !== entryId)
  publish(databaseId)
}

/** Empties one database's history, for an edit that cannot be undone and would make the entries lie. */
export function clearHistory(databaseId: string): void {
  const found = stacks(databaseId)
  for (const entry of found.undo) closeToast(entry)
  found.undo = []
  found.redo = []
  publish(databaseId)
}

/** An entry that leaves the stack without being undone has no use for its toast. */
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

/** Edits of one group within this long merge into one entry. */
const GROUP_MS = 3000

type SchemaPart = Extract<Part, { kind: "schema" }>

/**
 * One step that undoes two title edits and one that redoes both, or null for any other pair. The undo puts
 * back what the first edit replaced and expects what the last one left. The redo is the other way round.
 */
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
  /** Adds a part whose request has succeeded. */
  add(part: Part): void
  /** The action is over. An entry with no part goes. */
  finish(): void
  /** The action failed and nothing of it stays. */
  cancel(): void
}

/**
 * Records an action as a pending entry on the undo stack and clears redo. Consecutive edits with the same
 * `group` merge into the newest entry when each is one title edit: it keeps its first undo and takes the
 * last redo.
 */
export function beginEntry(databaseId: string, label: string, options?: { group?: string }): Recorder {
  const found = stacks(databaseId)
  let release: () => void = () => undefined
  const settled = new Promise<void>((resolve) => (release = resolve))
  const entry: Entry = { id: nextEntryId++, label, parts: [], state: "pending", settled, ...(options?.group === undefined ? {} : { group: options.group }) }
  const merge = options?.group !== undefined ? found.undo.at(-1) : undefined
  const mergeable =
    merge !== undefined && merge.state === "done" && merge.group === options?.group && Date.now() - (merge.touched ?? 0) < GROUP_MS ? merge : undefined
  found.undo.push(entry)
  found.redo = []
  publish(databaseId)
  let over = false

  const remove = () => {
    const at = found.undo.indexOf(entry)
    if (at >= 0) found.undo.splice(at, 1)
    closeToast(entry)
  }

  return {
    entryId: entry.id,
    add(part) {
      if (over) return
      if (mergeable && mergeable.parts.length === 1) {
        const last = mergeable.parts[0]
        const merged = last.kind === "schema" && part.kind === "schema" ? mergeSteps(last, part) : null
        if (merged) {
          mergeable.parts = [merged]
          mergeable.touched = Date.now()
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

/** An undo or redo that takes longer than this says it is running. */
const SLOW_MS = 400

interface PartRun {
  /** What went through, as a part the other direction can run. Null when nothing did. */
  applied: Part | null
  /** What did not run because the call failed for a reason worth trying again. */
  remaining: Part | null
  /** The part (or some of it) was left because it no longer fits. */
  kept: boolean
  /** A restore left rows pending. */
  incomplete?: boolean
  /** The row went back to a place it had before, under a new sort key. */
  rekeyed?: { readonly noteId: string; readonly was: string; readonly now: string }
}

/** A 5xx, a network error or anything else that is not a stale answer. */
export class TransientHistoryError extends Error {
  readonly run: PartRun
  constructor(run: PartRun, cause: unknown) {
    super("The history could not finish a change.", { cause })
    this.name = "TransientHistoryError"
    this.run = run
  }
}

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

/** Splits the writes of one undo or redo into calls of at most 5,000 rows and 8 MB. */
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

/** Restores each batch on its own, so one that is gone does not hold back the others. One that may work later stays to be tried again. */
async function restoreBatches(part: Extract<Part, { kind: "rows-trashed" | "rows-created" }>): Promise<PartRun> {
  const restored: string[] = []
  const later: string[] = []
  let pending = 0
  let failure: unknown = null
  for (const batchId of part.batchIds) {
    try {
      pending += (await client().restoreBatch(batchId)).pendingCount
      restored.push(batchId)
    } catch (error) {
      if (isClientError(error)) continue
      later.push(batchId)
      failure = error
    }
  }
  const run: PartRun = {
    applied: restored.length > 0 ? { ...part, batchIds: restored } : null,
    remaining: later.length > 0 ? { ...part, batchIds: later } : null,
    kept: restored.length + later.length !== part.batchIds.length,
    incomplete: pending > 0,
  }
  if (run.remaining) throw new TransientHistoryError(run, failure)
  return run
}

async function runRowsTrashed(databaseId: string, part: Extract<Part, { kind: "rows-trashed" }>, direction: Direction): Promise<PartRun> {
  if (direction === "undo") return restoreBatches(part)
  try {
    const answer = await client().trash(databaseId, part.noteIds)
    const taken = new Set(answer.action.entries.map((entry) => entry.itemId))
    const noteIds = part.noteIds.filter((id) => taken.has(id))
    const kept = noteIds.length !== part.noteIds.length
    if (noteIds.length === 0) return { applied: null, remaining: null, kept }
    return { applied: { kind: "rows-trashed", noteIds, batchIds: [answer.action.batchId] }, remaining: null, kept }
  } catch (error) {
    if (isClientError(error)) return { applied: null, remaining: null, kept: true }
    throw new TransientHistoryError({ applied: null, remaining: part, kept: false }, error)
  }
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

/**
 * A row put back in a place gets a new sort key there, so the other moves of the row that start or end at
 * that place have to name the new key.
 */
function rekey(part: Part, { noteId, was, now }: NonNullable<PartRun["rekeyed"]>): Part {
  if (part.kind !== "row-moved" || part.noteId !== noteId) return part
  return { ...part, fromKey: part.fromKey === was ? now : part.fromKey, toKey: part.toKey === was ? now : part.toKey }
}

async function runRowMoved(databaseId: string, part: Extract<Part, { kind: "row-moved" }>, direction: Direction): Promise<PartRun> {
  try {
    const [expected, target] = direction === "undo" ? [part.toKey, part.fromKey] : [part.fromKey, part.toKey]
    // A later move, here or elsewhere, wins over this undo.
    if ((await client().sortKeyOf(databaseId, part.noteId)) !== expected) return { applied: null, remaining: null, kept: true }
    const { sortKey } = await client().moveRow(databaseId, part.noteId, direction === "undo" ? part.back : part.forward)
    const rekeyed = { noteId: part.noteId, was: target, now: sortKey }
    return { applied: rekey(part, rekeyed), remaining: null, kept: false, rekeyed }
  } catch (error) {
    if (isClientError(error)) return { applied: null, remaining: null, kept: true }
    throw new TransientHistoryError({ applied: null, remaining: part, kept: false }, error)
  }
}

async function runSchema(databaseId: string, part: Extract<Part, { kind: "schema" }>, direction: Direction): Promise<PartRun> {
  // Undo walks the steps back to front, so a later change to a field is put back before an earlier one.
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

function entryOf(databaseId: string, entryId: number | undefined, from: "undo" | "redo"): Entry | undefined {
  const list = stacks(databaseId)[from]
  return entryId === undefined ? list.at(-1) : list.find((entry) => entry.id === entryId)
}

/**
 * Undoes the newest entry, or the one named (which is then undone alone, and redo is cleared). Redo does
 * the newest entry of the redo stack. Resolves true when something was put back.
 */
async function run(databaseId: string, direction: Direction, entryId?: number): Promise<boolean> {
  const from = direction
  const to = direction === "undo" ? "redo" : "undo"
  const found = stacks(databaseId)
  const first = entryOf(databaseId, entryId, from)
  if (!first) return false

  // A long run shows that it is running, and the offer to undo it goes as the rows start to change.
  // The wait for an entry that is still being saved counts too.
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
  let order = direction === "undo" ? [...entry.parts].reverse() : [...entry.parts]
  let applied: Part[] = []
  let kept = false
  let incomplete = false
  let rest: Part[] = []

  for (let index = 0; index < order.length; index++) {
    try {
      const result = await runPart(databaseId, order[index], direction)
      const { rekeyed } = result
      if (rekeyed) {
        for (const other of [...found.undo, ...found.redo]) other.parts = other.parts.map((part) => rekey(part, rekeyed))
        order = order.map((part) => rekey(part, rekeyed))
        applied = applied.map((part) => rekey(part, rekeyed))
      }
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
  // The history was emptied while this ran: nothing of it comes back.
  if (at < 0) {
    publish(databaseId)
    return applied.length > 0
  }
  list.splice(at, 1)
  if (rest.length > 0) {
    // The call failed for a reason that may pass: what did not run stays where it was.
    entry.parts = direction === "undo" ? [...rest].reverse() : rest
    list.splice(at, 0, entry)
    if (applied.length > 0) found[to].push({ ...entry, toastId: undefined, id: nextEntryId++, parts: direction === "undo" ? [...applied].reverse() : applied, state: "done", settled: Promise.resolve() })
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
