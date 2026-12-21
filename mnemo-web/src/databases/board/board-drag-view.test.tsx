// @vitest-environment jsdom

/** Dragging board cards under StrictMode: between and within columns, sorts, filters, Escape and touch. */

import { act } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useToastStore } from "@/stores/toast"

import { entriesForTests, undo } from "../history"
import { button, key, pointer, rowDto, settle, ViewHarness } from "../layout/view-test-support"

const hoisted = vi.hoisted(() => ({ undo: vi.fn(), peek: vi.fn(), page: vi.fn(), mac: false }))
vi.mock("@/trash/undo", () => ({ useUndoDelete: () => hoisted.undo }))
vi.mock("@/peek/store", async (original) => ({ ...(await original<typeof import("@/peek/store")>()), openRowInPeek: hoisted.peek }))
vi.mock("@/app/router", async (original) => ({ ...(await original<typeof import("@/app/router")>()), navigateTo: hoisted.page }))
vi.mock("@/keybinds/chord", async (original) => ({
  ...(await original<typeof import("@/keybinds/chord")>()),
  get isMac() {
    return hoisted.mac
  },
}))

const statusProperty = {
  id: "s",
  name: "Status",
  type: "status",
  config: {
    options: [
      { id: "todo", name: "Not started", group: "todo" },
      { id: "doing", name: "In progress", group: "doing" },
      { id: "done", name: "Done", group: "done" },
      { id: "old", name: "Old", group: "done", deleted: true },
    ],
  },
}
const properties = [{ id: "title", name: "Name", type: "title" }, { id: "qty", name: "Pages", type: "number" }, statusProperty]
const boardView = { id: "v1", name: "Board", layout: "board", order: "a", group: { propertyId: "s" } }
const at = (id: string, qty: number) => ({ s: { t: "status", v: id }, qty: { t: "number", v: qty } })
const rows = [rowDto(1, at("todo", 3)), rowDto(2, at("todo", 1)), rowDto(3, at("done", 2)), rowDto(4, at("old", 5))]

const COLUMN = 284
const CARD = 80

let harness: ViewHarness

/** Lays the board out as a browser would: columns 284 px apart, cards 80 px apart under a 40 px header. */
function layOut(boardWidth = 1400) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const rect = (x: number, y: number, width: number, height: number) => ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect
    const column = this.closest("[data-column-key]")
    const left = column ? [...document.querySelectorAll("[data-column-key]")].indexOf(column) * COLUMN : 0
    if (this.matches("[data-column-key]")) return rect(left, 0, 272, 2000)
    if (this.matches("[data-column-header]")) return rect(left, 0, 272, 34)
    if (this.matches("[data-row-id]") && column) return rect(left, 40 + [...column.querySelectorAll("[data-row-id]")].indexOf(this) * CARD, 272, 74)
    if (this.matches("[data-database-board]")) return rect(0, 0, boardWidth, 800)
    return rect(0, 0, 1400, 800)
  })
}

beforeEach(() => {
  harness = new ViewHarness()
  useToastStore.setState({ toasts: [] })
})

afterEach(() => harness.dispose())

const card = (rowId: string) => harness.host.querySelector<HTMLElement>(`[data-row-id="${rowId}"]`)!
const parts = () => entriesForTests("db").undo.map((entry) => entry.parts.map((part) => part.kind))
const columnX = (index: number) => index * COLUMN + 100

function dragTo(rowId: string, x: number, y: number, init: PointerEventInit = {}) {
  const box = card(rowId).getBoundingClientRect()
  pointer(card(rowId), "pointerdown", { clientX: box.left + 20, clientY: box.top + 20, ...init })
  pointer(window, "pointermove", { clientX: box.left + 30, clientY: box.top + 30, buttons: 1, ...init })
  pointer(window, "pointermove", { clientX: x, clientY: y, buttons: 1, ...init })
}
const drop = () => pointer(window, "pointerup", { clientX: 0, clientY: 0 })
/** Lets one frame run, in which the drag works out where the card would go. */
const frame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))

function mountBoard(view: object = boardView, boardWidth?: number) {
  harness.mount([view], { rows, props: properties })
  layOut(boardWidth)
}

describe("dragging a card", () => {
  it("moves it to another column with its value and place as one entry, which undo puts back", async () => {
    mountBoard()
    dragTo("r1", columnX(1), 300)
    await frame()
    expect(harness.host.querySelector("[data-drop-line='opt:doing']")).not.toBeNull()
    expect(card("r1").className).toContain("opacity-50")
    drop()
    await settle()
    expect(harness.writesTo(/\/rows\/r1\/cells$/).map((call) => call.body)).toEqual([{ set: { s: { t: "status", v: "doing" } } }])
    expect(harness.writesTo(/\/rows\/r1\/position$/)).toHaveLength(1)
    expect(parts()).toEqual([["cells", "row-moved"]])
    await act(() => undo("db"))
    await settle()
    expect(JSON.stringify(harness.writesTo(/\/cells\/batch$/).at(-1)?.body)).toContain('"v":"todo"')
    expect(harness.writesTo(/\/rows\/r1\/position\/restore$/).map((call) => call.body)).toEqual([{ viewId: "v1", expect: "000001m", set: null }])
    expect(entriesForTests("db").undo).toHaveLength(0)
    expect(entriesForTests("db").redo).toHaveLength(1)
  })

  it("moves it within its column without writing a value", async () => {
    mountBoard()
    dragTo("r2", columnX(0), 45)
    drop()
    await settle()
    expect(harness.writesTo(/\/cells$/)).toEqual([])
    expect(harness.writesTo(/\/rows\/r2\/position$/)[0]?.body).toMatchObject({ beforeRowId: "r1" })
    expect(parts()).toEqual([["row-moved"]])
  })

  it("writes nothing when dropped where it was", async () => {
    mountBoard()
    dragTo("r1", columnX(0), 60)
    drop()
    await settle()
    expect(harness.writes()).toEqual([])
  })

  it.each([
    ["to the left of", -200, 300],
    ["below", columnX(1), 1000],
  ])("moves nothing when the card is let go %s the board", async (_where, x, y) => {
    mountBoard()
    dragTo("r3", columnX(1), 300)
    await frame()
    expect(harness.host.querySelector("[data-drop-line]")).not.toBeNull()
    pointer(window, "pointermove", { clientX: x, clientY: y, buttons: 1 })
    await frame()
    expect(harness.host.querySelector("[data-drop-line]")).toBeNull()
    drop()
    await settle()
    expect(harness.writes()).toEqual([])
  })

  it("takes a card on a column of a wide board that runs past the text column", async () => {
    mountBoard(boardView, 400)
    dragTo("r1", columnX(2), 300)
    await frame()
    expect(harness.host.querySelector("[data-drop-line='opt:done']")).not.toBeNull()
    drop()
    await settle()
    expect(harness.writesTo(/\/rows\/r1\/cells$/).map((call) => call.body)).toEqual([{ set: { s: { t: "status", v: "done" } } }])
  })

  it("takes a card let go between two columns", async () => {
    mountBoard()
    dragTo("r1", COLUMN - 2, 300)
    drop()
    await settle()
    expect(harness.writesTo(/\/rows\/r1\/cells$/)).toHaveLength(1)
  })

  it("stops on Escape and writes nothing", async () => {
    mountBoard()
    dragTo("r1", columnX(1), 300)
    await frame()
    expect(harness.host.querySelector("[data-drop-line]")).not.toBeNull()
    key(document.body, "Escape")
    expect(harness.host.querySelector("[data-drop-line]")).toBeNull()
    drop()
    await settle()
    expect(harness.writes()).toEqual([])
  })

  it("takes no drop on a deleted option's column", async () => {
    mountBoard()
    dragTo("r1", columnX(3), 300)
    await frame()
    expect(harness.host.querySelector("[data-drop-line]")).toBeNull()
    drop()
    await settle()
    expect(harness.writes()).toEqual([])
  })

  it.each([
    ["Ctrl", false, { ctrlKey: true }],
    ["Cmd", true, { metaKey: true }],
  ])("takes the move back with %s+Z and puts it back with %s+Shift+Z", async (_name, mac, primary) => {
    hoisted.mac = mac
    try {
      mountBoard()
      dragTo("r1", columnX(1), 300)
      drop()
      await settle()
      const view = harness.host.querySelector<HTMLElement>("[data-database-state]")!
      key(view, "z", primary)
      await settle()
      expect(JSON.stringify(harness.writesTo(/\/cells\/batch$/).at(-1)?.body)).toContain('"v":"todo"')
      expect(entriesForTests("db").redo).toHaveLength(1)
      key(view, "z", { ...primary, shiftKey: true })
      await settle()
      expect(JSON.stringify(harness.writesTo(/\/cells\/batch$/).at(-1)?.body)).toContain('"v":"doing"')
      expect(harness.writesTo(/\/rows\/r1\/position\/restore$/).map((call) => (call.body as { set: unknown }).set)).toEqual([null, "000001m"])
      expect(entriesForTests("db").undo).toHaveLength(1)
    } finally {
      hoisted.mac = false
    }
  })

  const sortedView = { ...boardView, sorts: [{ id: "so1", propertyId: "qty", direction: "asc" }] }

  it("asks about the sort, records the cleared sort with the move, and one undo puts all of it back", async () => {
    mountBoard(sortedView)
    dragTo("r1", columnX(1), 300)
    drop()
    await settle()
    act(() => button("Remove sorting")!.click())
    await settle()
    expect(parts()).toEqual([["schema", "cells", "row-moved"]])
    expect(harness.writesTo(/\/views\/v1$/).map((call) => call.body)).toEqual([{ clear: ["sorts"] }])
    await act(() => undo("db"))
    await settle()
    expect(harness.writesTo(/\/schema\/restore$/).map((call) => call.body)).toEqual([
      { changes: [expect.objectContaining({ kind: "view", viewId: "v1", set: { sorts: sortedView.sorts } })] },
    ])
    expect(JSON.stringify(harness.writesTo(/\/cells\/batch$/).at(-1)?.body)).toContain('"v":"todo"')
    expect(harness.writesTo(/\/rows\/r1\/position\/restore$/)).toHaveLength(1)
    expect(entriesForTests("db").undo).toHaveLength(0)
  })

  it("writes only the value when the sort is kept", async () => {
    mountBoard(sortedView)
    dragTo("r1", columnX(1), 300)
    drop()
    await settle()
    act(() => button("Keep sorting")!.click())
    await settle()
    expect(harness.writesTo(/\/rows\/r1\/cells$/).map((call) => call.body)).toEqual([{ set: { s: { t: "status", v: "doing" } } }])
    expect(harness.writesTo(/\/views\/v1$/)).toEqual([])
    expect(harness.writesTo(/\/position$/)).toEqual([])
    expect(parts()).toEqual([["cells"]])
  })

  it("writes nothing when the sort prompt is closed with Escape", async () => {
    mountBoard(sortedView)
    dragTo("r1", columnX(1), 300)
    drop()
    await settle()
    expect(button("Keep sorting")).toBeDefined()
    key(document.activeElement ?? document.body, "Escape")
    await settle()
    expect(button("Keep sorting")).toBeUndefined()
    expect(harness.writes()).toEqual([])
    expect(entriesForTests("db").undo).toHaveLength(0)
  })

  it("says when a filter hides the card it moved, and its Undo puts it back", async () => {
    mountBoard({ ...boardView, filters: [{ id: "f1", propertyId: "s", condition: "is", value: ["todo", "doing"] }] })
    dragTo("r1", columnX(2), 300)
    drop()
    await settle()
    const shown = useToastStore.getState().toasts.find((toast) => toast.title === "Moved to Done. This card is hidden by a filter.")
    expect(shown).toBeDefined()
    expect(entriesForTests("db").undo).toHaveLength(1)
    await act(async () => {
      shown?.primary?.onClick()
      await Promise.resolve()
    })
    await settle()
    expect(entriesForTests("db").undo).toHaveLength(0)
    expect(JSON.stringify(harness.writesTo(/\/cells\/batch$/).at(-1)?.body)).toContain('"v":"todo"')
    expect(card("r1")).not.toBeNull()
  })
})

describe("touch", () => {
  it("scrolls on a swipe, and drags after a press held still for 300 ms", async () => {
    mountBoard()
    dragTo("r1", columnX(1), 300, { pointerType: "touch" })
    await frame()
    expect(harness.host.querySelector("[data-drop-line]")).toBeNull()
    drop()

    const box = card("r1").getBoundingClientRect()
    pointer(card("r1"), "pointerdown", { clientX: box.left + 20, clientY: box.top + 20, pointerType: "touch" })
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 350)))
    pointer(window, "pointermove", { clientX: columnX(1), clientY: 300, buttons: 1, pointerType: "touch" })
    await frame()
    expect(harness.host.querySelector("[data-drop-line='opt:doing']")).not.toBeNull()
    drop()
    await settle()
    expect(harness.writesTo(/\/rows\/r1\/cells$/)).toHaveLength(1)
  })
})

describe("read only", () => {
  it("does not drag", async () => {
    harness.mount([boardView], { rows, props: properties, editable: false })
    layOut()
    dragTo("r1", columnX(1), 300)
    expect(harness.host.querySelector("[data-drop-line]")).toBeNull()
    drop()
    await settle()
    expect(harness.writes()).toEqual([])
  })
})
