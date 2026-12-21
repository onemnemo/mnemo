// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useToastStore } from "@/stores/toast"

import { PartialRestoreError } from "./restore-error"
import type { TrashActionDto, TrashEntryDto } from "./types"
import { useUndoDelete } from "./undo"

const mocks = vi.hoisted(() => ({ restore: vi.fn(), invalidate: vi.fn() }))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, unknown>) => (params && 0 in params ? `${key} ${params[0]}` : key),
}))
vi.mock("./api", () => ({ restoreBatch: mocks.restore, useTrashInvalidator: () => mocks.invalidate }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const deleted = (batchId: string, ...titles: string[]): TrashActionDto =>
  ({
    batchId,
    entries: titles.map((title) => ({ id: title, title, deletedAt: "2026-12-01", expiresAt: "2026-12-31" }) as unknown as TrashEntryDto),
    skippedCount: 0,
  }) as TrashActionDto

function announce(value: TrashActionDto | TrashActionDto[]) {
  let undo!: ReturnType<typeof useUndoDelete>
  function Probe() {
    undo = useUndoDelete()
    return null
  }
  const root = createRoot(document.createElement("div"))
  act(() => root.render(<Probe />))
  undo(value)
  act(() => root.unmount())
  return useToastStore.getState().toasts
}

beforeEach(() => {
  useToastStore.setState({ toasts: [] })
  vi.clearAllMocks()
  mocks.restore.mockResolvedValue({ pendingCount: 0 })
})

describe("undoing a delete", () => {
  it("names a single item", () => {
    expect(announce([deleted("b1", "Cells")]).map((toast) => toast.title)).toEqual(["DeletedOneFormat Cells"])
    expect(announce(deleted("b1", "Cells"))).toHaveLength(2)
  })

  it("shows one toast for several deletes and restores every one", async () => {
    const toasts = announce([deleted("b1", "Cells"), deleted("b2", "Genes"), deleted("b3", "Maps")])
    expect(toasts.map((toast) => toast.title)).toEqual(["DeletedManyFormat 3"])
    toasts[0].primary!.onClick()
    await vi.waitFor(() => expect(mocks.restore.mock.calls.map(([id]) => id)).toEqual(["b1", "b2", "b3"]))
  })

  it("restores the rest when one fails and says so", async () => {
    mocks.restore.mockRejectedValueOnce(new Error("offline"))
    announce([deleted("b1", "Cells"), deleted("b2", "Genes"), deleted("b3", "Maps")])[0].primary!.onClick()
    await vi.waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toBe("UndoIncomplete"))
    expect(mocks.restore.mock.calls.map(([id]) => id)).toEqual(["b1", "b2", "b3"])
  })

  it("says nothing came back when every restore fails", async () => {
    mocks.restore.mockRejectedValue(new Error("offline"))
    announce([deleted("b1", "Cells"), deleted("b2", "Genes")])[0].primary!.onClick()
    await vi.waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toBe("UndoFailed"))
  })

  it("counts a delete that came back in part as incomplete", async () => {
    mocks.restore.mockRejectedValue(new PartialRestoreError())
    announce(deleted("b1,b2", "Cells"))[0].primary!.onClick()
    await vi.waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toBe("UndoIncomplete"))
  })

  it("names something that was never named", () => {
    expect(announce(deleted("b1", ""))[0].title).toBe("DeletedOneFormat Untitled")
  })

  it("shows nothing when nothing was deleted", () => {
    expect(announce([])).toEqual([])
  })
})
