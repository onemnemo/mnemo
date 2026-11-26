// @vitest-environment jsdom
/**
 * The drag gesture end to end, driven with real window events against the real store.
 *
 * Assertions are on the order and the draft's coordinates rather than on anything rendered, for the
 * same reason the store's own tests assert on the DTO: where a tile ends up is the contract, and the pixels are
 * one renderer's opinion about it.
 */

import { act, StrictMode, useRef } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { OverviewLayoutDto } from "@/api/types"

import { useOverviewStore } from "../store"
import type { ManifestLookup, WidgetManifest } from "../widgets/manifest"
import { useBoardDrag, type BoardDrag } from "./useBoardDrag"

// A four-column board at the widest breakpoint: 1040px of content is 249.5px per column once the
// three 14px gaps come out, so column c starts at c * 263.5 and row r at r * (ROW_HEIGHT + GAP).
const BOARD_LEFT = 100
const BOARD_TOP = 50
const BOARD_WIDTH = 1040

/** The grid the harness lays out in. A test can narrow it before starting a gesture. */
let grid = { columnCount: 4 }

function manifestOf(widgetId: string): WidgetManifest {
  // The x.* widgets stand in for tiles of any span, so their stored sizes pass through the snap.
  const supportedSizes = widgetId.startsWith("x.")
    ? [1, 2, 3, 4].map((columns) => ({ columns, rows: 1 }))
    : [
        { columns: 2, rows: 1 },
        { columns: 4, rows: 1 },
      ]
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

const lookup: ManifestLookup = (widgetId) =>
  widgetId === "mnemo.today" || widgetId === "mnemo.recent" || widgetId.startsWith("x.") ? manifestOf(widgetId) : undefined

/** Two 2x1 tiles side by side on the top row and a 4x1 below them. */
const STORED: OverviewLayoutDto = {
  schemaVersion: 3,
  profileId: "default",
  widgets: [
    { instanceId: "a", widgetId: "mnemo.today", size: { columns: 2, rows: 1 }, column: 0, row: 0, order: 0, settings: {} },
    { instanceId: "b", widgetId: "mnemo.recent", size: { columns: 2, rows: 1 }, column: 2, row: 0, order: 1, settings: {} },
    { instanceId: "c", widgetId: "mnemo.today", size: { columns: 4, rows: 1 }, column: 0, row: 1, order: 2, settings: {} },
  ],
}

let drag: BoardDrag | null = null
let root: Root | null = null
let container: HTMLDivElement | null = null
/** Stands in for the tile element the press lands on, so the hook can measure the grab offset. */
let tile: HTMLDivElement | null = null

/** Stands in for WidgetBoard: all the hook needs from it is the column count. */
function Harness() {
  const ref = useRef<HTMLDivElement>(null)
  drag = useBoardDrag(ref, grid)
  return <div ref={ref} />
}

/** A press on a tile, carrying only the fields the hook reads off it. */
function press(instanceId: string, clientX: number, clientY: number) {
  const event = { button: 0, pointerType: "mouse", pointerId: 1, clientX, clientY, currentTarget: tile } as never
  act(() => {
    drag?.onTilePointerDown(event, instanceId)
  })
}

function pointer(type: string, clientX: number, clientY: number) {
  const event = new Event(type) as Event & { clientX: number; clientY: number; pointerId: number }
  event.clientX = clientX
  event.clientY = clientY
  event.pointerId = 1
  act(() => {
    window.dispatchEvent(event)
  })
}

/** Board-local coordinates, which is how every expectation below is easier to read. */
function move(localX: number, localY: number) {
  pointer("pointermove", BOARD_LEFT + localX, BOARD_TOP + localY)
}

function escape() {
  act(() => {
    // On the body, not the window: a real key event reaches the window through the capture phase,
    // and dispatching straight at it would run every window listener in registration order instead.
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
  })
}

function cellOf(instanceId: string) {
  const widget = useOverviewStore.getState().draft.find((candidate) => candidate.instanceId === instanceId)
  return { column: widget?.column, row: widget?.row }
}

/** Swaps the board for another one, which a load cannot do while the harness's edit session is open. */
function reload(layout: OverviewLayoutDto) {
  useOverviewStore.getState().cancelEdit()
  useOverviewStore.getState().layoutLoaded(layout)
}

const boardOrder = () => useOverviewStore.getState().draft.map((widget) => widget.instanceId)
const heldOrder = () => useOverviewStore.getState().dragOrder

beforeEach(() => {
  // One rect for every div: the board and the pressed tile both sit at the board's origin here,
  // which makes a press at the board origin a grab on the tile's own corner.
  vi.spyOn(HTMLDivElement.prototype, "getBoundingClientRect").mockReturnValue({
    left: BOARD_LEFT,
    top: BOARD_TOP,
    width: BOARD_WIDTH,
    height: 120,
  } as DOMRect)

  const store = useOverviewStore.getState()
  store.leaveOverview()
  store.configure({ manifest: lookup, save: vi.fn() })
  store.layoutLoaded(STORED)
  store.enterEdit()
  grid = { columnCount: 4 }

  container = document.createElement("div")
  document.body.appendChild(container)
  tile = document.createElement("div")
  root = createRoot(container)
  act(() => {
    root?.render(<StrictMode><Harness /></StrictMode>)
  })
})

afterEach(() => {
  act(() => {
    root?.unmount()
  })
  root = null
  container?.remove()
  container = null
  tile = null
  drag = null
  useOverviewStore.getState().leaveOverview()
  vi.restoreAllMocks()
})

describe("useBoardDrag", () => {
  it("compares the start threshold per axis, so a diagonal nudge is still a click", () => {
    press("a", BOARD_LEFT, BOARD_TOP)
    // 4 on both axes is inside the threshold on both, and the sum is irrelevant: a radius would
    // have started a drag here.
    move(4, 4)

    expect(useOverviewStore.getState().dragged).toBeNull()
  })

  it("starts once either axis passes the threshold on its own", () => {
    press("a", BOARD_LEFT, BOARD_TOP)
    move(5, 0)

    expect(useOverviewStore.getState().dragged).toBe("a")
    expect(heldOrder()).toEqual(["a", "b", "c"])
  })

  it("lets the tile follow the pointer, stopping at the right edge", () => {
    press("a", BOARD_LEFT, BOARD_TOP)
    move(600, 60)

    // A 2x1 tile is 513px wide, so its left edge cannot pass 527 without hanging off a 1040px
    // board. The pointer is welcome to go further; the tile is not.
    expect(useOverviewStore.getState().dragPosition).toEqual({ x: 527, y: 60 })
  })

  it("keeps the order until the pointer is past the middle of the neighbour", () => {
    press("a", BOARD_LEFT, BOARD_TOP)
    // "b" spans 527 to 1040, so its middle is at 783.
    move(700, 60)
    expect(heldOrder()).toEqual(["a", "b", "c"])

    move(790, 60)
    expect(heldOrder()).toEqual(["b", "a", "c"])
  })

  it("does not write anything onto the draft while the tile is held", () => {
    const before = useOverviewStore.getState().draft
    press("a", BOARD_LEFT, BOARD_TOP)
    move(790, 60)

    expect(useOverviewStore.getState().draft).toBe(before)
  })

  it("holds still when the pointer wobbles at the edge of a neighbour", () => {
    press("a", BOARD_LEFT, BOARD_TOP)
    move(790, 60)
    const passed = heldOrder()

    // Back across the old boundary but nowhere near the middle of "b", which has moved left.
    move(780, 60)
    move(770, 70)
    move(790, 50)

    expect(heldOrder()).toEqual(passed)
  })

  it("moves down past the row below once the pointer is past its middle", () => {
    press("a", BOARD_LEFT, BOARD_TOP)
    move(100, 250)
    expect(heldOrder()).toEqual(["a", "b", "c"])

    // "c" fills the second row, which starts 194px down and is 180 high.
    move(100, 300)
    expect(heldOrder()).toEqual(["b", "c", "a"])
  })

  it("commits the order and packs every tile on release", () => {
    press("a", BOARD_LEFT, BOARD_TOP)
    move(790, 60)
    pointer("pointerup", BOARD_LEFT + 790, BOARD_TOP + 60)

    expect(boardOrder()).toEqual(["b", "a", "c"])
    expect(cellOf("b")).toEqual({ column: 0, row: 0 })
    expect(cellOf("a")).toEqual({ column: 2, row: 0 })
    expect(cellOf("c")).toEqual({ column: 0, row: 1 })
    const state = useOverviewStore.getState()
    expect(state.dragged).toBeNull()
    expect(state.dragOrder).toBeNull()
    expect(state.dragPosition).toBeNull()
  })

  it("keeps the stored cells when the tile is let go where it started", () => {
    press("a", BOARD_LEFT, BOARD_TOP)
    move(790, 60)
    move(10, 60)
    pointer("pointerup", BOARD_LEFT + 10, BOARD_TOP + 60)

    expect(boardOrder()).toEqual(["a", "b", "c"])
    expect(cellOf("b")).toEqual({ column: 2, row: 0 })
  })

  it("reorders the same way below the widest breakpoint", () => {
    grid = { columnCount: 2 }
    act(() => {
      root?.render(<Harness />)
    })
    press("b", BOARD_LEFT, BOARD_TOP)
    // At two columns "a" is the whole top row and "b" is under it, so the top of "a" is past its middle going up.
    move(10, 10)
    pointer("pointerup", BOARD_LEFT + 10, BOARD_TOP + 10)

    expect(boardOrder()).toEqual(["b", "a", "c"])
  })

  const mixed = (cells: Record<string, [number, number]>): OverviewLayoutDto => ({
    schemaVersion: 3,
    profileId: "default",
    widgets: [
      { instanceId: "a", widgetId: "x.wide", size: { columns: 3, rows: 1 }, column: cells.a[0], row: cells.a[1], order: 0, settings: {} },
      { instanceId: "c", widgetId: "x.small", size: { columns: 1, rows: 1 }, column: cells.c[0], row: cells.c[1], order: 1, settings: {} },
      { instanceId: "b", widgetId: "x.pair", size: { columns: 2, rows: 1 }, column: cells.b[0], row: cells.b[1], order: 2, settings: {} },
    ],
  })

  it("shows a small tile below a wide one at two columns and stores the dense pack", () => {
    reload(mixed({ a: [0, 0], c: [3, 0], b: [0, 1] }))
    useOverviewStore.getState().enterEdit()
    grid = { columnCount: 2 }
    act(() => {
      root?.render(<Harness />)
    })

    // At two columns the board reads a, c, b one under the other, so c is the middle row.
    press("c", BOARD_LEFT, BOARD_TOP + 194)
    move(100, 530)
    expect(heldOrder()).toEqual(["a", "b", "c"])
    pointer("pointerup", BOARD_LEFT + 100, BOARD_TOP + 530)

    // The stored board is the dense four column pack, which puts the small tile back beside the wide one.
    expect(boardOrder()).toEqual(["a", "c", "b"])
    expect(cellOf("c")).toEqual({ column: 3, row: 0 })
    expect(cellOf("b")).toEqual({ column: 0, row: 1 })
  })

  it("stores no hole when a narrow drag moves a small tile below a wide one", () => {
    const tileOf = (id: string, columns: number, column: number, row: number, order: number) => ({
      instanceId: id, widgetId: "x.any", size: { columns, rows: 1 }, column, row, order, settings: {},
    })
    reload({
      schemaVersion: 3,
      profileId: "default",
      widgets: [tileOf("a", 2, 0, 0, 0), tileOf("c", 1, 2, 0, 1), tileOf("b", 4, 0, 1, 2)],
    })
    useOverviewStore.getState().enterEdit()
    const opened = useOverviewStore.getState().draft
    grid = { columnCount: 2 }
    act(() => {
      root?.render(<Harness />)
    })

    press("c", BOARD_LEFT, BOARD_TOP + 194)
    move(100, 520)
    expect(useOverviewStore.getState().draft).toBe(opened)
    pointer("pointerup", BOARD_LEFT + 100, BOARD_TOP + 520)

    expect(boardOrder()).toEqual(["a", "c", "b"])
    expect(cellOf("c")).toEqual({ column: 2, row: 0 })
    expect(cellOf("b")).toEqual({ column: 0, row: 1 })
  })

  it("commits nothing when a release leaves the board looking as it did", () => {
    reload(mixed({ a: [0, 0], c: [3, 0], b: [0, 1] }))
    useOverviewStore.getState().enterEdit()
    const before = useOverviewStore.getState().draft

    // c sits in the hole beside a. Asking for the end puts it back in the hole, so nothing moves.
    press("c", BOARD_LEFT + 800, BOARD_TOP)
    move(800, 500)
    pointer("pointerup", BOARD_LEFT + 800, BOARD_TOP + 500)

    expect(useOverviewStore.getState().draft).toBe(before)
  })

  it("puts everything back on Escape without letting the page end the edit session", () => {
    const pageEscape = vi.fn()
    window.addEventListener("keydown", pageEscape)
    const before = useOverviewStore.getState().draft

    press("a", BOARD_LEFT, BOARD_TOP)
    move(790, 60)
    escape()

    expect(useOverviewStore.getState().draft).toBe(before)
    expect(useOverviewStore.getState().dragged).toBeNull()
    expect(useOverviewStore.getState().dragOrder).toBeNull()
    // Still editing: Escape belonged to the drag, and a session that ended here would throw away
    // every other change the user made before picking the tile up.
    expect(useOverviewStore.getState().isEditMode).toBe(true)
    expect(pageEscape).not.toHaveBeenCalled()

    window.removeEventListener("keydown", pageEscape)
  })

  it("puts everything back when the gesture is taken away", () => {
    press("a", BOARD_LEFT, BOARD_TOP)
    move(790, 60)
    pointer("pointercancel", BOARD_LEFT + 790, BOARD_TOP + 60)

    expect(boardOrder()).toEqual(["a", "b", "c"])
    expect(cellOf("a")).toEqual({ column: 0, row: 0 })
    expect(useOverviewStore.getState().dragged).toBeNull()
  })

  it("does nothing at all for a press that never crossed the threshold", () => {
    press("a", BOARD_LEFT, BOARD_TOP)
    move(3, 3)
    pointer("pointerup", BOARD_LEFT + 3, BOARD_TOP + 3)

    expect(cellOf("a")).toEqual({ column: 0, row: 0 })
    expect(useOverviewStore.getState().dragPosition).toBeNull()
  })

  it("stops listening once the gesture is over", () => {
    press("a", BOARD_LEFT, BOARD_TOP)
    move(790, 60)
    pointer("pointerup", BOARD_LEFT + 790, BOARD_TOP + 60)
    // A stale listener would treat this as a drag still in flight and move the tile again.
    move(60, 60)

    expect(boardOrder()).toEqual(["b", "a", "c"])
    expect(useOverviewStore.getState().dragOrder).toBeNull()
  })
})
