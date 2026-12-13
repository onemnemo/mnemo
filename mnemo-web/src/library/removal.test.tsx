// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useRemoveFolder } from "./removal"

const mocks = vi.hoisted(() => ({ deleteFolder: vi.fn(), undo: vi.fn() }))

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("./api", () => ({ useDeleteLibraryFolder: () => ({ mutateAsync: mocks.deleteFolder }) }))
vi.mock("@/notes/api", () => ({ useDeleteNote: () => ({}) }))
vi.mock("@/flashcards/api", () => ({ useDeleteDeck: () => ({}) }))
vi.mock("@/mindmap/api", () => ({ useDeleteMindmap: () => ({}) }))
vi.mock("@/trash/undo", () => ({ useUndoDelete: () => mocks.undo }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function removeFolder() {
  let remove!: ReturnType<typeof useRemoveFolder>
  function Probe() {
    remove = useRemoveFolder({ filter: "all", folders: [], items: [] })
    return null
  }
  const root = createRoot(document.createElement("div"))
  act(() => root.render(<Probe />))
  act(() => root.unmount())
  return remove({ id: "f1", name: "Biology" })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("removing a folder", () => {
  it("offers to undo and says it went", async () => {
    mocks.deleteFolder.mockResolvedValue({ batchId: "b1" })
    await expect(removeFolder()).resolves.toBe(true)
    expect(mocks.undo).toHaveBeenCalledWith([{ batchId: "b1" }])
  })

  it("says it stayed when the delete fails", async () => {
    mocks.deleteFolder.mockRejectedValue(new Error("offline"))
    await expect(removeFolder()).resolves.toBe(false)
  })
})
