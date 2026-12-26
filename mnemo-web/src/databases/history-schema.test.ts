import { afterEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto } from "@/api/types"

import { beginEntry, entriesForTests, resetHistoryForTests, setHistoryApi, type HistoryApi } from "./history"
import { inOneEntry, intoEntry, recordSchemaEdit, schemaSteps } from "./history-schema"

afterEach(() => resetHistoryForTests())

const database = (patch: Partial<DatabaseDto>): DatabaseDto =>
  ({
    id: "db",
    title: "T",
    placement: "inline",
    hostNoteId: "h",
    isLive: true,
    properties: [],
    views: [],
    createdAt: "",
    updatedAt: "",
    ...patch,
  }) as DatabaseDto

describe("schemaSteps", () => {
  it("turns a title change into a title step each way", () => {
    const [step] = schemaSteps({ title: "Old" }, database({ title: "New" }))
    expect(step.undo).toEqual({ kind: "title", expect: "New", set: "Old" })
    expect(step.redo).toEqual({ kind: "title", expect: "Old", set: "New" })
  })

  it("reads a property field and a config field from the database it left", () => {
    const after = database({ properties: [{ id: "p1", name: "B", type: "number", config: { format: "percent" } }] as never })
    const [step] = schemaSteps({ properties: [{ id: "p1", fields: { name: "A", format: null } }] }, after)
    expect(step.undo).toMatchObject({ kind: "property", propertyId: "p1", expect: { name: "B", format: "percent" }, set: { name: "A" }, clear: ["format"] })
    expect(step.redo).toMatchObject({ kind: "property", propertyId: "p1", expect: { name: "A", format: null }, set: { name: "B", format: "percent" } })
  })

  it("puts a unit and a description back as they were, both ways", () => {
    const after = database({ properties: [{ id: "p1", name: "Budget", description: "Without tax", type: "number", config: { format: "currency", currency: "NOK", unit: "h" } }] as never })
    const [step] = schemaSteps({ properties: [{ id: "p1", fields: { description: null, format: "unit", currency: null, unit: "km" } }] }, after)
    expect(step.undo).toMatchObject({
      expect: { description: "Without tax", format: "currency", currency: "NOK", unit: "h" },
      set: { format: "unit", unit: "km" },
      clear: ["description", "currency"],
    })
    expect(step.redo).toMatchObject({
      expect: { description: null, format: "unit", currency: null, unit: "km" },
      set: { description: "Without tax", format: "currency", currency: "NOK", unit: "h" },
    })
  })

  it("expects the option's predecessor for a move and deletes what an edit added", () => {
    const after = database({
      properties: [{ id: "p1", name: "S", type: "select", config: { options: [{ id: "o1", name: "x" }, { id: "o2", name: "y" }] } }] as never,
    })
    const steps = schemaSteps({ options: [{ propertyId: "p1", optionId: "o2", fields: { afterOptionId: null } }], addedOptions: [{ propertyId: "p1", optionId: "o2" }], addedProperties: ["p9"] }, after)
    expect(steps[1].redo).toMatchObject({ kind: "option", optionId: "o2", set: { afterOptionId: "o1" } })
    expect(steps[0].undo).toMatchObject({ kind: "property", propertyId: "p9", set: { deleted: true } })
    expect(steps[2].undo).toMatchObject({ kind: "option", optionId: "o2", set: { deleted: true } })
    expect(steps[2].redo).toMatchObject({ set: { deleted: false } })
  })

  it.each([999, 1000])("keeps the type change and %i new status groups in one guarded step", (count) => {
    const ids = Array.from({ length: count }, (_, index) => "opt" + String(index).padStart(5, "0"))
    const options = ids.map((id) => ({ id, group: "todo" }))
    const after = database({ properties: [{ id: "p1", type: "status", config: { options } }] })
    const steps = schemaSteps({
      properties: [{ id: "p1", fields: { type: "select" } }],
      options: ids.map((optionId) => ({ propertyId: "p1", optionId, fields: { group: null } })),
    }, after)

    expect(steps).toHaveLength(1)
    expect(steps[0].undo).toMatchObject({ kind: "property", expect: { type: "status" }, set: { type: "select" }, statusOptionIds: ids })
    expect(steps[0].redo).toMatchObject({ kind: "property", expect: { type: "select" }, set: { type: "status" }, statusOptionIds: ids })
  })

  it("keeps the options a type change made", () => {
    const after = database({
      properties: [{ id: "p1", name: "S", type: "select", config: { options: [{ id: "o1", name: "x" }] } }] as never,
    })
    const steps = schemaSteps({ properties: [{ id: "p1", fields: { type: "text" } }], addedOptions: [{ propertyId: "p1", optionId: "o1" }] }, after)
    expect(steps).toHaveLength(1)
    expect(steps[0].undo).toMatchObject({ kind: "property", propertyId: "p1", expect: { type: "select" }, set: { type: "text" } })
  })

  it("restores the cells a type change rewrote", () => {
    const after = database({ properties: [{ id: "p1", name: "S", type: "select", config: {} }] as never })
    const before = { r1: { t: "text", v: " x " } }
    const now = { r1: { t: "select", v: "o1" } }
    const steps = schemaSteps({ properties: [{ id: "p1", fields: { type: "text" } }], cells: [{ propertyId: "p1", before, after: now }] }, after)
    expect(steps[1].undo).toEqual({ kind: "cells", propertyId: "p1", type: "text", expect: now, set: before })
    expect(steps[1].redo).toEqual({ kind: "cells", propertyId: "p1", type: "select", expect: before, set: now })
  })

  it("puts a removed view back at its index and removes an added one by name", () => {
    const view = { id: "v1", name: "Board", layout: "board" }
    const added = { id: "v2", name: "New", layout: "table" }
    const steps = schemaSteps({ removedViews: [{ index: 1, view }], addedViews: ["v2"] }, database({ views: [added] as never }))
    expect(steps[0].undo).toEqual({ kind: "view-insert", view, index: 1 })
    expect(steps[0].redo).toEqual({ kind: "view-remove", viewId: "v1", expect: { name: "Board" } })
    expect(steps[1].undo).toEqual({ kind: "view-remove", viewId: "v2", expect: { name: "New" } })
    expect(steps[1].redo).toMatchObject({ kind: "view-insert", index: 0 })
  })
})

describe("recordSchemaEdit", () => {
  it("records nothing when the answer carries no previous or no change", () => {
    recordSchemaEdit("db", "View", database({}))
    recordSchemaEdit("db", "View", { ...database({}), previous: {} })
    expect(entriesForTests("db").undo).toHaveLength(0)
  })

  it("records one entry for one edit", () => {
    recordSchemaEdit("db", "Title", { ...database({ title: "New" }), previous: { title: "Old" } })
    expect(entriesForTests("db").undo).toHaveLength(1)
  })
})

describe("one entry for several schema edits", () => {
  const viewEdit = (name: string, before: string) => ({ ...database({ views: [{ id: "v1", name }] as never }), previous: { views: [{ id: "v1", fields: { name: before } }] } })

  it("records an edit whose request was marked as a part of that entry", () => {
    const recorder = beginEntry("db", "Move")
    const request = intoEntry({ databaseId: "db" }, recorder)
    recordSchemaEdit("db", "View", viewEdit("B", "A"), { request })
    // Another request answered at the same time gets an entry of its own.
    recordSchemaEdit("db", "View", viewEdit("C", "B"), { request: { databaseId: "db" } })
    recorder.add({ kind: "row-moved", noteId: "r1", viewId: "v1", before: "k0", after: "k" })
    recorder.finish()
    const entries = entriesForTests("db").undo
    expect(entries.map((entry) => entry.label)).toEqual(["Move", "View"])
    expect(entries[0].parts.map((part) => part.kind)).toEqual(["schema", "row-moved"])
  })

  it("keeps two entries apart when their requests overlap", async () => {
    let finishFirst: () => void = () => undefined
    const first = inOneEntry("db", "Property", async (entry) => {
      recordSchemaEdit("db", "View", viewEdit("B", "A"), { request: intoEntry({}, entry) })
      await new Promise<void>((resolve) => (finishFirst = resolve))
    })
    const second = inOneEntry("db", "Property", async (entry) => {
      recordSchemaEdit("db", "View", viewEdit("C", "B"), { request: intoEntry({}, entry) })
      finishFirst()
      await first
      recordSchemaEdit("db", "View", viewEdit("D", "C"), { request: intoEntry({}, entry) })
    })
    await second
    // An edit after both are over still gets its own entry.
    recordSchemaEdit("db", "View", viewEdit("E", "D"))
    expect(entriesForTests("db").undo.map((entry) => entry.parts.length)).toEqual([1, 2, 1])
  })

  it("merges two edits into one entry and drops it if the second fails", async () => {
    await inOneEntry("db", "View", async (entry) => {
      recordSchemaEdit("db", "View", viewEdit("B", "A"), { request: intoEntry({}, entry) })
      recordSchemaEdit("db", "View", viewEdit("C", "B"), { request: intoEntry({}, entry) })
    })
    expect(entriesForTests("db").undo).toHaveLength(1)
    expect(entriesForTests("db").undo[0].parts).toHaveLength(2)

    const restoreSchema = vi.fn(async (_id: string, changes: readonly unknown[]) => ({ database: {} as never, applied: changes.map((_, index) => index), skipped: [] }))
    setHistoryApi({ restoreSchema, dismiss: vi.fn(), say: vi.fn() } as unknown as HistoryApi)
    const failure = new Error("refused")
    await expect(
      inOneEntry("db", "View", async (entry) => {
        recordSchemaEdit("db", "View", viewEdit("D", "C"), { request: intoEntry({}, entry) })
        throw failure
      }),
    ).rejects.toBe(failure)
    expect(restoreSchema).toHaveBeenCalledTimes(1)
    expect(restoreSchema.mock.calls[0][1]).toEqual([{ kind: "view", viewId: "v1", expect: { name: "D" }, set: { name: "C" } }])
    expect(entriesForTests("db").undo).toHaveLength(1)
    expect(entriesForTests("db").redo).toHaveLength(0)
  })

  it("leaves a failed action undoable when putting it back fails too", async () => {
    const restoreSchema = vi.fn(async () => {
      throw new Error("offline")
    })
    setHistoryApi({ restoreSchema, dismiss: vi.fn(), say: vi.fn() } as unknown as HistoryApi)
    await expect(
      inOneEntry("db", "View", async (entry) => {
        recordSchemaEdit("db", "View", viewEdit("B", "A"), { request: intoEntry({}, entry) })
        throw new Error("refused")
      }),
    ).rejects.toThrow("refused")
    expect(restoreSchema).toHaveBeenCalledTimes(1)
    expect(entriesForTests("db").undo).toHaveLength(1)
    expect(entriesForTests("db").undo[0].parts).toHaveLength(1)
  })
})
