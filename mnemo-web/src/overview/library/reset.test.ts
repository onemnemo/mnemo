// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { OverviewLayoutDto } from "@/api/types"
import { dialog } from "@/stores/dialog"
import { useToastStore } from "@/stores/toast"

import { useOverviewStore } from "../store"
import type { WidgetManifest } from "../widgets/manifest"
import { resetWithUndo } from "./reset"

vi.mock("../widgets/registry", () => ({ findWidget: () => undefined, allWidgets: () => [], widgetNameOf: (_t: unknown, id: string) => id }))

const manifestOf = (widgetId: string): WidgetManifest => ({
  widgetId,
  ns: "Overview",
  author: "Mnemo",
  category: "study",
  icon: "square-stack",
  supportedSizes: [
    { columns: 1, rows: 1 },
    { columns: 2, rows: 1 },
    { columns: 4, rows: 1 },
  ],
  defaultSize: { columns: 2, rows: 1 },
})

// A board nothing like the starter one: a different set, odd sizes and a setting.
const STORED: OverviewLayoutDto = {
  schemaVersion: 3,
  profileId: "default",
  widgets: [
    { instanceId: "a", widgetId: "mnemo.leeches", size: { columns: 4, rows: 1 }, column: 0, row: 0, order: 0, settings: { limit: "9" } },
    { instanceId: "b", widgetId: "mnemo.usage-summary", size: { columns: 1, rows: 1 }, column: 0, row: 1, order: 1, settings: {} },
  ],
}

const t = (_ns: string, key: string) => key
const store = () => useOverviewStore.getState()
const toasts = () => useToastStore.getState().toasts
const undo = () => toasts().find((entry) => entry.title === "LayoutResetToast")?.primary

let confirm: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  store().leaveOverview()
  let ids = 0
  store().configure({ manifest: manifestOf, newInstanceId: () => `n-${++ids}`, save: vi.fn() })
  store().layoutLoaded(STORED)
  store().enterEdit()
  confirm = vi.spyOn(dialog, "confirm")
})

afterEach(() => {
  confirm.mockRestore()
  for (const entry of toasts()) useToastStore.getState().dismiss(entry.id)
  store().leaveOverview()
})

describe("resetWithUndo", () => {
  it("asks first, with Cancel focused, and changes nothing when declined", async () => {
    confirm.mockResolvedValue(false)
    const before = structuredClone(store().draft)

    await resetWithUndo(t)

    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: "ResetConfirmTitle", message: "ResetConfirmBody", confirmLabel: "ResetConfirm", initialFocus: "cancel" }),
    )
    expect(store().draft).toEqual(before)
    expect(undo()).toBeUndefined()
  })

  it("resets the board and Undo puts back the exact layout, sizes, cells and settings", async () => {
    confirm.mockResolvedValue(true)
    const before = structuredClone(store().draft)

    await resetWithUndo(t)
    expect(store().draft).not.toEqual(before)
    expect(store().draft.length).toBeGreaterThan(0)

    undo()?.onClick()
    expect(store().draft).toEqual(before)
  })

  it("puts focus on the first tile of the new board", async () => {
    confirm.mockResolvedValue(true)
    await resetWithUndo(t)
    const tile = document.createElement("div")
    tile.tabIndex = 0
    tile.dataset.instanceId = store().draft[0].instanceId
    document.body.append(tile)

    await new Promise((resolve) => requestAnimationFrame(resolve))

    expect(document.activeElement).toBe(tile)
    tile.remove()
  })

  it("closes the library so the new board is in view", async () => {
    confirm.mockResolvedValue(true)
    store().openLibrary()

    await resetWithUndo(t)

    expect(store().isLibraryOpen).toBe(false)
  })

  it("drops the offer when Done ends the session", async () => {
    confirm.mockResolvedValue(true)
    const before = structuredClone(store().draft)
    await resetWithUndo(t)
    const offered = undo()
    const reset = structuredClone(store().draft)

    store().done()

    expect(undo()).toBeUndefined()
    // Even a handler somebody kept cannot reach back into a session that is over.
    store().enterEdit()
    offered?.onClick()
    expect(store().draft).toEqual(reset)
    expect(store().draft).not.toEqual(before)
  })

  it("drops the offer when another reset replaces the layout", async () => {
    confirm.mockResolvedValue(true)
    await resetWithUndo(t)
    const first = undo()
    await resetWithUndo(t)

    expect(toasts().filter((entry) => entry.title === "LayoutResetToast")).toHaveLength(1)
    const reset = structuredClone(store().draft)
    first?.onClick()
    expect(store().draft).toEqual(reset)
  })
})
