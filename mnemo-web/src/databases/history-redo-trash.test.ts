import { afterEach, beforeEach, expect, it, vi } from "vitest"

import type { TrashDatabaseRowsResultDto } from "@/api/types"

import { beginEntry, entriesForTests, redo, resetHistoryForTests, setHistoryApi, undo, type HistoryApi } from "./history"

const ids = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => `n${from + index}`)
const failure = (status: number) => Object.assign(new Error("refused"), { status })

let batches: number
const say = vi.fn()
const restoreBatch = vi.fn<HistoryApi["restoreBatch"]>(async (batchId) => {
  const offset = (Number(batchId.slice(1)) - 1) * 1000
  return { pendingCount: 0, results: ids(offset, Math.min(2500, offset + 1000)).map((itemId) => ({ itemId, outcome: "restored" })) }
})
/** Refuses more than 1,000 rows like the host. */
const trash = vi.fn(async (_databaseId: string, noteIds: readonly string[]): Promise<TrashDatabaseRowsResultDto> => {
  if (noteIds.length > 1000) throw failure(400)
  batches += 1
  return { action: { batchId: `again-${batches}`, entries: noteIds.map((itemId) => ({ itemId }) as never), skippedCount: 0 }, skipped: [], changed: [] }
})

beforeEach(async () => {
  batches = 0
  vi.clearAllMocks()
  setHistoryApi({ trash, restoreBatch, say, dismiss: vi.fn() } as unknown as HistoryApi)
  const recorder = beginEntry("d1", "Rows")
  recorder.add({ kind: "rows-trashed", noteIds: ids(0, 2500), batchIds: ["b1", "b2", "b3"] })
  recorder.finish()
  await undo("d1")
})

afterEach(() => resetHistoryForTests())

it("trashes more than 1,000 rows again on redo and can undo it again", async () => {
  expect(await redo("d1")).toBe(true)

  expect(trash.mock.calls.map((call) => call[1].length)).toEqual([1000, 1000, 500])
  expect(entriesForTests("d1").redo).toHaveLength(0)
  expect(entriesForTests("d1").undo[0].parts).toEqual([{ kind: "rows-trashed", noteIds: ids(0, 2500), batchIds: ["again-1", "again-2", "again-3"] }])
  expect(say).not.toHaveBeenCalled()
})

it("keeps the rows that were not trashed for the next redo when the host fails", async () => {
  trash.mockImplementationOnce(trash.getMockImplementation()!).mockRejectedValueOnce(failure(503))

  await redo("d1")

  expect(say).toHaveBeenCalledWith("failed", "Rows")
  expect(entriesForTests("d1").undo[0].parts).toEqual([{ kind: "rows-trashed", noteIds: ids(0, 1000), batchIds: ["again-1"] }])
  expect(entriesForTests("d1").redo[0].parts).toMatchObject([{ kind: "rows-trashed", noteIds: ids(1000, 2500) }])

  await redo("d1")
  expect(entriesForTests("d1").redo).toHaveLength(0)
})
