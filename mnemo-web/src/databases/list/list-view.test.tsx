// @vitest-environment jsdom

/** The list layout under StrictMode with the real English strings: rows, keys, rename, trash and view settings. */

import { act } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { NoteScrollerContext } from "@/lib/scroller-context"

import { entriesForTests, redo, undo } from "../history"
import { databaseRowsKey, rowFromDto } from "../api"
import { DatabaseView } from "../table/DatabaseView"
import { button, click, found, key, menuItem, pointer, rowDto, settle, ViewHarness } from "../layout/view-test-support"

const hoisted = vi.hoisted(() => ({ undo: vi.fn(), peek: vi.fn(), page: vi.fn(), external: vi.fn() }))
vi.mock("@/lib/external", () => ({ openExternally: hoisted.external }))
vi.mock("@/trash/undo", () => ({ useUndoDelete: () => hoisted.undo }))
vi.mock("@/peek/store", async (original) => ({ ...(await original<typeof import("@/peek/store")>()), openRowInPeek: hoisted.peek }))
vi.mock("@/app/router", async (original) => ({ ...(await original<typeof import("@/app/router")>()), navigateTo: hoisted.page }))
vi.mock("@/keybinds/chord", async (original) => ({ ...(await original<typeof import("@/keybinds/chord")>()), isMac: false }))

const properties = [
  { id: "title", name: "Name", type: "title" },
  { id: "qty", name: "Pages", type: "number" },
  {
    id: "st",
    name: "Status",
    type: "select",
    config: {
      options: [
        { id: "o1", name: "Reading" },
        { id: "o2", name: "Done" },
      ],
    },
  },
]
const listView = { id: "v1", name: "All", layout: "list", order: "a", visible: ["title", "qty", "st"] }
const rows = [rowDto(1, { qty: { t: "number", v: 4 }, st: { t: "select", v: "o1" } }), rowDto(2, { qty: { t: "number", v: 9 } }), rowDto(3)]

let harness: ViewHarness

beforeEach(() => {
  harness = new ViewHarness()
  hoisted.undo.mockClear()
  hoisted.peek.mockClear()
  hoisted.page.mockClear()
})

afterEach(() => harness.dispose())

const grid = () => harness.host.querySelector<HTMLElement>("[data-database-list]")!
const line = (rowId: string) => harness.host.querySelector<HTMLElement>(`[data-row-id="${rowId}"]`)!
const active = () => harness.host.querySelector<HTMLElement>("[data-active]")?.dataset.rowId
const ticked = () => [...harness.host.querySelectorAll<HTMLElement>("[data-row-id][aria-selected='true']")].map((el) => el.dataset.rowId)
const startsWith = (selector: string, prefix: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.trim().startsWith(prefix))
const focusGrid = () => act(() => grid().focus())

function mountList(view: object = listView) {
  harness.mount([view], { rows, props: properties })
}

describe("list", () => {
  it("draws each row with its title and the values it has", () => {
    mountList()
    expect([...harness.host.querySelectorAll<HTMLElement>("[data-row-id]")].map((el) => el.dataset.rowId)).toEqual(["r1", "r2", "r3"])
    expect(line("r1").textContent).toContain("Row 1")
    expect(line("r1").querySelector("[data-property-id='qty']")?.textContent).toBe("4")
    expect(line("r1").querySelector("[data-property-id='st']")?.textContent).toBe("Reading")
  })

  it("opens a pressed link and leaves the page closed", () => {
    const site = { id: "site", name: "Link", type: "url" }
    harness.mount([{ ...listView, visible: ["title", "site"] }], { rows: [rowDto(1, { site: { t: "url", v: "https://example.com/a" } })], props: [...properties, site] })
    const link = line("r1").querySelector<HTMLElement>("[data-cell-link]")!
    expect(link.textContent).toBe("example.com/a")
    act(() => link.click())
    expect(hoisted.external).toHaveBeenCalledExactlyOnceWith("https://example.com/a")
    expect(hoisted.peek).not.toHaveBeenCalled()
  })

  it("names the property of a value on hover, and nothing over an empty place", () => {
    mountList()
    const hint = (rowId: string) => line(rowId).querySelector<HTMLElement>("[data-property-id='qty']")!.dataset.tooltip
    expect(hint("r1")).toBe(properties.find((property) => property.id === "qty")!.name)
    expect(hint("r3")).toBeUndefined()
  })

  it("keeps the place of an empty value, so each property lines up", () => {
    mountList()
    const places = (rowId: string) => [...line(rowId).querySelectorAll<HTMLElement>("[data-property-id]")].map((el) => [el.dataset.propertyId, el.style.width, el.textContent !== ""])
    const [qty, st] = places("r1")
    expect([qty[0], st[0]]).toEqual(["qty", "st"])
    expect(places("r2")).toEqual([[qty[0], qty[1], true], [st[0], st[1], false]])
    expect(places("r3")).toEqual([[qty[0], qty[1], false], [st[0], st[1], false]])
  })

  it("draws numbers in the secondary ink and options in their own", () => {
    mountList()
    const value = (id: string) => line("r1").querySelector(`[data-property-id='${id}'] > span`)!
    expect(value("qty").classList.contains("text-ink-2")).toBe(true)
    expect(value("st").classList.contains("text-ink-2")).toBe(false)
  })

  it("draws a ticked box and leaves an unticked one empty", () => {
    const props = [{ id: "title", name: "Name", type: "title" }, { id: "ok", name: "Owned", type: "check" }]
    const boxed = [rowDto(1, { ok: { t: "check", v: true } }), rowDto(2, { ok: { t: "check", v: false } }), rowDto(3)]
    harness.mount([{ id: "v1", name: "List", layout: "list", order: "a" }], { rows: boxed, props })
    const drawn = (rowId: string) => line(rowId).querySelector("[data-property-id='ok'] svg") !== null
    expect(["r1", "r2", "r3"].map(drawn)).toEqual([true, false, false])
  })

  it("opens a row on a plain click and ticks it on Ctrl+click", () => {
    mountList()
    click(line("r2"))
    expect(hoisted.peek).toHaveBeenCalledTimes(1)
    click(line("r1"), { ctrlKey: true })
    click(line("r3"), { ctrlKey: true })
    expect(ticked()).toEqual(["r1", "r3"])
    expect(hoisted.peek).toHaveBeenCalledTimes(1)
  })

  it("moves the active row with the arrow keys and ticks with Space", () => {
    mountList()
    focusGrid()
    key(grid(), "ArrowDown")
    expect(active()).toBe("r1")
    key(grid(), "ArrowDown")
    key(grid(), "ArrowDown")
    key(grid(), "ArrowDown")
    expect(active()).toBe("r3")
    key(grid(), " ")
    expect(ticked()).toEqual(["r3"])
    key(grid(), "Escape")
    expect(ticked()).toEqual([])
    expect(active()).toBe("r3")
  })

  it("renames the active row with F2 and writes the title on Enter", async () => {
    mountList()
    focusGrid()
    key(grid(), "ArrowDown")
    key(grid(), "F2")
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Row name"]')
    expect(input).not.toBeNull()
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
      setter.call(input, "First book")
      input!.dispatchEvent(new Event("input", { bubbles: true }))
    })
    key(input!, "Enter")
    await settle()
    const titles = harness.writes().filter((call) => /\/notes\/r1/.test(call.url))
    expect(titles).toHaveLength(1)
    expect(JSON.stringify(titles[0].body)).toContain("First book")
  })

  it("leaves a rename from elsewhere alone when F2 is let go of untouched", async () => {
    mountList()
    focusGrid()
    key(grid(), "ArrowDown")
    key(grid(), "F2")
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Row name"]')!
    act(() => {
      harness.client.setQueryData(databaseRowsKey("db"), harness.rows.map((row) => rowFromDto(row.noteId === "r1" ? { ...row, title: "Renamed elsewhere" } : row)))
    })
    await settle()
    key(input, "Enter")
    await settle()
    expect(harness.writes()).toEqual([])
    expect(line("r1").textContent).toContain("Renamed elsewhere")
  })

  it("opens the active row's menu from the keyboard and takes the keys back when it closes", async () => {
    mountList()
    focusGrid()
    key(grid(), "F10", { shiftKey: true })
    expect(menuItem("Duplicate")).toBeUndefined()
    key(grid(), "ArrowDown")
    for (const [name, init] of [["F10", { shiftKey: true }], ["ContextMenu", {}]] as const) {
      expect(key(grid(), name, init).defaultPrevented).toBe(true)
      const item = await found("the menu", () => menuItem("Duplicate"))
      expect(document.activeElement).not.toBe(grid())
      key(item, "Escape")
      await settle()
      expect(menuItem("Duplicate")).toBeUndefined()
      expect(document.activeElement).toBe(grid())
      expect(active()).toBe("r1")
    }
    expect(ticked()).toEqual([])
  })

  it("brings an active row that was scrolled away back before its menu opens", async () => {
    const scroller = document.createElement("div")
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 340 })
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const top = this === scroller ? 0 : 100 - scroller.scrollTop
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) }
    })
    harness.mount([listView], {
      rows: Array.from({ length: 100 }, (_, index) => rowDto(index + 1)),
      props: properties,
      ui: (
        <NoteScrollerContext value={{ current: scroller }}>
          <DatabaseView databaseId="db" editable />
        </NoteScrollerContext>
      ),
    })
    focusGrid()
    key(grid(), "ArrowDown")
    const scrolled = () => act(() => void scroller.dispatchEvent(new Event("scroll")))
    scroller.scrollTop = 2400
    scrolled()
    expect(line("r1")).toBeNull()
    key(grid(), "F10", { shiftKey: true })
    scrolled()
    expect(line("r1")).not.toBeNull()
    await found("the menu", () => menuItem("Duplicate"))
  })

  it("leaves the focus in the title field when Rename is chosen from that menu", async () => {
    mountList()
    focusGrid()
    key(grid(), "ArrowDown")
    key(grid(), "F10", { shiftKey: true })
    const item = await found("the menu", () => menuItem("Rename"))
    click(item)
    await settle()
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Row name")
  })

  it("moves the active row to the Trash with Delete and keeps a row active", async () => {
    mountList()
    focusGrid()
    key(grid(), "ArrowDown")
    key(grid(), "ArrowDown")
    key(grid(), "Delete")
    await settle()
    const trashed = harness.writesTo(/\/rows\/trash$/)
    expect(trashed).toHaveLength(1)
    expect(trashed[0].body).toMatchObject({ noteIds: ["r2"] })
    expect(active()).toBe("r3")
  })

  it("writes a value picked from Edit property in a row's menu", async () => {
    harness.mount([listView], { rows, props: properties })
    act(() => line("r2").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 10, clientY: 10 })))
    await settle()
    pointer(menuItem("Edit property")!, "pointerdown")
    click(menuItem("Edit property")!)
    await settle()
    act(() => menuItem("Status")!.click())
    await settle()
    const done = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent?.startsWith("Done"))!
    pointer(done, "pointerdown")
    click(done)
    await settle()
    expect(harness.writesTo(/\/cells/)[0]?.body).toMatchObject({ set: { st: { t: "select", v: "o2" } } })
  })

  it("does not write from the keys in a read-only view", async () => {
    harness.mount([listView], { rows, props: properties, editable: false })
    focusGrid()
    key(grid(), "ArrowDown")
    key(grid(), "Delete")
    key(grid(), "F2")
    await settle()
    expect(harness.writes()).toEqual([])
    expect(document.querySelector('input[aria-label="Row name"]')).toBeNull()
  })
})

describe("a list grouped by a multi-select", () => {
  const tags = { id: "tags", name: "Tags", type: "multi", config: { options: [{ id: "a", name: "Red" }, { id: "b", name: "Blue" }] } }
  const grouped = { ...listView, visible: ["title", "tags"], group: { propertyId: "tags" } }
  const both = rowDto(2, { tags: { t: "multi", v: ["a", "b"] } })
  const tagged = [rowDto(1, { tags: { t: "multi", v: ["a"] } }), both, rowDto(3, { tags: { t: "multi", v: ["b"] } })]
  const copies = () => [...harness.host.querySelectorAll<HTMLElement>("[data-row-id='r2']")]
  const actives = () => [...harness.host.querySelectorAll<HTMLElement>("[data-row-id]")].flatMap((el, at) => (el.dataset.active === undefined ? [] : [at]))

  beforeEach(() => harness.mount([grouped], { rows: tagged, props: [...properties, tags] }))

  it("goes through both copies of a row with the arrow keys", () => {
    focusGrid()
    const seen = Array.from({ length: 5 }, () => {
      key(grid(), "ArrowDown")
      return actives()
    })
    expect(seen).toEqual([[0], [1], [2], [3], [3]])
  })

  it("renames the copy the keys are on", async () => {
    focusGrid()
    for (let press = 0; press < 3; press++) key(grid(), "ArrowDown")
    key(grid(), "F2")
    await settle()
    const fields = document.querySelectorAll('input[aria-label="Row name"]')
    expect(fields).toHaveLength(1)
    expect(copies()[1].contains(fields[0])).toBe(true)
    expect(document.activeElement).toBe(fields[0])
  })

  it("opens one menu, and the value editor under the copy it was opened from", async () => {
    const ids = copies().map((el) => el.id)
    expect(new Set(ids).size).toBe(2)
    const grip = document.querySelectorAll<HTMLElement>("[data-row-gutter='r2'] [aria-haspopup='menu']")[1]
    act(() => grip.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })))
    await settle()
    expect(document.querySelectorAll("[role='menu']")).toHaveLength(1)
    pointer(menuItem("Edit property")!, "pointerdown")
    click(menuItem("Edit property")!)
    await settle()
    act(() => menuItem("Tags")!.click())
    await settle()
    expect(actives()).toEqual([2])
    expect(grid().getAttribute("aria-activedescendant")).toBe(ids[1])
  })

  it("keeps the row active when it leaves the group it was active in", async () => {
    focusGrid()
    for (let press = 0; press < 3; press++) key(grid(), "ArrowDown")
    act(() => {
      harness.client.setQueryData(databaseRowsKey("db"), tagged.map((row) => rowFromDto(row === both ? { ...row, values: { tags: { t: "multi", v: ["a"] } } } : row)))
    })
    await settle()
    expect(active()).toBe("r2")
    key(grid(), "ArrowDown")
    expect(active()).toBe("r3")
  })
})

describe("views", () => {
  it("switches the layout to Table as one entry that undo reverts", async () => {
    mountList()
    act(() => button("View settings")!.click())
    act(() => startsWith("button", "Layout")!.click())
    const table = startsWith("button[aria-pressed]", "Table")
    expect(table).toBeDefined()
    act(() => table!.click())
    await settle()
    const edits = harness.writesTo(/\/views\/v1$/)
    expect(edits).toHaveLength(1)
    expect(edits[0].body).toMatchObject({ set: { layout: "table" } })
    expect(entriesForTests("db").undo.map((entry) => entry.label)).toEqual(["View"])
    await act(() => undo("db"))
    await settle()
    // Undo puts the view back through the schema restore route.
    expect(JSON.stringify(harness.writes().at(-1))).toContain('"layout":"list"')
    await act(() => redo("db"))
    await settle()
    expect(JSON.stringify(harness.writes().at(-1))).toContain('"layout":"table"')
  })

  it("adds a list view from the plus button", async () => {
    mountList()
    const plus = button("Add view")!
    pointer(plus, "pointerdown")
    pointer(plus, "pointerup")
    const list = menuItem("List")
    expect(list).toBeDefined()
    act(() => list!.click())
    await settle()
    const added = harness.writesTo(/\/views$/)
    expect(added).toHaveLength(1)
    expect(added[0].body).toMatchObject({ name: "", layout: "list" })
  })

  it.each([
    ["List", { layout: "table", name: "" }],
    ["Reading", { layout: "table" }],
  ])("switches a view named %s to Table and clears only a layout's name", async (name, set) => {
    harness.mount([{ id: "v1", name, layout: "list", order: "a" }], { rows: [rowDto(1)], props: properties })
    act(() => button("View settings")!.click())
    act(() => startsWith("button", "Layout")!.click())
    act(() => startsWith("button[aria-pressed]", "Table")!.click())
    await settle()
    expect(harness.writesTo(/\/views\/v1$/)[0].body).toEqual({ set })
    expect(document.querySelector("[role=tab]")?.textContent).toBe(name === "List" ? "Table" : name)
  })

  it("starts a new list with the title, a status and a date, as one entry", async () => {
    const wide = [
      ...properties,
      { id: "when", name: "When", type: "date" },
      { id: "state", name: "State", type: "status", config: { options: [] } },
      { id: "end", name: "End", type: "date" },
    ]
    harness.mount([listView], { rows, props: wide })
    const plus = button("Add view")!
    pointer(plus, "pointerdown")
    pointer(plus, "pointerup")
    act(() => menuItem("List")!.click())
    await settle()
    expect(harness.writes().at(-1)?.body).toMatchObject({ set: { visible: ["title", "state", "when"] } })
    expect(entriesForTests("db").undo).toHaveLength(1)
  })

  it("renames the view from the name field in its settings", async () => {
    mountList()
    act(() => button("View settings")!.click())
    const field = document.querySelector<HTMLInputElement>('input[aria-label="View name"]')!
    expect(field.value).toBe("All")
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
      setter.call(field, "Shelf")
      field.dispatchEvent(new Event("input", { bubbles: true }))
    })
    key(field, "Enter")
    await settle()
    const edits = harness.writesTo(/\/views\/v1$/)
    expect(edits).toHaveLength(1)
    expect(edits[0].body).toMatchObject({ set: { name: "Shelf" } })
  })
})
