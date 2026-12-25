import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { beginEntry, clearHistory, getSnapshot, redo, resetHistoryForTests, setHistoryApi, undo, type HistoryApi, type Part } from "./history"

const title = (before: string, after: string): Part => ({
  kind: "schema",
  steps: [{ undo: { kind: "title", expect: after, set: before }, redo: { kind: "title", expect: before, set: after } }],
})
const canRedo = () => getSnapshot("d1").canRedo

function record(part: Part, group?: string) {
  const recorder = beginEntry("d1", "Title", group === undefined ? undefined : { group })
  recorder.add(part)
  recorder.finish()
}

beforeEach(async () => {
  setHistoryApi({
    restoreSchema: vi.fn(async (_databaseId: string, changes: readonly unknown[]) => ({ database: {}, applied: changes.map((_, index) => index), skipped: [] })),
    say: vi.fn(),
    dismiss: vi.fn(),
  } as unknown as HistoryApi)
  record(title("a", "b"), "title")
  record(title("x", "y"))
  await undo("d1")
  expect(canRedo()).toBe(true)
})

afterEach(() => resetHistoryForTests())

it("keeps redo when the host refuses an edit", async () => {
  beginEntry("d1", "Cell").cancel()

  expect(canRedo()).toBe(true)
  expect(await redo("d1")).toBe(true)
})

it("keeps redo when an edit changes nothing", () => {
  beginEntry("d1", "Cell").finish()

  expect(canRedo()).toBe(true)
})

it("clears redo when an edit is merged into the one before it", () => {
  record(title("b", "c"), "title")

  expect(canRedo()).toBe(false)
})

it("does not bring redo back when another edit was made in the meantime", () => {
  const refused = beginEntry("d1", "Cell")
  record(title("m", "n"))
  refused.cancel()

  expect(canRedo()).toBe(false)
})

it("does not bring redo back after the history was cleared", () => {
  const refused = beginEntry("d1", "Cell")
  clearHistory("d1")
  refused.cancel()

  expect(canRedo()).toBe(false)
})
