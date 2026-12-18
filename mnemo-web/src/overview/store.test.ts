import { beforeEach, describe, expect, it, vi } from "vitest"

import type { OverviewLayoutDto } from "@/api/types"

import { computePlacements, placementsInOrder } from "./layout/compute"
import { buildLayout, useOverviewStore } from "./store"
import type { ManifestLookup, WidgetManifest } from "./widgets/manifest"

function moveDragTo(index: number): void {
  const state = useOverviewStore.getState()
  const others = (state.dragOrder ?? []).filter((id) => id !== state.dragged)
  others.splice(Math.max(0, Math.min(others.length, index)), 0, state.dragged as string)
  state.setDragOrder(others)
}

function manifestOf(widgetId: string, supportedSizes: WidgetManifest["supportedSizes"]): WidgetManifest {
  return {
    widgetId,
    ns: "Overview",
    author: "Mnemo",
    category: "study",
    icon: "square-stack",
    supportedSizes,
    defaultSize: supportedSizes[0],
  }
}

const MANIFESTS: Record<string, WidgetManifest> = {
  "mnemo.today": manifestOf("mnemo.today", [
    { columns: 2, rows: 1 },
    { columns: 4, rows: 1 },
  ]),
  "mnemo.streak": manifestOf("mnemo.streak", [
    { columns: 1, rows: 1 },
    { columns: 2, rows: 1 },
  ]),
  "mnemo.flashcard-memory": manifestOf("mnemo.flashcard-memory", [
    { columns: 1, rows: 1 },
    { columns: 2, rows: 1 },
  ]),
  "mnemo.recent": manifestOf("mnemo.recent", [
    { columns: 2, rows: 1 },
    { columns: 2, rows: 2 },
    { columns: 4, rows: 1 },
  ]),
  "mnemo.forecast": manifestOf("mnemo.forecast", [
    { columns: 2, rows: 1 },
    { columns: 4, rows: 1 },
  ]),
  "mnemo.activity": manifestOf("mnemo.activity", [
    { columns: 2, rows: 1 },
    { columns: 2, rows: 2 },
  ]),

  "mnemo.recent-notes": {
    ...manifestOf("mnemo.recent-notes", [
      { columns: 2, rows: 2 },
      { columns: 4, rows: 2 },
    ]),
    settings: [{ key: "limit", labelKey: "SettingLimit", type: "range", defaultValue: "5" }],
  },
  "mnemo.usage-summary": manifestOf("mnemo.usage-summary", [
    { columns: 1, rows: 2 },
    { columns: 2, rows: 2 },
  ]),
}

const lookup: ManifestLookup = (widgetId) => MANIFESTS[widgetId]

const STORED: OverviewLayoutDto = {
  schemaVersion: 3,
  profileId: "default",
  widgets: [
    {
      instanceId: "recent",
      widgetId: "mnemo.recent",
      size: { columns: 3, rows: 1 },
      column: 2,
      row: 0,
      order: 1,
      settings: {},
    },
    {
      instanceId: "today",
      widgetId: "mnemo.today",
      size: { columns: 2, rows: 1 },
      column: 0,
      row: 0,
      order: 0,
      settings: { range: "week" },
    },
  ],
}

interface RecordedSave {
  layout: OverviewLayoutDto
  sessionId: number
}

let saves: RecordedSave[]
let ids: number

const store = () => useOverviewStore.getState()
const dto = () => buildLayout(useOverviewStore.getState())

function loadStored(): void {
  store().layoutLoaded(STORED)
  saves = []
}

beforeEach(() => {
  saves = []
  ids = 0
  store().leaveOverview()
  store().configure({
    manifest: lookup,
    newInstanceId: () => `added-${++ids}`,
    save: (layout, sessionId) => saves.push({ layout, sessionId }),
  })
})

describe("transition table", () => {
  it("layout GET resolves a board", () => {
    store().layoutLoaded(STORED)

    expect(store().boardState).toBe("ready")
    expect(dto()).toEqual({
      schemaVersion: 3,
      profileId: "default",
      widgets: [
        {
          instanceId: "today",
          widgetId: "mnemo.today",
          size: { columns: 2, rows: 1 },
          column: 0,
          row: 0,
          order: 0,
          settings: { range: "week" },
        },
        {
          instanceId: "recent",
          widgetId: "mnemo.recent",
          size: { columns: 2, rows: 1 },
          column: 2,
          row: 0,
          order: 1,
          settings: {},
        },
      ],
    })
    expect(saves).toEqual([])
  })

  it("layout GET sets aside a widget this build does not have, repacks the drawn board and writes it back", () => {
    const tile = (instanceId: string, widgetId: string, column: number, order: number): OverviewLayoutDto["widgets"][number] => ({
      instanceId,
      widgetId,
      size: { columns: 2, rows: 1 },
      column,
      row: 0,
      order,
      settings: {},
    })

    store().layoutLoaded({
      ...STORED,
      widgets: [tile("today", "mnemo.today", 0, 0), tile("gone", "mnemo.soma", 2, 1), tile("recent", "mnemo.recent", 0, 2)],
    })

    expect(store().draft.map((widget) => [widget.instanceId, widget.column, widget.row])).toEqual([
      ["today", 0, 0],
      ["recent", 2, 0],
    ])
    expect(dto().widgets.map((widget) => [widget.instanceId, widget.widgetId, widget.order])).toEqual([
      ["today", "mnemo.today", 0],
      ["recent", "mnemo.recent", 1],
      ["gone", "mnemo.soma", 2],
    ])
    expect(saves).toEqual([])
  })

  it("layout GET keeps every stored widget when the manifest lookup was never configured", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined)
    useOverviewStore.setState({ configured: false, manifest: () => undefined })
    const stored: OverviewLayoutDto = {
      ...STORED,
      widgets: [{ instanceId: "a", widgetId: "mnemo.today", size: { columns: 2, rows: 1 }, column: 0, row: 0, order: 0, settings: {} }],
    }

    store().layoutLoaded(stored)

    expect(dto().widgets).toEqual(stored.widgets)
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })

  it("layout GET keeps a board's unknown widgets in the saved layout, whichever ids they have", () => {
    const unknown = (instanceId: string, widgetId: string, order: number): OverviewLayoutDto["widgets"][number] => ({
      instanceId,
      widgetId,
      size: { columns: 7, rows: 3 },
      column: 1,
      row: 4,
      order,
      settings: { mode: "long" },
    })

    store().layoutLoaded({ ...STORED, widgets: [unknown("a", "ext.acme.pomodoro", 0), unknown("b", "mnemo.soma", 1)] })

    expect(store().draft).toEqual([])
    expect(dto().widgets.map((widget) => [widget.instanceId, widget.widgetId, widget.size, widget.settings])).toEqual([
      ["a", "ext.acme.pomodoro", { columns: 7, rows: 3 }, { mode: "long" }],
      ["b", "mnemo.soma", { columns: 7, rows: 3 }, { mode: "long" }],
    ])
    expect(saves).toEqual([])
  })

  it("keeps unknown widgets through an edit that is done, and through one that is cancelled", () => {
    const stored: OverviewLayoutDto = {
      ...STORED,
      widgets: [
        { instanceId: "today", widgetId: "mnemo.today", size: { columns: 2, rows: 1 }, column: 0, row: 0, order: 0, settings: {} },
        { instanceId: "later", widgetId: "ext.acme.pomodoro", size: { columns: 1, rows: 1 }, column: 2, row: 0, order: 1, settings: { mode: "long" } },
      ],
    }
    store().layoutLoaded(stored)
    saves = []

    store().enterEdit()
    store().removeWidget("today")
    store().cancelEdit()
    expect(store().draft.map((widget) => widget.instanceId)).toEqual(["today"])
    expect(dto().widgets.map((widget) => widget.instanceId)).toEqual(["today", "later"])

    store().enterEdit()
    store().removeWidget("today")
    store().done()
    expect(saves.at(-1)?.layout.widgets.map((widget) => [widget.instanceId, widget.settings])).toEqual([["later", { mode: "long" }]])
  })

  it("layout GET resolves null", () => {
    store().layoutMissing()

    expect(store().boardState).toBe("ready")
    expect(dto().widgets).toEqual([])
    expect(saves).toEqual([])
  })

  it("saves the first board once a widget is added to an empty one", () => {
    store().layoutMissing()
    store().enterEdit()
    store().addWidget(lookup("mnemo.today")!)
    store().done()

    expect(saves).toHaveLength(1)
    expect(saves[0].layout.widgets.map((widget) => widget.widgetId)).toEqual(["mnemo.today"])
  })

  it("does not reset to an empty board when no template widget resolves", () => {
    const reported = vi.spyOn(console, "error").mockImplementation(() => {})
    store().layoutMissing()
    store().enterEdit()
    store().addWidget(lookup("mnemo.today")!)
    store().configure({ manifest: () => undefined })

    store().resetLayout()

    expect(store().draft.map((widget) => widget.widgetId)).toEqual(["mnemo.today"])
    expect(reported).toHaveBeenCalled()
    reported.mockRestore()
  })

  it("layout GET fails", () => {
    store().layoutFailed()

    expect(store().boardState).toBe("error")
    expect(dto().widgets).toEqual([])
    expect(saves).toEqual([])
  })

  it("retry", () => {
    store().layoutFailed()
    store().retryLoad()

    expect(store().boardState).toBe("loading")
    expect(dto().widgets).toEqual([])
    expect(saves).toEqual([])
  })

  it("Customize button", () => {
    loadStored()
    const committed = dto()

    store().enterEdit()

    expect(store().isEditMode).toBe(true)
    expect(store().snapshot).toEqual(committed)
    expect(store().snapshot).not.toBe(committed)
    expect(saves).toEqual([])
  })

  it("EmptyState Add First Widget", () => {
    store().layoutLoaded({ ...STORED, widgets: [] })
    saves = []

    store().openLibrary()

    expect(store().isEditMode).toBe(true)
    expect(store().isLibraryOpen).toBe(true)
    expect(dto().widgets).toEqual([])
    expect(saves).toEqual([])
  })

  it("Add widget button", () => {
    loadStored()

    store().openLibrary()
    expect(store().isEditMode).toBe(true)
    expect(store().isLibraryOpen).toBe(true)

    const snapshot = store().snapshot
    store().removeWidget("recent")
    store().closeLibrary()
    store().openLibrary()

    expect(store().snapshot).toEqual(snapshot)
    expect(store().snapshot?.widgets.map((w) => w.instanceId)).toEqual(["today", "recent"])
    expect(saves).toEqual([])
  })

  it("size chip click", () => {
    loadStored()
    store().enterEdit()

    store().resizeWidget("today", { columns: 4, rows: 1 })
    expect(dto().widgets[0].size).toEqual({ columns: 4, rows: 1 })

    store().resizeWidget("today", { columns: 3, rows: 3 })
    expect(dto().widgets[0].size).toEqual({ columns: 4, rows: 1 })

    expect(saves).toEqual([])
  })

  it("remove (x)", () => {
    loadStored()
    store().enterEdit()

    store().removeWidget("today")

    expect(dto().widgets.map((w) => [w.instanceId, w.order])).toEqual([["recent", 0]])
    expect(saves).toEqual([])
  })

  it("restoring a removed widget puts it back where it was", () => {
    loadStored()
    store().enterEdit()
    store().resizeWidget("today", { columns: 4, rows: 1 })
    const before = dto()
    const removed = store().draft.find((w) => w.instanceId === "today")!
    const index = store().draft.indexOf(removed)

    store().removeWidget("today")
    store().restoreWidget(removed, index, store().undoEpoch)

    expect(dto()).toEqual(before)
    expect(dto().widgets[0].settings).toEqual({ range: "week" })
    expect(saves).toEqual([])
  })

  it("restoring is a no-op when the widget is already on the board", () => {
    loadStored()
    store().enterEdit()
    const present = store().draft[0]

    store().restoreWidget(present, 1, store().undoEpoch)

    expect(store().draft.map((w) => w.instanceId)).toEqual(["today", "recent"])
  })

  it("refuses to restore a widget that allows only one when another has taken its place", () => {
    loadStored()
    store().enterEdit()
    const removed = store().draft[0]
    store().removeWidget("today")
    store().resetLayout()
    const count = store().draft.length

    store().restoreWidget(removed, 0, store().undoEpoch)

    expect(store().draft).toHaveLength(count)
    expect(store().draft.filter((w) => w.widgetId === removed.widgetId)).toHaveLength(1)
  })

  it("refuses to restore after the library added the same widget again", () => {
    loadStored()
    store().enterEdit()
    const removed = store().draft[0]
    store().removeWidget("today")
    store().addWidget(MANIFESTS["mnemo.today"])

    store().restoreWidget(removed, 0, store().undoEpoch)

    expect(store().draft.filter((w) => w.widgetId === "mnemo.today")).toHaveLength(1)
  })

  it("refuses a restore offered before Done, Cancel, Reset or leaving Home", () => {
    for (const end of [() => store().done(), () => store().cancelEdit(), () => store().resetLayout(), () => store().leaveOverview()]) {
      loadStored()
      store().enterEdit()
      const removed = store().draft[1]
      const epoch = store().undoEpoch
      store().removeWidget(removed.instanceId)
      end()
      if (!store().isEditMode && store().boardState !== "ready") loadStored()
      store().enterEdit()
      const before = store().draft.map((w) => w.instanceId)
      store().removeWidget(before[before.length - 1])
      const afterRemove = store().draft.map((w) => w.instanceId)

      store().restoreWidget(removed, 0, epoch)

      expect(store().draft.map((w) => w.instanceId)).toEqual(afterRemove)
      store().leaveOverview()
    }
  })

  it("restores the exact layout a reset replaced, and only in the same session", () => {
    loadStored()
    store().enterEdit()
    store().resizeWidget("today", { columns: 2, rows: 1 })
    const before = JSON.parse(JSON.stringify(store().draft))

    store().resetLayout()
    const epoch = store().undoEpoch
    expect(store().draft).not.toEqual(before)
    store().restoreLayout(before, epoch)
    expect(store().draft).toEqual(before)

    store().resetLayout()
    const stale = store().undoEpoch
    store().done()
    store().enterEdit()
    const kept = JSON.parse(JSON.stringify(store().draft))
    store().restoreLayout(before, stale)
    expect(store().draft).toEqual(kept)
  })

  it("ends an Undo offered after a reset once the reset is undone", () => {
    loadStored()
    store().enterEdit()
    const before = JSON.parse(JSON.stringify(store().draft))
    store().resetLayout()
    const resetEpoch = store().undoEpoch
    const removed = store().draft[0]
    const removedEpoch = store().undoEpoch
    store().removeWidget(removed.instanceId)

    store().restoreLayout(before, resetEpoch)
    store().restoreWidget(removed, 0, removedEpoch)

    expect(store().draft).toEqual(before)
  })

  it("restores under the epoch it was offered in", () => {
    loadStored()
    store().enterEdit()
    const removed = store().draft[0]
    const epoch = store().undoEpoch
    store().removeWidget("today")

    store().restoreWidget(removed, 0, epoch)

    expect(store().draft.map((w) => w.instanceId)).toEqual(["today", "recent"])
  })

  it("restoring outside an edit session persists", () => {
    loadStored()
    const removed = store().draft[0]
    store().removeWidget("today")
    saves = []

    store().restoreWidget(removed, 0, store().undoEpoch)

    expect(saves).toHaveLength(1)
    expect(saves[0].layout.widgets.map((w) => w.instanceId)).toEqual(["today", "recent"])
  })

  it("library Add", () => {
    loadStored()
    store().enterEdit()

    store().addWidget(MANIFESTS["mnemo.recent-notes"])

    expect(dto().widgets[2]).toEqual({
      instanceId: "added-1",
      widgetId: "mnemo.recent-notes",
      size: { columns: 2, rows: 2 },
        column: 0,
      row: 1,
      order: 2,
      settings: { limit: "5" },
    })
    expect(saves).toEqual([])
  })

  it("gear -> Save in config modal", () => {
    loadStored()
    store().enterEdit()

    store().applyConfig("today", { range: "month" })

    expect(dto().widgets[0].settings).toEqual({ range: "month" })
    expect(saves).toEqual([])
  })

  it("drag press on a tile", () => {
    loadStored()

    store().beginDrag("recent")
    expect(store().dragged).toBeNull()
    expect(store().dragPosition).toBeNull()

    store().enterEdit()
    const before = dto()

    store().beginDrag("recent")

    expect(store().dragged).toBe("recent")
    expect(store().dragOrder).toEqual(["today", "recent"])
    expect(store().dragPosition).toBeNull()
    expect(dto()).toEqual(before)
    expect(saves).toEqual([])
  })

  it("takes the reading order it is given, and ignores one that is not this board", () => {
    loadStored()
    store().enterEdit()

    store().beginDrag("recent", ["recent", "today"])
    expect(store().dragOrder).toEqual(["recent", "today"])

    store().cancelDrag()
    store().beginDrag("recent", ["recent", "ghost"])
    expect(store().dragOrder).toEqual(["today", "recent"])
  })

  it("pointer move", () => {
    loadStored()
    store().enterEdit()
    const before = dto()
    store().beginDrag("recent")

    store().updateDragPosition(120, 48)
    moveDragTo(0)

    expect(store().dragOrder).toEqual(["recent", "today"])
    expect(store().dragPosition).toEqual({ x: 120, y: 48 })
    expect(dto()).toEqual(before)
    expect(saves).toEqual([])
  })

  it("keeps the slot inside the list however far it is moved", () => {
    loadStored()
    store().enterEdit()
    store().beginDrag("today")

    moveDragTo(99)
    expect(store().dragOrder).toEqual(["recent", "today"])

    moveDragTo(-4)
    expect(store().dragOrder).toEqual(["today", "recent"])
  })

  it("pointer release", () => {
    loadStored()
    store().enterEdit()
    store().beginDrag("recent")
    moveDragTo(0)

    store().completeDrag()

    expect(dto().widgets.map((widget) => [widget.instanceId, widget.column, widget.row])).toEqual([
      ["recent", 0, 0],
      ["today", 2, 0],
    ])
    expect(store().dragged).toBeNull()
    expect(store().dragOrder).toBeNull()
    expect(store().dragPosition).toBeNull()
    expect(saves).toEqual([])
  })

  it("pointer release in the slot it started from changes nothing", () => {
    loadStored()
    store().enterEdit()
    const before = dto()
    store().beginDrag("recent")
    moveDragTo(0)
    moveDragTo(1)

    store().completeDrag()

    expect(dto()).toEqual(before)
    expect(store().dragged).toBeNull()
  })

  it("Escape, or pointer capture lost", () => {
    loadStored()
    store().enterEdit()
    const before = dto()
    store().beginDrag("recent")
    moveDragTo(0)

    store().cancelDrag()

    expect(dto()).toEqual(before)
    expect(store().dragged).toBeNull()
    expect(store().dragOrder).toBeNull()
    expect(store().dragPosition).toBeNull()
    expect(saves).toEqual([])
  })

  it("Done", () => {
    loadStored()
    store().enterEdit()
    store().openLibrary()
    store().removeWidget("today")
    store().addWidget(MANIFESTS["mnemo.recent-notes"])
    store().beginDrag("recent")
    moveDragTo(0)

    store().done()

    expect(store().isEditMode).toBe(false)
    expect(store().snapshot).toBeNull()
    expect(store().isLibraryOpen).toBe(false)
    expect(store().dragged).toBeNull()

    expect(saves).toHaveLength(1)
    expect(saves[0].layout).toEqual(dto())
    expect(saves[0].layout.widgets.map((w) => [w.instanceId, w.order])).toEqual([
      ["recent", 0],
      ["added-1", 1],
    ])
    expect(saves[0].layout.widgets[0]).toMatchObject({ column: 0, row: 0 })
  })

  it("Escape (not dragging)", () => {
    loadStored()
    const committed = dto()

    store().enterEdit()
    store().addWidget(MANIFESTS["mnemo.usage-summary"])
    store().removeWidget("today")
    store().resizeWidget("recent", { columns: 2, rows: 2 })
    store().applyConfig("recent", { sort: "recent" })
    store().beginDrag("recent")
    moveDragTo(2)
    store().completeDrag()
    expect(dto()).not.toEqual(committed)

    store().cancelEdit()

    expect(store().isEditMode).toBe(false)
    expect(store().snapshot).toBeNull()
    expect(store().isLibraryOpen).toBe(false)
    expect(dto()).toEqual(committed)
    expect(JSON.stringify(dto())).toBe(JSON.stringify(committed))
    expect(saves).toEqual([])
  })

  it("navigate away", () => {
    loadStored()
    store().enterEdit()
    store().removeWidget("today")
    const abandonedSession = store().sessionId

    store().leaveOverview()

    expect(store().boardState).toBe("loading")
    expect(store().isEditMode).toBe(false)
    expect(store().snapshot).toBeNull()
    expect(dto().widgets).toEqual([])
    expect(saves).toEqual([])
    expect(store().sessionId).not.toBe(abandonedSession)
  })

  it("resize / remove / add / config-save outside edit mode", () => {
    loadStored()

    store().resizeWidget("today", { columns: 4, rows: 1 })
    store().applyConfig("today", { range: "month" })
    store().addWidget(MANIFESTS["mnemo.recent-notes"])
    store().removeWidget("recent")

    expect(store().isEditMode).toBe(false)
    expect(saves).toHaveLength(4)
    expect(saves[0].layout.widgets[0].size).toEqual({ columns: 4, rows: 1 })
    expect(saves[1].layout.widgets[0].settings).toEqual({ range: "month" })
    expect(saves[2].layout.widgets.map((w) => w.instanceId)).toEqual(["today", "recent", "added-1"])
    expect(saves[3].layout.widgets.map((w) => [w.instanceId, w.order])).toEqual([
      ["today", 0],
      ["added-1", 1],
    ])
  })
})

describe("a load landing mid-edit", () => {
  it("leaves the edit session holding the board", () => {
    loadStored()
    store().enterEdit()
    store().removeWidget("today")
    const editing = dto()
    const snapshot = store().snapshot

    store().layoutLoaded(STORED)

    expect(store().isEditMode).toBe(true)
    expect(dto()).toEqual(editing)
    expect(store().snapshot).toEqual(snapshot)

    store().done()

    expect(saves).toHaveLength(1)
    expect(saves[0].layout.widgets.map((w) => w.instanceId)).toEqual(["recent"])
  })

  it("is applied again once the session is over", () => {
    loadStored()
    store().enterEdit()
    store().removeWidget("today")
    store().cancelEdit()

    store().layoutLoaded({ ...STORED, widgets: [STORED.widgets[1]] })

    expect(dto().widgets.map((w) => w.instanceId)).toEqual(["today"])
  })
})

describe("an unreadable board", () => {
  beforeEach(() => {
    store().layoutFailed()
  })

  it("cannot be written to by any mutation", () => {
    store().addWidget(MANIFESTS["mnemo.recent-notes"])
    store().removeWidget("today")
    store().resizeWidget("today", { columns: 4, rows: 1 })
    store().applyConfig("today", { range: "month" })

    expect(dto().widgets).toEqual([])
    expect(saves).toEqual([])
  })

  it("cannot be edited, so Done has nothing to commit", () => {
    store().enterEdit()
    store().openLibrary()

    expect(store().isEditMode).toBe(false)
    expect(store().isLibraryOpen).toBe(false)

    store().done()

    expect(saves).toEqual([])
  })

  it("stays in error until a retry, and the retry itself writes nothing", () => {
    store().enterEdit()
    store().done()
    store().cancelEdit()
    expect(store().boardState).toBe("error")

    store().retryLoad()

    expect(store().boardState).toBe("loading")
    expect(saves).toEqual([])
  })

  it("does not seed defaults over the board it failed to read", () => {
    store().layoutMissing()

    expect(store().boardState).toBe("error")
    expect(dto().widgets).toEqual([])
    expect(saves).toEqual([])
  })

  it("shows the empty board only once a retry has put the load back in flight", () => {
    store().retryLoad()
    store().layoutMissing()

    expect(store().boardState).toBe("ready")
    expect(dto().widgets).toEqual([])
    expect(saves).toEqual([])
  })
})

describe("a store with no save sink", () => {
  it("reports the dropped write instead of swallowing it", async () => {
    vi.resetModules()
    const { useOverviewStore: unconfigured } = await import("./store")
    unconfigured.getState().configure({ manifest: lookup, newInstanceId: () => "seeded" })
    const reported = vi.spyOn(console, "error").mockImplementation(() => {})

    unconfigured.getState().layoutMissing()
    unconfigured.getState().enterEdit()
    unconfigured.getState().done()

    expect(unconfigured.getState().boardState).toBe("ready")
    expect(reported).toHaveBeenCalled()
    reported.mockRestore()
  })
})

describe("the write itself", () => {
  it("refuses a board that is not the one we read", () => {
    loadStored()
    store().enterEdit()
    store().removeWidget("today")
    useOverviewStore.setState({ boardState: "error" })

    store().done()

    expect(saves).toEqual([])
  })
})

describe("writes across sessions", () => {
  it("key each write to the session that issued it", () => {
    loadStored()
    store().removeWidget("recent")
    const first = saves[0].sessionId

    store().leaveOverview()
    loadStored()
    store().removeWidget("recent")

    expect(saves).toHaveLength(1)
    expect(saves[0].sessionId).not.toBe(first)
  })
})

describe("moving a tile one step", () => {
  const tile = (instanceId: string, widgetId: string, columns: number, column: number, row: number, order: number) => ({
    instanceId,
    widgetId,
    size: { columns, rows: 1 },
    column,
    row,
    order,
    settings: {},
  })
  const BOARD: OverviewLayoutDto = {
    schemaVersion: 3,
    profileId: "default",
    widgets: [
      tile("a", "mnemo.streak", 1, 0, 0, 0),
      tile("b", "mnemo.flashcard-memory", 1, 1, 0, 1),
      tile("c", "mnemo.today", 2, 0, 1, 2),
    ],
  }
  const cells = () => dto().widgets.map((w) => `${w.instanceId}:${w.column},${w.row}`)

  function edit(): void {
    store().layoutLoaded(BOARD)
    store().enterEdit()
    saves = []
  }

  it("moves a tile a column over a neighbour and reports its place in reading order", () => {
    edit()

    expect(store().moveWidget("a", "right", 4)).toBe(2)
    expect(cells()).toEqual(["b:0,0", "a:1,0", "c:2,0"])
  })

  it("moves up and down to the place nearest its column in the next row", () => {
    store().layoutLoaded({
      ...BOARD,
      widgets: [tile("a", "mnemo.streak", 2, 0, 0, 0), tile("s", "mnemo.streak", 1, 2, 0, 1), tile("w", "mnemo.forecast", 4, 0, 1, 2)],
    })
    store().enterEdit()

    expect(store().moveWidget("s", "down", 4)).toBe("blocked")
    expect(store().moveWidget("w", "up", 4)).toBe(1)
    expect(cells()).toEqual(["w:0,0", "a:0,1", "s:2,1"])
    expect(store().moveWidget("w", "up", 4)).toBeNull()
  })

  it("leaves a board without gaps after any move", () => {
    store().layoutLoaded({
      ...BOARD,
      widgets: [tile("a", "mnemo.streak", 2, 0, 0, 0), tile("s", "mnemo.streak", 1, 2, 0, 1), tile("w", "mnemo.forecast", 4, 0, 1, 2)],
    })
    store().enterEdit()

    expect(store().moveWidget("s", "right", 4)).toBe("blocked")
    expect(store().moveWidget("a", "right", 4)).toBe(2)
    expect(cells()).toEqual(["s:0,0", "a:1,0", "w:0,1"])
  })

  it("does nothing at an edge", () => {
    edit()

    expect(store().moveWidget("a", "left", 4)).toBeNull()
    expect(store().moveWidget("a", "up", 4)).toBeNull()
    expect(store().moveWidget("c", "down", 4)).toBeNull()
    expect(cells()).toEqual(["a:0,0", "b:1,0", "c:2,0"])
  })

  it("does nothing past the end of the order", () => {
    edit()
    store().resizeWidget("c", { columns: 4, rows: 1 })

    expect(store().moveWidget("b", "right", 4)).toBeNull()
  })

  it("moves in flow order on a narrow board", () => {
    edit()

    expect(store().moveWidget("a", "down", 2)).toBe(2)
    expect(store().draft.map((w) => w.instanceId)).toEqual(["b", "c", "a"])
    expect(store().moveWidget("a", "left", 2)).toBe(1)
    expect(store().draft.map((w) => w.instanceId)).toEqual(["a", "b", "c"])
    expect(store().moveWidget("a", "up", 2)).toBeNull()
  })

  it("is a draft edit only, and refuses outside edit mode", () => {
    store().layoutLoaded(BOARD)
    saves = []
    expect(store().moveWidget("a", "right", 4)).toBeNull()

    store().enterEdit()
    store().moveWidget("a", "right", 4)
    expect(saves).toEqual([])
    store().cancelEdit()
    expect(cells()).toEqual(["a:0,0", "b:1,0", "c:0,1"])
  })
})

describe("settings window and added tile", () => {
  it("opens settings for a tile in edit mode only", () => {
    loadStored()
    store().openSettings("today")
    expect(store().settingsId).toBeNull()

    store().enterEdit()
    store().openSettings("missing")
    expect(store().settingsId).toBeNull()

    store().openSettings("today")
    expect(store().settingsId).toBe("today")
  })

  it("closes settings when the session ends", () => {
    loadStored()
    store().enterEdit()
    store().openSettings("today")
    store().cancelEdit()
    expect(store().settingsId).toBeNull()

    store().enterEdit()
    store().openSettings("today")
    store().done()
    expect(store().settingsId).toBeNull()
  })

  it("remembers the tile it added until the board has used it", () => {
    loadStored()
    store().enterEdit()
    store().addWidget(MANIFESTS["mnemo.streak"])
    expect(store().lastAddedId).toBe("added-1")

    store().clearLastAdded()
    expect(store().lastAddedId).toBeNull()
  })
})

describe("gravity", () => {
  const streak = (instanceId: string, column: number, row: number, order: number, columns = 1, rows = 1) => ({
    instanceId,
    widgetId: "mnemo.streak",
    size: { columns, rows },
    column,
    row,
    order,
    settings: {},
  })
  const COLUMN: OverviewLayoutDto = {
    schemaVersion: 3,
    profileId: "default",
    widgets: [streak("a", 0, 0, 0), streak("b", 0, 1, 1), streak("c", 0, 2, 2), streak("d", 1, 0, 3)],
  }
  const cells = () => dto().widgets.map((w) => `${w.instanceId}:${w.column},${w.row}`)

  function edit(layout = COLUMN): void {
    store().layoutLoaded(layout)
    store().enterEdit()
    saves = []
  }

  function drag(instanceId: string, ...slots: number[]): void {
    store().beginDrag(instanceId)
    for (const slot of slots) moveDragTo(slot)
    store().completeDrag()
  }

  it("shows the packed board while a tile is held, so release changes nothing", () => {
    edit()
    store().beginDrag("a")
    moveDragTo(3)

    const order = store().dragOrder as string[]
    const live = placementsInOrder(store().draft, order, 4)
    const ids = store().draft.map((w) => w.instanceId)
    expect(order).toEqual(["d", "b", "c", "a"])
    expect(live.map((p) => `${p.column},${p.row}`)).toEqual(["3,0", "0,0", "1,0", "2,0"])

    store().completeDrag()
    const shown = computePlacements(store().draft, 4, -1)
    expect(shown).toEqual(order.map((id) => live[ids.indexOf(id)]))
  })

  it("packs the whole board in the new order on release", () => {
    edit()

    drag("a", 3)

    expect(store().draft.map((w) => w.instanceId)).toEqual(["d", "b", "c", "a"])
    expect(cells()).toEqual(["d:0,0", "b:1,0", "c:2,0", "a:3,0"])
  })

  it("leaves nothing changed when a tile goes away and back inside one drag", () => {
    edit({ ...COLUMN, widgets: [streak("a", 0, 0, 0), streak("b", 1, 0, 1), streak("c", 2, 0, 2), streak("d", 3, 0, 3)] })
    const before = cells()

    drag("a", 3, 0)

    expect(cells()).toEqual(before)
  })

  it("stores the packed board a release showed, even where the tile came back to its own slot", () => {
    edit()

    drag("a", 3, 0)

    expect(cells()).toEqual(["a:0,0", "d:1,0", "b:2,0", "c:3,0"])
  })

  it("lets a later tile fill the gap a wider one cannot", () => {
    const wide = { ...streak("w", 0, 1, 3, 4), widgetId: "mnemo.forecast" }
    edit({ ...COLUMN, widgets: [streak("a", 0, 0, 0), streak("x", 1, 0, 1, 2), streak("s", 3, 0, 2), wide] })

    drag("x", 3)

    expect(store().draft.map((w) => w.instanceId)).toEqual(["a", "s", "x", "w"])
    expect(cells()).toEqual(["a:0,0", "s:1,0", "x:2,0", "w:0,1"])
  })

  it("leaves no hole when a tile is removed", () => {
    edit()

    store().removeWidget("b")

    expect(cells()).toEqual(["a:0,0", "d:1,0", "c:2,0"])
  })

  it("pulls the tiles below up when a tile shrinks", () => {
    edit({ ...COLUMN, widgets: [streak("a", 0, 0, 0, 2, 2), streak("b", 0, 2, 1), streak("c", 1, 2, 2)] })

    store().resizeWidget("a", { columns: 2, rows: 1 })

    expect(cells()).toEqual(["a:0,0", "b:2,0", "c:3,0"])
  })

  it("settles beside a tile that grows", () => {
    edit({ ...COLUMN, widgets: [streak("a", 0, 0, 0), streak("b", 0, 1, 1)] })

    store().resizeWidget("a", { columns: 2, rows: 1 })

    expect(cells()).toEqual(["a:0,0", "b:2,0"])
  })

  it("packs the board after a keyboard move", () => {
    edit()

    expect(store().moveWidget("a", "right", 4)).toBe(2)

    expect(cells()).toEqual(["d:0,0", "a:1,0", "b:2,0", "c:3,0"])
  })

  it("puts a removed tile back where it was", () => {
    const widgets = COLUMN.widgets.map((w) => (w.instanceId === "b" ? { ...w, widgetId: "mnemo.flashcard-memory" } : w))
    edit({ ...COLUMN, widgets })
    const removed = store().draft.find((w) => w.instanceId === "b") as (typeof COLUMN.widgets)[number]

    store().removeWidget("b")
    store().restoreWidget(removed, 1, store().undoEpoch)

    expect(cells()).toEqual(["a:0,0", "d:1,0", "b:2,0", "c:3,0"])
  })

  it("places an added tile in the first free cell of a compact board", () => {
    edit({ ...COLUMN, widgets: [streak("a", 0, 0, 0), streak("c", 0, 4, 1)] })

    store().addWidget(MANIFESTS["mnemo.streak"])

    expect(cells()).toEqual(["a:0,0", "c:1,0", "added-1:2,0"])
  })

  it("settles a stored board with a hole when it is opened for editing, and saves nothing", () => {
    store().layoutLoaded({ ...COLUMN, widgets: [streak("a", 0, 0, 0), streak("c", 0, 4, 1)] })
    store().enterEdit()

    expect(cells()).toEqual(["a:0,0", "c:1,0"])
    expect(saves).toEqual([])

    store().cancelEdit()
    expect(cells()).toEqual(["a:0,0", "c:0,4"])
  })

  it("does not move anything when a tile is picked up and put down where it was", () => {
    store().layoutLoaded({ ...COLUMN, widgets: [streak("a", 0, 0, 0), streak("c", 0, 4, 1)] })
    store().enterEdit()
    const before = store().draft

    store().beginDrag("a")
    expect(store().draft).toBe(before)
    store().completeDrag()

    expect(store().draft).toBe(before)
  })
})
