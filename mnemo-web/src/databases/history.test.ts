import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { SchemaRestoreResultDto, TrashDatabaseRowsResultDto } from "@/api/types"

import type { BatchOutcome } from "./api"
import type { BatchRequest } from "./batch"
import {
  attachToast,
  beginEntry,
  chunkWrites,
  clearHistory,
  entriesForTests,
  getSnapshot,
  MAX_ENTRIES,
  redo,
  resetHistoryForTests,
  setHistoryApi,
  undo,
  type CellChange,
  type HistoryApi,
  type Part,
} from "./history"
import type { CellValue } from "./model/cell"

const text = (value: string) => ({ kind: "text" as const, tag: "text" as const, value })
const change = (noteId: string, propertyId: string, before: CellValue | null, after: CellValue | null): CellChange => ({ noteId, propertyId, before, after })
const cellsOf = (cells: CellChange[]): Part => ({ kind: "cells", cells, titles: [] })
const cellsPart = (...cells: CellChange[]): Part => cellsOf(cells)

function outcome(skipped: BatchOutcome["skipped"] = []): BatchOutcome {
  return { rows: [], created: [], previous: [], skipped, refetch: false }
}

function trashAnswer(ids: string[], batchId = "b-new"): TrashDatabaseRowsResultDto {
  return {
    action: { batchId, entries: ids.map((id) => ({ itemId: id }) as never), skippedCount: 0 },
    skipped: [],
    changed: [],
  }
}

class Fake implements HistoryApi {
  batches: BatchRequest[] = []
  said: string[] = []
  batch = vi.fn(async (_id: string, request: BatchRequest) => {
    this.batches.push(request)
    return outcome()
  })
  trash = vi.fn(async (_id: string, ids: readonly string[]) => trashAnswer([...ids]))
  restoreBatch = vi.fn<HistoryApi["restoreBatch"]>(async (batchId) => ({
    pendingCount: 0,
    results: [{ itemId: batchId === "x" ? "a" : batchId === "y" ? "b" : "n1", outcome: "restored" }],
  }))
  restoreSchema = vi.fn(async (_id: string, changes: readonly unknown[]): Promise<SchemaRestoreResultDto> => ({ database: {} as never, applied: changes.map((_, i) => i), skipped: [] }))
  /** Row keys by `noteId/viewId`. */
  places = new Map<string, string | null>([["n1/v1", "k1"]])
  restorePlace = vi.fn(async (_id: string, noteId: string, viewId: string, expect: string | null, set: string | null) => {
    if ((this.places.get(`${noteId}/${viewId}`) ?? null) !== expect) throw Object.assign(new Error("moved"), { status: 409 })
    this.places.set(`${noteId}/${viewId}`, set)
  })
  dismiss = vi.fn()
  say = vi.fn((message: string) => void this.said.push(message))
}

let fake: Fake

beforeEach(() => {
  fake = new Fake()
  setHistoryApi(fake)
})

afterEach(() => resetHistoryForTests())

function record(databaseId: string, label: string, ...parts: Part[]) {
  const recorder = beginEntry(databaseId, label)
  for (const part of parts) recorder.add(part)
  recorder.finish()
  return recorder.entryId
}

describe("recording", () => {
  it("makes a pending entry that finishes into the undo stack and clears redo", async () => {
    record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    await undo("d1")
    expect(getSnapshot("d1").canRedo).toBe(true)

    const recorder = beginEntry("d1", "Cell")
    expect(entriesForTests("d1").undo.at(-1)?.state).toBe("pending")
    expect(getSnapshot("d1").canRedo).toBe(false)
    recorder.add(cellsPart(change("n1", "p1", null, text("b"))))
    recorder.finish()
    expect(entriesForTests("d1").undo.at(-1)?.state).toBe("done")
  })

  it("drops an entry whose parts all failed and one that was cancelled", () => {
    const empty = beginEntry("d1", "Cell")
    empty.finish()
    const cancelled = beginEntry("d1", "Cell")
    cancelled.add(cellsPart(change("n1", "p1", null, text("a"))))
    cancelled.cancel()
    expect(getSnapshot("d1").canUndo).toBe(false)
  })

  it("keeps 100 entries and drops the oldest first", () => {
    for (let i = 0; i < MAX_ENTRIES + 5; i++) record("d1", "Cell", cellsPart(change(`n${i}`, "p1", null, text("a"))))
    const { undo: stack } = entriesForTests("d1")
    expect(stack).toHaveLength(MAX_ENTRIES)
    expect(stack[0].parts[0]).toMatchObject({ cells: [{ noteId: "n5" }] })
  })

  it("keeps at most 200,000 cell changes, newest entry always", () => {
    const big = (noteId: string, count: number) => cellsOf(Array.from({ length: count }, (_, i) => change(noteId, `p${i}`, null, text("a"))))
    record("d1", "Paste", big("a", 150_000))
    record("d1", "Paste", big("b", 120_000))
    const { undo: stack } = entriesForTests("d1")
    expect(stack).toHaveLength(1)
    expect(stack[0].parts[0]).toMatchObject({ cells: expect.arrayContaining([expect.objectContaining({ noteId: "b" })]) })
  })

  it("is emptied by clearHistory", () => {
    record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    clearHistory("d1")
    expect(getSnapshot("d1")).toMatchObject({ canUndo: false, canRedo: false })
  })

  it("merges consecutive title edits of one group so the undo expects the last title and sets the first", () => {
    const edit = (from: string, to: string) => ({ undo: { kind: "title" as const, expect: to, set: from }, redo: { kind: "title" as const, expect: from, set: to } })
    for (const [from, to] of [["Old", "A"], ["A", "AB"], ["AB", "ABC"]]) {
      const recorder = beginEntry("d1", "Title", { group: "title" })
      recorder.add({ kind: "schema", steps: [edit(from, to)] })
      recorder.finish()
    }
    const { undo: stack } = entriesForTests("d1")
    expect(stack).toHaveLength(1)
    expect(stack[0].parts[0]).toMatchObject({ steps: [{ undo: { expect: "ABC", set: "Old" }, redo: { expect: "Old", set: "ABC" } }] })
  })

  it("does not merge title edits after the group's time has passed", () => {
    vi.useFakeTimers()
    try {
      const title = (from: string, to: string) => ({ undo: { kind: "title" as const, expect: to, set: from }, redo: { kind: "title" as const, expect: from, set: to } })
      for (const [from, to] of [["Old", "A"], ["A", "B"]]) {
        const recorder = beginEntry("d1", "Title", { group: "title" })
        recorder.add({ kind: "schema", steps: [title(from, to)] })
        recorder.finish()
        vi.advanceTimersByTime(5000)
      }
      expect(entriesForTests("d1").undo).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("keeps the undo stack free of empty entries after a merge", () => {
    const title = (from: string, to: string) => ({ undo: { kind: "title" as const, expect: to, set: from }, redo: { kind: "title" as const, expect: from, set: to } })
    for (const [from, to] of [["Old", "A"], ["A", "B"]]) {
      const recorder = beginEntry("d1", "Title", { group: "title" })
      recorder.add({ kind: "schema", steps: [title(from, to)] })
      recorder.finish()
    }
    expect(entriesForTests("d1").undo.map((entry) => entry.parts.length)).toEqual([1])
  })
})

describe("toasts", () => {
  it("closes the toast of an entry when the entry is undone, by any path", async () => {
    const id = record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    attachToast("d1", id, "t1")
    await undo("d1")
    expect(fake.dismiss).toHaveBeenCalledWith("t1")
    await redo("d1")
    await undo("d1")
    expect(fake.dismiss).toHaveBeenCalledTimes(1)
  })

  it("undoes an older entry alone from its toast and clears redo", async () => {
    const first = record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    record("d1", "Cell", cellsPart(change("n2", "p1", null, text("b"))))
    attachToast("d1", first, "t1")
    expect(await undo("d1", first)).toBe(true)
    expect(fake.dismiss).toHaveBeenCalledWith("t1")
    const { undo: stack, redo: next } = entriesForTests("d1")
    expect(stack).toHaveLength(1)
    expect(next).toHaveLength(0)
  })

  it("keeps the toast open when the host fails and the entry stays", async () => {
    const id = record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    attachToast("d1", id, "t1")
    fake.batch.mockRejectedValueOnce(Object.assign(new Error("down"), { status: 500 }))
    await undo("d1")
    expect(fake.dismiss).not.toHaveBeenCalled()
  })

  it("closes the toast of an entry that is dropped without being undone", () => {
    const id = record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    attachToast("d1", id, "t1")
    clearHistory("d1")
    expect(fake.dismiss).toHaveBeenCalledWith("t1")
  })

  it("closes a toast at once when its entry is gone", () => {
    attachToast("d1", 999, "t9")
    expect(fake.dismiss).toHaveBeenCalledWith("t9")
  })
})

describe("failures while undoing", () => {
  it("keeps the entry on the stack when the host fails, and a retry works", async () => {
    record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    fake.batch.mockRejectedValueOnce(Object.assign(new Error("down"), { status: 503 }))
    expect(await undo("d1")).toBe(false)
    expect(entriesForTests("d1").undo).toHaveLength(1)
    expect(await undo("d1")).toBe(true)
  })

  it("only trashes rows put back by this undo when a row was restored separately", async () => {
    record("d1", "Rows", { kind: "rows-trashed", noteIds: ["a", "b", "c"], batchIds: ["x"] })
    fake.restoreBatch.mockResolvedValueOnce({ pendingCount: 0, results: [{ itemId: "b", outcome: "restored" }, { itemId: "c", outcome: "rooted" }] })
    expect(await undo("d1")).toBe(true)
    expect(await redo("d1")).toBe(true)
    expect(fake.trash).toHaveBeenCalledWith("d1", ["b", "c"])
  })

  it("does not offer redo when a successful batch response restored no rows", async () => {
    record("d1", "Rows", { kind: "rows-trashed", noteIds: ["a"], batchIds: ["x"] })
    fake.restoreBatch.mockResolvedValueOnce({ pendingCount: 0, results: [] })
    expect(await undo("d1")).toBe(false)
    expect(getSnapshot("d1").canRedo).toBe(false)
    expect(fake.said).toEqual(["nothing"])
  })

  it("undo after redoing a creation leaves an independently restored row alone", async () => {
    record("d1", "Rows", { kind: "rows-created", rows: ["a", "b"].map((noteId) => ({ noteId, title: "", values: {} })), batchIds: [] })
    await undo("d1")
    fake.restoreBatch.mockResolvedValueOnce({ pendingCount: 0, results: [{ itemId: "b", outcome: "restored" }] })
    await redo("d1")
    await undo("d1")
    expect(fake.trash).toHaveBeenLastCalledWith("d1", ["b"], { b: { noteId: "b", title: "", values: {} } })
  })

  it("restores the batches of a trash one by one when one of them is refused", async () => {
    record("d1", "Rows", { kind: "rows-trashed", noteIds: ["a", "b"], batchIds: ["x", "y"] })
    fake.restoreBatch.mockRejectedValueOnce(Object.assign(new Error("gone"), { status: 404 }))
    expect(await undo("d1")).toBe(true)
    expect(fake.restoreBatch.mock.calls.map((call) => (call as unknown[])[0])).toEqual(["x", "y"])
    expect(entriesForTests("d1").redo[0].parts[0]).toMatchObject({ batchIds: ["y"] })
  })

  it("keeps batches that failed to restore for the next undo", async () => {
    record("d1", "Rows", { kind: "rows-trashed", noteIds: ["a", "b"], batchIds: ["x", "y"] })
    fake.restoreBatch.mockRejectedValueOnce(Object.assign(new Error("busy"), { status: 503 }))

    expect(await undo("d1")).toBe(true)
    expect(fake.said).toEqual(["failed"])
    expect(entriesForTests("d1").undo[0].parts[0]).toMatchObject({ batchIds: ["x"] })
    expect(entriesForTests("d1").redo[0].parts[0]).toMatchObject({ batchIds: ["y"] })

    expect(await undo("d1")).toBe(true)
    expect(fake.restoreBatch).toHaveBeenLastCalledWith("x")
    expect(entriesForTests("d1").redo.map((entry) => entry.parts)).toMatchObject([[{ noteIds: ["b"] }], [{ noteIds: ["a"] }]])
    expect(entriesForTests("d1").undo).toHaveLength(0)
  })

  it("keeps an older entry in its place when the host fails", async () => {
    const older = record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    const newer = record("d1", "Cell", cellsPart(change("n2", "p1", null, text("b"))))
    fake.batch.mockRejectedValueOnce(Object.assign(new Error("later"), { status: 503 }))
    await undo("d1", older)
    expect(entriesForTests("d1").undo.map((entry) => entry.id)).toEqual([older, newer])
  })

  it("takes nothing back into a history that was emptied while the undo ran", async () => {
    record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    record("d1", "Cell", cellsPart(change("n2", "p1", null, text("b"))))
    fake.batch.mockImplementationOnce(async () => {
      clearHistory("d1")
      throw Object.assign(new Error("later"), { status: 503 })
    })
    await undo("d1")
    expect(entriesForTests("d1")).toEqual({ undo: [], redo: [] })
  })
})

describe("undo and redo", () => {
  it("guards undo and redo with the expected values", async () => {
    record("d1", "Cell", cellsPart(change("n1", "p1", text("old"), text("new")), change("n2", "p1", null, text("x"))))

    expect(await undo("d1")).toBe(true)
    expect(fake.batches[0]).toEqual({
      guarded: true,
      writes: [
        { noteId: "n1", set: { p1: text("old") }, expect: { p1: text("new") } },
        { noteId: "n2", clear: ["p1"], expect: { p1: text("x") } },
      ],
    })
    expect(getSnapshot("d1")).toMatchObject({ canUndo: false, canRedo: true })

    expect(await redo("d1")).toBe(true)
    expect(fake.batches[1].writes[0]).toEqual({ noteId: "n1", set: { p1: text("new") }, expect: { p1: text("old") } })
    expect(getSnapshot("d1")).toMatchObject({ canUndo: true, canRedo: false })
  })

  it("puts a title back with expectTitle", async () => {
    const recorder = beginEntry("d1", "Title")
    recorder.add({ kind: "cells", cells: [], titles: [{ noteId: "n1", before: "A", after: "B" }] })
    recorder.finish()

    await undo("d1")

    expect(fake.batches[0].writes[0]).toMatchObject({ noteId: "n1", title: "A", expectTitle: "B" })
  })

  it("waits for a pending entry before it undoes", async () => {
    const recorder = beginEntry("d1", "Cell")
    const done = undo("d1")
    await Promise.resolve()
    expect(fake.batch).not.toHaveBeenCalled()
    recorder.add(cellsPart(change("n1", "p1", null, text("a"))))
    recorder.finish()

    expect(await done).toBe(true)
    expect(fake.batch).toHaveBeenCalledTimes(1)
  })

  it("runs two quick undos one after the other", async () => {
    record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    record("d1", "Cell", cellsPart(change("n1", "p1", text("a"), text("b"))))

    const both = await Promise.all([undo("d1"), undo("d1")])

    expect(both).toEqual([true, true])
    expect(fake.batches.map((request) => request.writes[0].set)).toEqual([{ p1: text("a") }, undefined])
  })

  it("moves an entry with skipped cells to redo holding only what applied, and says so", async () => {
    record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a")), change("n2", "p1", null, text("b"))))
    fake.batch.mockResolvedValueOnce(outcome([{ noteId: "n2", propertyId: "p1", reason: "changed" }]))

    await undo("d1")

    expect(fake.said).toEqual(["partial"])
    expect(entriesForTests("d1").redo[0].parts[0]).toMatchObject({ cells: [{ noteId: "n1" }] })
  })

  it("drops an entry when nothing applied and the next undo goes to the next entry", async () => {
    record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    record("d1", "Cell", cellsPart(change("n2", "p1", null, text("b"))))
    fake.batch.mockResolvedValueOnce(outcome([{ noteId: "n2", propertyId: "", reason: "missing" }]))

    expect(await undo("d1")).toBe(false)
    expect(fake.said).toEqual(["nothing"])
    expect(await undo("d1")).toBe(true)
    expect(fake.batch.mock.calls[1][1].writes[0].noteId).toBe("n1")
  })

  it("skips a part whose request answers 4xx and runs the others", async () => {
    record(
      "d1",
      "Move",
      cellsPart(change("n1", "p1", null, text("a"))),
      { kind: "row-moved", noteId: "n1", viewId: "v1", before: "k0", after: "k1" },
    )
    fake.restorePlace.mockRejectedValueOnce(Object.assign(new Error("no"), { status: 409 }))

    expect(await undo("d1")).toBe(true)

    expect(fake.batch).toHaveBeenCalledTimes(1)
    expect(fake.said).toEqual(["partial"])
    expect(entriesForTests("d1").redo[0].parts).toHaveLength(1)
  })

  it("keeps the entry on a 5xx and moves the parts that did run to redo", async () => {
    record(
      "d1",
      "Move",
      cellsPart(change("n1", "p1", null, text("a"))),
      { kind: "row-moved", noteId: "n1", viewId: "v1", before: "k0", after: "k1" },
    )
    fake.restorePlace.mockRejectedValueOnce(Object.assign(new Error("down"), { status: 503 }))

    await undo("d1")

    expect(fake.said).toEqual(["failed"])
    expect(entriesForTests("d1").undo).toHaveLength(1)
    expect(entriesForTests("d1").undo[0].parts.map((part) => part.kind)).toEqual(["cells", "row-moved"])
    expect(entriesForTests("d1").undo[0].parts).toHaveLength(2)
  })

  it("undoes an entry that is not on top alone and clears redo", async () => {
    const first = record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    record("d1", "Cell", cellsPart(change("n2", "p1", null, text("b"))))

    expect(await undo("d1", first)).toBe(true)

    expect(fake.batches[0].writes[0].noteId).toBe("n1")
    expect(entriesForTests("d1").undo).toHaveLength(1)
    expect(getSnapshot("d1").canRedo).toBe(false)
  })

  it("does not move a row whose key in the view is not the one the move left", async () => {
    record("d1", "Move", { kind: "row-moved", noteId: "n1", viewId: "v1", before: "k0", after: "other" })

    expect(await undo("d1")).toBe(false)

    expect(fake.places.get("n1/v1")).toBe("k1")
    expect(fake.said).toEqual(["nothing"])
  })

  it("keeps a move after a transient restore failure", async () => {
    record("d1", "Move", { kind: "row-moved", noteId: "n1", viewId: "v1", before: "k0", after: "k1" })
    fake.restorePlace.mockRejectedValueOnce(Object.assign(new Error("down"), { status: 503 }))

    expect(await undo("d1")).toBe(false)
    expect(fake.said).toEqual(["failed"])
    expect(await undo("d1")).toBe(true)
    expect(fake.places.get("n1/v1")).toBe("k0")
  })

  it("puts back a row that had no place of its own in the view, and redoes the move", async () => {
    record("d1", "Move", { kind: "row-moved", noteId: "n1", viewId: "v1", before: null, after: "k1" })

    expect(await undo("d1")).toBe(true)
    expect(fake.places.get("n1/v1")).toBeNull()
    expect(await redo("d1")).toBe(true)
    expect(fake.places.get("n1/v1")).toBe("k1")
  })

  it("undoes moves of one row in two views in either order", async () => {
    fake.places.set("n1/v2", "b1")
    const first = record("d1", "Move", { kind: "row-moved", noteId: "n1", viewId: "v1", before: "k0", after: "k1" })
    record("d1", "Move", { kind: "row-moved", noteId: "n1", viewId: "v2", before: "b0", after: "b1" })

    expect(await undo("d1", first)).toBe(true)
    expect(await undo("d1")).toBe(true)

    expect(fake.places.get("n1/v1")).toBe("k0")
    expect(fake.places.get("n1/v2")).toBe("b0")
    expect(fake.said).toEqual([])
  })

  it("trashes created rows that still hold what they were made with, and restores them on redo", async () => {
    record("d1", "Rows", { kind: "rows-created", rows: [{ noteId: "n1", title: "A", values: { p1: text("a") } }], batchIds: [] })

    await undo("d1")

    expect(fake.trash).toHaveBeenCalledWith("d1", ["n1"], { n1: { noteId: "n1", title: "A", values: { p1: text("a") } } })
    await redo("d1")
    expect(fake.restoreBatch).toHaveBeenCalledWith("b-new")
  })

  describe("a row dragged twice", () => {
    beforeEach(() => {
      fake.places.set("n1/v1", "k2")
      record("d1", "Move", { kind: "row-moved", noteId: "n1", viewId: "v1", before: "k0", after: "k1" })
      record("d1", "Move", { kind: "row-moved", noteId: "n1", viewId: "v1", before: "k1", after: "k2" })
    })

    it("goes back both times, forward both times and back again", async () => {
      const places = [undo, undo, redo, redo, undo, undo]
      for (const step of places) expect(await step("d1")).toBe(true)

      expect(fake.restorePlace.mock.calls.map((call) => call[4])).toEqual(["k1", "k0", "k1", "k2", "k1", "k0"])
      expect(fake.said).toEqual([])
    })

    it("stays where another window put it between the two undos", async () => {
      expect(await undo("d1")).toBe(true)
      fake.places.set("n1/v1", "elsewhere")

      expect(await undo("d1")).toBe(false)
      expect(fake.places.get("n1/v1")).toBe("elsewhere")
      expect(fake.said).toEqual(["nothing"])
    })
  })

  it("restores a trashed row on undo and trashes it again on redo with the new batch id", async () => {
    record("d1", "Rows", { kind: "rows-trashed", noteIds: ["n1"], batchIds: ["b1"] })

    await undo("d1")
    expect(fake.restoreBatch).toHaveBeenCalledWith("b1")
    await redo("d1")
    expect(entriesForTests("d1").undo[0].parts[0]).toMatchObject({ batchIds: ["b-new"] })
  })

  it("restores the schema with the undo calls back to front and the redo calls in order", async () => {
    const step = (name: string) => ({ undo: { kind: "title" as const, expect: name, set: "x" }, redo: { kind: "title" as const, expect: "x", set: name } })
    record("d1", "Property", { kind: "schema", steps: [step("a"), step("b")] })

    await undo("d1")
    await redo("d1")

    expect(fake.restoreSchema.mock.calls[0][1]).toEqual([step("b").undo, step("a").undo])
    expect(fake.restoreSchema.mock.calls[1][1]).toEqual([step("a").redo, step("b").redo])
  })
})

describe("chunks", () => {
  it("splits a large undo into chunks and keeps the unsent ones on a 5xx", async () => {
    const cells = Array.from({ length: 12_000 }, (_, i) => change(`n${i}`, "p1", null, text("a")))
    record("d1", "Paste", cellsOf(cells))
    fake.batch.mockResolvedValueOnce(outcome()).mockRejectedValueOnce(Object.assign(new Error("down"), { status: 500 }))

    await undo("d1")

    expect(fake.batch).toHaveBeenCalledTimes(2)
    expect(fake.batch.mock.calls[0][1].writes).toHaveLength(5000)
    const kept = entriesForTests("d1").undo[0].parts[0]
    const moved = entriesForTests("d1").redo[0].parts[0]
    expect(kept).toMatchObject({ cells: expect.any(Array) })
    expect((kept as Extract<Part, { kind: "cells" }>).cells).toHaveLength(7000)
    expect((moved as Extract<Part, { kind: "cells" }>).cells).toHaveLength(5000)
  })

  it("cuts a call before it passes 8 MB", () => {
    const writes = Array.from({ length: 3 }, (_, i) => ({ noteId: `n${i}`, set: { p1: text("x".repeat(3 * 1024 * 1024)) } }))

    expect(chunkWrites(writes).map((chunk) => chunk.length)).toEqual([2, 1])
  })
})

describe("a slow undo", () => {
  afterEach(() => vi.useRealTimers())

  it("closes its offer, says it is running and closes that when done", async () => {
    vi.useFakeTimers()
    const busy = vi.fn(() => "progress")
    setHistoryApi(Object.assign(fake, { busy }))
    let answer = (_: BatchOutcome) => {}
    fake.batch.mockImplementationOnce(() => new Promise<BatchOutcome>((resolve) => (answer = resolve)))
    const entryId = record("d1", "Paste", cellsPart(change("n1", "p1", null, text("a"))))
    attachToast("d1", entryId, "offer")

    const running = undo("d1")
    await vi.advanceTimersByTimeAsync(500)
    expect(busy).toHaveBeenCalledWith("undo")
    expect(fake.dismiss).toHaveBeenCalledWith("offer")
    expect(fake.dismiss).not.toHaveBeenCalledWith("progress")

    answer(outcome())
    await running
    expect(fake.dismiss).toHaveBeenCalledWith("progress")
  })

  it("says it is running while the entry is still being saved", async () => {
    vi.useFakeTimers()
    const busy = vi.fn(() => "progress")
    setHistoryApi(Object.assign(fake, { busy }))
    const recorder = beginEntry("d1", "Rows")
    const undone = undo("d1")
    await vi.advanceTimersByTimeAsync(500)
    expect(busy).toHaveBeenCalledWith("undo")

    recorder.cancel()
    expect(await undone).toBe(false)
    expect(fake.dismiss).toHaveBeenCalledWith("progress")
  })

  it("says nothing for one that answers at once", async () => {
    vi.useFakeTimers()
    const busy = vi.fn(() => "progress")
    setHistoryApi(Object.assign(fake, { busy }))
    record("d1", "Cell", cellsPart(change("n1", "p1", null, text("a"))))
    await undo("d1")
    await vi.advanceTimersByTimeAsync(1000)
    expect(busy).not.toHaveBeenCalled()
  })
})
