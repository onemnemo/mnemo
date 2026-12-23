// @vitest-environment jsdom

/** The board layout under StrictMode with the real English strings: columns, cards, new cards, keys and settings. */

import { act } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { databaseRowsKey, rowFromDto } from "../api"
import { entriesForTests, undo } from "../history"
import { button, click, found, key, menuItem, pointer, rowDto, settle, ViewHarness } from "../layout/view-test-support"

const hoisted = vi.hoisted(() => ({ undo: vi.fn(), peek: vi.fn(), page: vi.fn(), drawn: vi.fn() }))
vi.mock("../layout/item-values", async (original) => {
  const real = await original<typeof import("../layout/item-values")>()
  return {
    ...real,
    hasValue: (...args: Parameters<typeof real.hasValue>) => {
      hoisted.drawn(args[0].noteId)
      return real.hasValue(...args)
    },
  }
})
vi.mock("@/trash/undo", () => ({ useUndoDelete: () => hoisted.undo }))
vi.mock("@/peek/store", async (original) => ({ ...(await original<typeof import("@/peek/store")>()), openRowInPeek: hoisted.peek }))
vi.mock("@/app/router", async (original) => ({ ...(await original<typeof import("@/app/router")>()), navigateTo: hoisted.page }))
vi.mock("@/keybinds/chord", async (original) => ({ ...(await original<typeof import("@/keybinds/chord")>()), isMac: false }))

const statusProperty = {
  id: "s",
  name: "Status",
  type: "status",
  config: {
    options: [
      { id: "todo", name: "Not started", group: "todo" },
      { id: "doing", name: "In progress", group: "doing" },
      { id: "done", name: "Done", group: "done" },
    ],
  },
}
const properties = [{ id: "title", name: "Name", type: "title" }, { id: "qty", name: "Pages", type: "number" }, statusProperty]
const boardView = { id: "v1", name: "Board", layout: "board", order: "a", group: { propertyId: "s" }, visible: ["title", "qty", "s"] }
const at = (id: string) => ({ s: { t: "status", v: id } })
const rows = [rowDto(1, { ...at("todo"), qty: { t: "number", v: 4 } }), rowDto(2, at("todo")), rowDto(3, at("done"))]

let harness: ViewHarness

beforeEach(() => {
  harness = new ViewHarness()
  hoisted.peek.mockClear()
})

afterEach(() => harness.dispose())

const board = () => harness.host.querySelector<HTMLElement>("[data-database-board]")!
const columnKeys = () => [...harness.host.querySelectorAll<HTMLElement>("[data-column-key]")].map((el) => el.dataset.columnKey)
const cardsIn = (key: string) => [...harness.host.querySelectorAll<HTMLElement>(`[data-column-key="${key}"] [data-row-id]`)].map((el) => el.dataset.rowId)
const card = (rowId: string) => harness.host.querySelector<HTMLElement>(`[data-row-id="${rowId}"]`)!
const active = () => harness.host.querySelector<HTMLElement>("[data-active]")?.dataset.rowId
const ticked = () => [...harness.host.querySelectorAll<HTMLElement>("[data-row-id][aria-selected='true']")].map((el) => el.dataset.rowId)
const startsWith = (selector: string, prefix: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.trim().startsWith(prefix))
const labels = () => entriesForTests("db").undo.map((entry) => entry.label)

describe("columns and cards", () => {
  it("draws a column per option in option order, empty ones included", () => {
    harness.mount([boardView], { rows, props: properties })
    // A Status always has a value, so its No value column shows only when it holds cards.
    expect(columnKeys()).toEqual(["opt:todo", "opt:doing", "opt:done"])
    expect(cardsIn("opt:todo")).toEqual(["r1", "r2"])
    expect(cardsIn("opt:doing")).toEqual([])
    expect(cardsIn("opt:done")).toEqual(["r3"])
  })

  it("names each column for a screen reader", () => {
    harness.mount([boardView], { rows, props: properties })
    expect([...harness.host.querySelectorAll("[data-column-key]")].map((el) => el.getAttribute("aria-label"))).toEqual(["Not started", "In progress", "Done"])
  })

  it("shows the title and the values a card has, without the column's own property", () => {
    harness.mount([boardView], { rows, props: properties })
    expect(card("r1").textContent).toContain("Row 1")
    expect(card("r1").querySelector("[data-property-id='qty']")?.textContent).toBe("Pages4")
    expect(card("r1").querySelector("[data-property-id='s']")).toBeNull()
    expect(card("r2").querySelectorAll("[data-property-id]")).toHaveLength(0)
  })

  it("writes a date with its year only when that is not this year", () => {
    const year = new Date().getFullYear()
    const due = (rowYear: number) => ({ ...at("todo"), due: { t: "date", v: { start: `${String(rowYear)}-03-05` } } })
    harness.mount([{ ...boardView, visible: ["title", "due"] }], {
      rows: [rowDto(1, due(year)), rowDto(2, due(year + 1))],
      props: [...properties, { id: "due", name: "Due", type: "date" }],
    })
    expect(card("r1").querySelector("[data-property-id='due']")?.textContent).toBe("Mar 5")
    expect(card("r2").querySelector("[data-property-id='due']")?.textContent).toBe(`Mar 5, ${String(year + 1)}`)
  })

  it("shows fifty cards in a column and fifty more on Load more", () => {
    const many = Array.from({ length: 120 }, (_, index) => rowDto(index + 1, at("todo")))
    harness.mount([boardView], { rows: many, props: properties })
    expect(cardsIn("opt:todo")).toHaveLength(50)
    act(() => harness.host.querySelector<HTMLElement>("[data-load-more='opt:todo']")!.click())
    expect(cardsIn("opt:todo")).toHaveLength(100)
    act(() => harness.host.querySelector<HTMLElement>("[data-load-more='opt:todo']")!.click())
    expect(cardsIn("opt:todo")).toHaveLength(120)
    expect(harness.host.querySelector("[data-load-more='opt:todo']")).toBeNull()
  })

  it("draws only the card whose value changed again", async () => {
    harness.mount([boardView], { rows, props: properties })
    hoisted.drawn.mockClear()
    act(() => {
      harness.client.setQueryData<ReturnType<typeof rowFromDto>[]>(databaseRowsKey("db"), (old) =>
        old!.map((row) => (row.noteId === "r1" ? { ...row, values: { ...row.values, qty: { kind: "number", value: 5 } } } : row)),
      )
    })
    await settle()
    expect(card("r1").textContent).toContain("5")
    expect(new Set(hoisted.drawn.mock.calls.map(([id]) => id as string))).toEqual(new Set(["r1"]))
  })

  it("opens a card on a click and ticks it on Ctrl+click", () => {
    harness.mount([boardView], { rows, props: properties })
    click(card("r3"))
    expect(hoisted.peek).toHaveBeenCalledWith("r3", "db", expect.any(String))
    click(card("r1"), { ctrlKey: true })
    click(card("r3"), { ctrlKey: true })
    expect(ticked()).toEqual(["r1", "r3"])
  })

  it("does not open a card when its menu is used", async () => {
    harness.mount([boardView], { rows, props: properties })
    click(card("r1").querySelector("[aria-label='Page options']")!)
    await settle()
    const edit = menuItem("Edit property")!
    pointer(edit, "pointerdown")
    click(edit)
    await settle()
    expect(hoisted.peek).not.toHaveBeenCalled()
  })

  it("writes a value picked from Edit property on a card", async () => {
    harness.mount([boardView], { rows, props: properties })
    click(card("r1").querySelector("[aria-label='Page options']")!)
    const edit = await found("Edit property", () => menuItem("Edit property"))
    pointer(edit, "pointerdown")
    click(edit)
    const status = await found("Status", () => menuItem("Status"))
    act(() => status.click())
    const done = await found("Done", () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent?.startsWith("Done")))
    pointer(done, "pointerdown")
    act(() => done.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })))
    click(done)
    await settle()
    expect(harness.writesTo(/\/cells/)[0]?.body).toMatchObject({ set: { s: { t: "status", v: "done" } } })
  })
})

describe("new cards", () => {
  it("adds a card at the top of a column with the column's value, as one entry", async () => {
    harness.mount([boardView], { rows, props: properties })
    const plus = harness.host.querySelector<HTMLElement>(`[data-column-key="opt:todo"] button[aria-label="Add a page to this column"]`)!
    act(() => plus.click())
    await settle()
    const made = harness.writesTo(/\/rows$/)
    expect(made).toHaveLength(1)
    expect(made[0].body).toMatchObject({ beforeRowId: "r1", cells: { s: { t: "status", v: "todo" } } })
    expect(labels()).toEqual(["Rows"])
  })

  it("adds a card at the bottom of an empty column from New page", async () => {
    harness.mount([boardView], { rows, props: properties })
    const line = startsWith(`[data-column-key="opt:doing"] button`, "New page")!
    act(() => line.click())
    await settle()
    const made = harness.writesTo(/\/rows$/)
    expect(made).toHaveLength(1)
    expect(made[0].body).toMatchObject({ cells: { s: { t: "status", v: "doing" } } })
    expect((made[0].body as { beforeRowId?: string | null }).beforeRowId ?? null).toBeNull()
  })

  it("adds no card to a deleted option's column, and keeps its cards", () => {
    const gone = { ...statusProperty, config: { options: [...statusProperty.config.options, { id: "old", name: "Old", group: "done", deleted: true }] } }
    harness.mount([boardView], { rows: [...rows, rowDto(4, at("old"))], props: [properties[0], properties[1], gone] })
    expect(cardsIn("opt:old")).toEqual(["r4"])
    expect(harness.host.querySelector(`[data-column-key="opt:old"] button[aria-label="Add a page to this column"]`)).toBeNull()
    expect(startsWith(`[data-column-key="opt:old"] button`, "New page")).toBeUndefined()
  })
})

describe("keys", () => {
  it("moves across columns, skipping an empty one, and trashes the active card with Delete", async () => {
    harness.mount([boardView], { rows, props: properties })
    act(() => board().focus())
    key(board(), "ArrowDown")
    expect(active()).toBe("r1")
    key(board(), "ArrowRight")
    expect(active()).toBe("r3")
    key(board(), "ArrowLeft")
    expect(active()).toBe("r1")
    key(board(), "Delete")
    await settle()
    expect(harness.writesTo(/\/rows\/trash$/)[0]?.body).toMatchObject({ noteIds: ["r1"] })
  })

  it("makes no card active on a press in the board, where the browser calls the focus visible", () => {
    const matches = Element.prototype.matches
    const spy = vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":focus-visible" ? true : matches.call(this, selector)
    })
    try {
      harness.mount([boardView], { rows, props: properties })
      pointer(harness.host.querySelector('[data-column-key="opt:doing"]')!, "pointerdown")
      expect(document.activeElement).toBe(board())
      expect(active()).toBeUndefined()
      key(board(), "ArrowDown")
      expect(active()).toBe("r1")
    } finally {
      spy.mockRestore()
    }
  })

  it("renames the active card with F2", async () => {
    harness.mount([boardView], { rows, props: properties })
    act(() => board().focus())
    key(board(), "ArrowDown")
    key(board(), "F2")
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Row name"]')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Renamed")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    key(input, "Enter")
    await settle()
    expect(JSON.stringify(harness.writes().filter((call) => /\/notes\/r1/.test(call.url)))).toContain("Renamed")
  })

  it("leaves a rename from elsewhere alone when F2 is let go of untouched", async () => {
    harness.mount([boardView], { rows, props: properties })
    act(() => board().focus())
    key(board(), "ArrowDown")
    key(board(), "F2")
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Row name"]')!
    act(() => {
      harness.client.setQueryData(databaseRowsKey("db"), harness.rows.map((row) => rowFromDto(row.noteId === "r1" ? { ...row, title: "Renamed elsewhere" } : row)))
    })
    await settle()
    key(input, "Enter")
    await settle()
    expect(harness.writes()).toEqual([])
    expect(card("r1").textContent).toContain("Renamed elsewhere")
  })

  it("opens the active card's menu from the keyboard and takes the keys back when it closes", async () => {
    harness.mount([boardView], { rows, props: properties })
    act(() => board().focus())
    key(board(), "F10", { shiftKey: true })
    expect(menuItem("Duplicate")).toBeUndefined()
    key(board(), "ArrowDown")
    for (const [name, init] of [["F10", { shiftKey: true }], ["ContextMenu", {}]] as const) {
      expect(key(board(), name, init).defaultPrevented).toBe(true)
      const item = await found("the menu", () => menuItem("Duplicate"))
      expect(document.activeElement).not.toBe(board())
      key(item, "Escape")
      await settle()
      expect(menuItem("Duplicate")).toBeUndefined()
      expect(document.activeElement).toBe(board())
      expect(active()).toBe("r1")
    }
    expect(ticked()).toEqual([])
  })

  it("opens no second menu when the menu key's own event lands in the open one", async () => {
    harness.mount([boardView], { rows, props: properties })
    act(() => board().focus())
    key(board(), "ArrowDown")
    key(board(), "ContextMenu")
    const item = await found("the menu", () => menuItem("Duplicate"))
    act(() => void item.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })))
    await settle()
    expect(item.isConnected).toBe(true)
    expect(document.querySelectorAll("[role='menu']")).toHaveLength(1)
  })

  it("leaves the focus in the title field when Rename is chosen from that menu", async () => {
    harness.mount([boardView], { rows, props: properties })
    act(() => board().focus())
    key(board(), "ArrowDown")
    key(board(), "F10", { shiftKey: true })
    const item = await found("the menu", () => menuItem("Rename"))
    click(item)
    await settle()
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Row name")
  })
})

describe("read only", () => {
  it("has no add, rename or menu, and a card still opens", () => {
    harness.mount([boardView], { rows, props: properties, editable: false })
    expect(button("Add a page to this column")).toBeUndefined()
    expect(startsWith("button", "New page")).toBeUndefined()
    expect(button("Rename")).toBeUndefined()
    click(card("r1"))
    expect(hoisted.peek).toHaveBeenCalledWith("r1", "db", expect.any(String))
  })
})

describe("the group a board needs", () => {
  const switchTo = async (layout: string) => {
    act(() => button("View settings")!.click())
    act(() => startsWith("button", "Layout")!.click())
    act(() => startsWith("button[aria-pressed]", layout)!.click())
    await settle()
    act(() => button("View settings")!.click())
    await settle()
  }

  it.each([
    ["no grouping", {}],
    ["a grouping chosen by hand", { group: { propertyId: "s", hideEmpty: false } }],
  ])("leaves a table with %s as it was after a visit to Board", async (_, stored) => {
    harness.mount([{ id: "v1", name: "All", layout: "table", order: "a", ...stored }], { rows, props: properties })
    await switchTo("Board")
    expect(cardsIn("opt:todo")).toEqual(["r1", "r2"])
    await switchTo("Table")
    expect(harness.writesTo(/\/views\/v1$/).map((call) => call.body)).toEqual([{ set: { layout: "board" } }, { set: { layout: "table" } }])
    expect(harness.host.querySelectorAll("[data-group-key]").length > 0).toBe("group" in stored)
    await act(() => undo("db"))
    await settle()
    expect(JSON.stringify(harness.writes().at(-1))).toContain('"layout":"board"')
  })

  it("hides a column of a board with no stored grouping", async () => {
    harness.mount([{ id: "v1", name: "All", layout: "board", order: "a" }], { rows, props: properties })
    act(() => button("View settings")!.click())
    act(() => startsWith("button", "Group by")!.click())
    act(() => document.querySelector<HTMLElement>("[data-board-column='opt:done'] [role='switch']")!.click())
    await settle()
    expect(harness.writesTo(/\/views\/v1$/).map((call) => call.body)).toEqual([{ set: { group: { propertyId: "s", hidden: ["opt:done"] } } }])
  })

  it("offers to add a Status property, which adds it as one entry", async () => {
    harness.mount([{ id: "v1", name: "Board", layout: "board", order: "a" }], { rows: [rowDto(1)], props: [properties[0], properties[1]] })
    expect(harness.host.querySelector("[data-board-empty]")?.textContent).toContain("Boards require a Select, Status or Checkbox property for grouping.")
    expect(button("New")!.disabled).toBe(true)
    // A second press while the first is running adds nothing.
    act(() => {
      button("Add a Status property")!.click()
      button("Add a Status property")!.click()
    })
    await settle()
    const added = harness.writesTo(/\/properties$/)
    expect(added).toHaveLength(1)
    expect(added[0].body).toMatchObject({ name: "Status", type: "status" })
    expect(harness.writesTo(/\/views\/v1$/)).toEqual([])
    expect(harness.host.querySelector("[data-board-empty]")).toBeNull()
    expect(labels()).toEqual(["Property"])
  })

  it("starts a new board with only the title shown and its empty columns kept", async () => {
    harness.mount([{ id: "v1", name: "All", layout: "table", order: "a" }], { rows, props: properties })
    const plus = button("Add view")!
    pointer(plus, "pointerdown")
    pointer(plus, "pointerup")
    act(() => menuItem("Board")!.click())
    await settle()
    expect(harness.writesTo(/\/views$/)[0]?.body).toMatchObject({ name: "", layout: "board" })
    expect(harness.writesTo(/\/views\/vnew$/).map((call) => call.body)).toEqual([{ set: { visible: ["title"] } }])
    expect(labels()).toEqual(["View"])
  })

  it("lists only what a board can group by, with no way to ungroup", () => {
    harness.mount([boardView], { rows, props: [...properties, { id: "m", name: "Tags", type: "multi" }] })
    act(() => button("View settings")!.click())
    act(() => startsWith("button", "Group")!.click())
    expect([...document.querySelectorAll("button[aria-pressed]")].map((el) => el.textContent?.trim())).toEqual(["Status"])
    expect(startsWith("button", "Ungroup")).toBeUndefined()
  })
})

describe("hidden columns", () => {
  const hiddenView = { ...boardView, group: { propertyId: "s", hideEmpty: false, hidden: ["opt:todo"] } }

  it("hides a column from its menu as one view entry", async () => {
    harness.mount([boardView], { rows, props: properties })
    const trigger = harness.host.querySelector<HTMLElement>(`[data-column-key="opt:doing"] button[aria-label="Column options"]`)!
    pointer(trigger, "pointerdown")
    pointer(trigger, "pointerup")
    act(() => menuItem("Hide column")!.click())
    await settle()
    expect(harness.writesTo(/\/views\/v1$/).map((call) => call.body)).toEqual([{ set: { group: { propertyId: "s", hidden: ["opt:doing"] } } }])
    expect(columnKeys()).toEqual(["opt:todo", "opt:done"])
    expect(labels()).toEqual(["View"])
  })

  it("unticks the cards of a column it hides", async () => {
    harness.mount([boardView], { rows, props: properties })
    click(card("r1"), { ctrlKey: true })
    click(card("r3"), { ctrlKey: true })
    const trigger = harness.host.querySelector<HTMLElement>(`[data-column-key="opt:todo"] button[aria-label="Column options"]`)!
    pointer(trigger, "pointerdown")
    pointer(trigger, "pointerup")
    act(() => menuItem("Hide column")!.click())
    await settle()
    act(() => board().focus())
    key(board(), "Delete")
    await settle()
    expect(harness.writesTo(/\/rows\/trash$/).map((call) => call.body)).toEqual([expect.objectContaining({ noteIds: ["r3"] })])
  })

  const openColumnOptions = (columnKey: string) => {
    const trigger = harness.host.querySelector<HTMLElement>(`[data-column-key="${columnKey}"] button[aria-label="Column options"]`)!
    pointer(trigger, "pointerdown")
    pointer(trigger, "pointerup")
  }

  it("leaves hidden columns out of the board", () => {
    harness.mount([hiddenView], { rows, props: properties })
    expect(columnKeys()).toEqual(["opt:doing", "opt:done"])
    expect(board().textContent).not.toContain("Not started")
  })

  it("shows a hidden column again from another column's menu", async () => {
    harness.mount([hiddenView], { rows, props: properties })
    openColumnOptions("opt:doing")
    act(() => menuItem("Show column")!.click())
    await settle()
    act(() => menuItem("Not started")!.click())
    await settle()
    expect(harness.writesTo(/\/views\/v1$/).map((call) => call.body)).toEqual([{ set: { group: { propertyId: "s", hideEmpty: false } } }])
  })

  it("has no Show column while nothing is hidden", () => {
    harness.mount([boardView], { rows, props: properties })
    openColumnOptions("opt:doing")
    expect(menuItem("Hide column")).toBeDefined()
    expect(menuItem("Show column")).toBeUndefined()
  })

  it("turns columns on and off in the view settings", async () => {
    harness.mount([hiddenView], { rows, props: properties })
    act(() => button("View settings")!.click())
    act(() => startsWith("button", "Group")!.click())
    const list = [...document.querySelectorAll("[data-board-column]")]
    expect(list.map((el) => [el.getAttribute("data-board-column"), el.querySelector("[role='switch']")!.getAttribute("aria-checked")])).toEqual([
      ["opt:todo", "false"],
      ["opt:doing", "true"],
      ["opt:done", "true"],
    ])
    act(() => list[0].querySelector<HTMLElement>("[role='switch']")!.click())
    await settle()
    expect(harness.writesTo(/\/views\/v1$/).map((call) => call.body)).toEqual([{ set: { group: { propertyId: "s", hideEmpty: false } } }])
  })

  it("keeps hidden columns when empty groups are toggled", async () => {
    harness.mount([hiddenView], { rows, props: properties })
    act(() => button("View settings")!.click())
    act(() => startsWith("button", "Group")!.click())
    act(() => document.querySelector<HTMLElement>('[role="switch"][aria-label="Hide empty groups"], button[aria-label="Hide empty groups"]')!.click())
    await settle()
    expect(harness.writesTo(/\/views\/v1$/).map((call) => call.body)).toEqual([{ set: { group: { propertyId: "s", hideEmpty: true, hidden: ["opt:todo"] } } }])
  })

  it("keeps hidden columns when the same property is picked to group by", async () => {
    harness.mount([hiddenView], { rows, props: properties })
    act(() => button("View settings")!.click())
    act(() => startsWith("button", "Group")!.click())
    act(() => document.querySelector<HTMLElement>("button[aria-pressed='true']")!.click())
    await settle()
    for (const call of harness.writesTo(/\/views\/v1$/)) expect(call.body).toMatchObject({ set: { group: { hidden: ["opt:todo"] } } })
  })

  it("turns New off while no shown column takes a card", async () => {
    harness.mount([{ ...boardView, group: { propertyId: "s", hidden: ["opt:todo", "opt:doing", "opt:done"] } }], { rows, props: properties })
    expect(button("New")!.disabled).toBe(true)
    expect(harness.host.textContent).toContain("Every column is hidden.")
    pointer(button("Show column")!, "pointerdown")
    pointer(button("Show column")!, "pointerup")
    act(() => menuItem("Done")!.click())
    await settle()
    expect(button("New")!.disabled).toBe(false)
    expect(columnKeys()).toEqual(["opt:done"])
  })

  it("adds New to the first column that shows", async () => {
    harness.mount([hiddenView], { rows, props: properties })
    act(() => startsWith("button", "New")!.click())
    await settle()
    expect(harness.writesTo(/\/rows$/)[0]?.body).toMatchObject({ cells: { s: { t: "status", v: "doing" } } })
  })

  it("has no column menu in a read-only board", () => {
    harness.mount([hiddenView], { rows, props: properties, editable: false })
    expect(button("Column options")).toBeUndefined()
    expect(button("Show column")).toBeUndefined()
  })
})
