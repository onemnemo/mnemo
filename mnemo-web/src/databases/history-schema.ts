/**
 * Turns what a schema edit answered, its `previous` fields and the database it left, into the steps that
 * undo and redo it through the schema restore route. Pure data, no HTTP.
 */

import type { DatabaseDto, SchemaPreviousDto, SchemaRestoreChange } from "@/api/types"

import { beginEntry, forgetEntry, hasUndoEntry, type Recorder, type SchemaStep, undo } from "./history"

type Json = Record<string, unknown>

const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)
const idOf = (value: unknown): string | null => (isRecord(value) && typeof value.id === "string" ? value.id : null)
const CONFIG_FIELDS = new Set(["format", "decimals", "currency", "unit", "hour12", "default"])

function find(list: readonly unknown[], id: string): Json | null {
  for (const element of list) if (idOf(element) === id && isRecord(element)) return element
  return null
}

/** A property field as the restore route reads it: its own keys, and a few of `config`. */
function propertyField(property: Json | null, field: string): unknown {
  if (!property) return null
  const holder = CONFIG_FIELDS.has(field) ? (isRecord(property.config) ? property.config : null) : property
  return holder?.[field] ?? null
}

function optionsOf(property: Json | null): unknown[] {
  return property && isRecord(property.config) && Array.isArray(property.config.options) ? property.config.options : []
}

function predecessor(options: readonly unknown[], optionId: string): string | null {
  const at = options.findIndex((option) => idOf(option) === optionId)
  return at <= 0 ? null : idOf(options[at - 1])
}

interface Fields {
  readonly expect: Json
  readonly set: Json
  readonly clear: string[]
}

/** The call that makes `fields` hold `to`, expecting `from`, for the fields whose values are given. */
function fieldCall(names: readonly string[], from: (name: string) => unknown, to: (name: string) => unknown): Fields {
  const expect: Json = {}
  const set: Json = {}
  const clear: string[] = []
  for (const name of names) {
    expect[name] = from(name) ?? null
    const next = to(name)
    if (next === null || next === undefined) clear.push(name)
    else set[name] = next
  }
  return { expect, set, clear }
}

function stepOf(make: (fields: Fields) => SchemaRestoreChange, names: readonly string[], before: (name: string) => unknown, after: (name: string) => unknown): SchemaStep {
  return { undo: make(fieldCall(names, after, before)), redo: make(fieldCall(names, before, after)) }
}

/** The steps of one answered edit. Empty when the edit changed nothing the history can put back. */
export function schemaSteps(previous: SchemaPreviousDto, after: DatabaseDto): SchemaStep[] {
  const steps: SchemaStep[] = []

  if (previous.title !== undefined) {
    steps.push({
      undo: { kind: "title", expect: after.title, set: previous.title },
      redo: { kind: "title", expect: previous.title, set: after.title },
    })
  }

  for (const { id, fields } of previous.properties ?? []) {
    const now = find(after.properties, id)
    const names = Object.keys(fields)
    steps.push(
      stepOf(
        ({ expect, set, clear }) => ({ kind: "property", propertyId: id, expect, set, ...(clear.length > 0 ? { clear } : {}) }),
        names,
        (name) => fields[name],
        (name) => propertyField(now, name),
      ),
    )
  }

  for (const id of previous.addedProperties ?? []) {
    steps.push({
      undo: { kind: "property", propertyId: id, expect: {}, set: { deleted: true } },
      redo: { kind: "property", propertyId: id, expect: { deleted: true }, set: { deleted: false } },
    })
  }

  for (const { propertyId, optionId, fields } of previous.options ?? []) {
    const options = optionsOf(find(after.properties, propertyId))
    const now = find(options, optionId)
    const names = Object.keys(fields)
    steps.push(
      stepOf(
        ({ expect, set, clear }) => ({ kind: "option", propertyId, optionId, expect, set, ...(clear.length > 0 ? { clear } : {}) }),
        names,
        (name) => fields[name],
        (name) => (name === "afterOptionId" ? predecessor(options, optionId) : (now?.[name] ?? null)),
      ),
    )
  }

  for (const { propertyId, before, after: now } of previous.cells ?? []) {
    const from = previous.properties?.find(({ id }) => id === propertyId)?.fields.type
    const to = propertyField(find(after.properties, propertyId), "type")
    if (typeof from !== "string" || typeof to !== "string") continue
    steps.push({
      undo: { kind: "cells", propertyId, type: from, expect: now, set: before },
      redo: { kind: "cells", propertyId, type: to, expect: before, set: now },
    })
  }

  // A cell edited after the type change is not put back, so it can still name an option the change made.
  const retyped = new Set((previous.properties ?? []).filter(({ fields }) => "type" in fields).map(({ id }) => id))
  for (const { propertyId, optionId } of previous.addedOptions ?? []) {
    if (retyped.has(propertyId)) continue
    steps.push({
      undo: { kind: "option", propertyId, optionId, expect: {}, set: { deleted: true } },
      redo: { kind: "option", propertyId, optionId, expect: { deleted: true }, set: { deleted: false } },
    })
  }

  for (const { id, fields } of previous.views ?? []) {
    const now = find(after.views, id)
    const names = Object.keys(fields)
    steps.push(
      stepOf(
        ({ expect, set, clear }) => ({ kind: "view", viewId: id, expect, set, ...(clear.length > 0 ? { clear } : {}) }),
        names,
        (name) => fields[name],
        (name) => now?.[name] ?? null,
      ),
    )
  }

  for (const { index, view } of previous.removedViews ?? []) {
    const name = isRecord(view) ? (view.name ?? null) : null
    const id = idOf(view)
    if (id === null) continue
    steps.push({
      undo: { kind: "view-insert", view, index },
      redo: { kind: "view-remove", viewId: id, expect: { name } },
    })
  }

  for (const id of previous.addedViews ?? []) {
    const view = find(after.views, id)
    if (!view) continue
    steps.push({
      undo: { kind: "view-remove", viewId: id, expect: { name: view.name ?? null } },
      redo: { kind: "view-insert", view, index: after.views.findIndex((candidate) => idOf(candidate) === id) },
    })
  }

  return steps
}

/** The entry a schema request's answer goes into, by the request's arguments. */
const entryOfRequest = new WeakMap<object, Recorder>()

/** Marks a schema request so what it answers is a part of `recorder`'s entry instead of an entry of its own. */
export function intoEntry<T extends object>(args: T, recorder: Recorder): T {
  entryOfRequest.set(args, recorder)
  return args
}

/**
 * Runs several schema writes as one history entry. When one of them fails, what the others did is undone
 * through the entry and the error is thrown on.
 */
export async function inOneEntry<T>(databaseId: string, label: string, run: (recorder: Recorder) => Promise<T>): Promise<T> {
  const recorder = beginEntry(databaseId, label)
  try {
    const result = await run(recorder)
    recorder.finish()
    return result
  } catch (error) {
    recorder.finish()
    await undo(databaseId, recorder.entryId)
    // An undo that stopped partway leaves the entry on the stack, so the rest can still be undone.
    if (!hasUndoEntry(databaseId, recorder.entryId)) forgetEntry(databaseId, recorder.entryId)
    throw error
  }
}

/**
 * Records an answered schema edit as one entry. `group` merges title edits made shortly after each other. `request` is
 * the request's arguments, which `intoEntry` may have tied to an entry already open.
 */
export function recordSchemaEdit(databaseId: string, label: string, answer: DatabaseDto, options?: { group?: string; request?: object }): void {
  if (!answer.previous) return
  const steps = schemaSteps(answer.previous, answer)
  if (steps.length === 0) return
  const into = options?.request ? entryOfRequest.get(options.request) : undefined
  if (into) {
    into.add({ kind: "schema", steps })
    return
  }
  const recorder = beginEntry(databaseId, label, options)
  recorder.add({ kind: "schema", steps })
  recorder.finish()
}
