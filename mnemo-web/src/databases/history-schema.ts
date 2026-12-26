/** Turns the answer to a schema edit into undo and redo steps for the schema restore route. */

import type { DatabaseDto, SchemaPreviousDto, SchemaRestoreChange } from "@/api/types"

import { beginEntry, forgetEntry, hasUndoEntry, type Recorder, type SchemaStep, undo } from "./history"
import { isRecord } from "./model/schema"

type Json = Record<string, unknown>

const idOf = (value: unknown): string | null => (isRecord(value) && typeof value.id === "string" ? value.id : null)
const CONFIG_FIELDS = new Set(["format", "decimals", "currency", "unit", "hour12", "default"])

function find(list: readonly unknown[], id: string): Json | null {
  for (const element of list) if (idOf(element) === id && isRecord(element)) return element
  return null
}

/** Reads a field the way the restore route names it. Some fields are stored in `config`. */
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

/** Builds a restore call that changes the named fields from `from` to `to`. The `from` values are sent as expected. */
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

/** Empty when the edit changed nothing that history can restore. */
export function schemaSteps(previous: SchemaPreviousDto, after: DatabaseDto): SchemaStep[] {
  const steps: SchemaStep[] = []

  if (previous.title !== undefined) {
    steps.push({
      undo: { kind: "title", expect: after.title, set: previous.title },
      redo: { kind: "title", expect: previous.title, set: after.title },
    })
  }

  // A conversion to status assigns the same group to every ungrouped option.
  // Keep the ids with the type so even a large list fits in one restore step.
  const converted = new Map<string, Set<string>>()
  for (const { id, fields } of previous.properties ?? []) {
    const now = find(after.properties, id)
    const names = Object.keys(fields)
    const statusOptionIds: string[] = []
    if ("type" in fields && now?.type === "status") {
      const todo = new Set(optionsOf(now).filter((option) => isRecord(option) && option.group === "todo").map(idOf))
      for (const option of previous.options ?? []) {
        if (option.propertyId === id && option.fields.group === null && Object.keys(option.fields).length === 1 && todo.has(option.optionId)) {
          statusOptionIds.push(option.optionId)
        }
      }
      if (statusOptionIds.length > 0) converted.set(id, new Set(statusOptionIds))
    }
    steps.push(
      stepOf(
        ({ expect, set, clear }) => ({
          kind: "property",
          propertyId: id,
          expect,
          set,
          ...(clear.length > 0 ? { clear } : {}),
          ...(statusOptionIds.length > 0 ? { statusOptionIds } : {}),
        }),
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
    if (converted.get(propertyId)?.has(optionId)) continue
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

  // A cell edited after a type change is not restored. It can still use an option the change added.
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

/** The history entry for a schema request by the request's arguments. */
const entryOfRequest = new WeakMap<object, Recorder>()

/** Adds the request's answer to `recorder`'s entry instead of creating a new one. */
export function intoEntry<T extends object>(args: T, recorder: Recorder): T {
  entryOfRequest.set(args, recorder)
  return args
}

/** Runs several schema writes as one history entry. If one fails, the others are undone and the error is rethrown. */
export async function inOneEntry<T>(databaseId: string, label: string, run: (recorder: Recorder) => Promise<T>): Promise<T> {
  const recorder = beginEntry(databaseId, label)
  try {
    const result = await run(recorder)
    recorder.finish()
    return result
  } catch (error) {
    recorder.finish()
    await undo(databaseId, recorder.entryId)
    // A partly failed undo keeps the entry on the stack. The rest can still be undone.
    if (!hasUndoEntry(databaseId, recorder.entryId)) forgetEntry(databaseId, recorder.entryId)
    throw error
  }
}

/** `group` merges title edits close in time. `request` is the arguments `intoEntry` may have linked to an entry. */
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
