// @vitest-environment jsdom

/** Keyboard and focus in the table, under StrictMode: the ring, title editing, opening a row, read only. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"
import { NoteScrollerContext } from "@/lib/scroller-context"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"
import { ROW_HEIGHT } from "./use-window"

const opened = vi.hoisted(() => ({ peek: vi.fn(), page: vi.fn() }))
vi.mock("@/peek/store", async (original) => ({ ...(await original<typeof import("@/peek/store")>()), openRowInPeek: opened.peek }))
vi.mock("@/app/router", async (original) => ({ ...(await original<typeof import("@/app/router")>()), navigateTo: opened.page }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const EN = {
  DatabaseUntitled: "Untitled database",
  DatabaseRowUntitled: "Untitled",
  DatabaseRowTitle: "Row name",
  DatabaseRowOpen: "Open",
  DatabaseViews: "Views",
  DatabaseViewTable: "Table",
  DatabaseGroupCollapse: "Collapse group",
  DatabaseGroupExpand: "Expand group",
  DatabaseGroupNone: "No value",
}

const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const properties = [
  { id: "title", name: "Name", type: "title" },
  { id: "qty", name: "Pages", type: "number" },
  { id: "tags", name: "Tags", type: "multi", config: { options: [{ id: "a", name: "A" }, { id: "b", name: "B" }] } },
  { id: "st", name: "Status", type: "select", config: { options: [{ id: "o1", name: "Reading", color: "blue" }] } },
]

const databaseDto = (view: object): DatabaseDto => ({
  id: "db",
  title: "Reading list",
  placement: "inline",
  hostNoteId: "host",
  isLive: true,
  properties,
  views: [view],
  createdAt: STAMP,
  updatedAt: STAMP,
})

const rowDto = (index: number, values: Record<string, unknown> = {}): DatabaseRowDto => ({
  noteId: `r${String(index)}`,
  title: `Row ${String(index)}`,
  emoji: null,
  createdAt: STAMP,
  modifiedAt: null,
  updatedAt: STAMP,
  sortKey: String(index).padStart(6, "0"),
  values,
  held: false,
})

const tableView = { id: "v1", name: "All", layout: "table", order: "a" }

let root: Root | null = null
let client: QueryClient
let host: HTMLElement
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: EN } })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  document.body.appendChild(host)
  fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })))
  vi.stubGlobal("fetch", fetchMock)
  opened.peek.mockClear()
  opened.page.mockClear()
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  host.remove()
  client.clear()
  resetRowsCacheForTests()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  useI18nStore.setState({ bundle: {} })
})

function mount(
  options: {
    editable?: boolean
    view?: object
    rows?: number
    values?: Record<number, Record<string, unknown>>
    scroller?: React.RefObject<HTMLElement | null>
    onParentKey?: (event: React.KeyboardEvent) => void
  } = {},
) {
  client.setQueryData(databaseKey("db"), databaseDto(options.view ?? tableView))
  client.setQueryData(
    databaseRowsKey("db"),
    Array.from({ length: options.rows ?? 3 }, (_, i) => rowDto(i + 1, options.values?.[i + 1])).map(rowFromDto),
  )
  root = createRoot(host)
  const body = (
    <div onKeyDown={options.onParentKey}>
      <DatabaseView databaseId="db" editable={options.editable ?? true} />
    </div>
  )
  act(() =>
    root!.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          {options.scroller ? <NoteScrollerContext value={options.scroller}>{body}</NoteScrollerContext> : body}
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
}

const grid = () => host.querySelector<HTMLElement>('[role="grid"]')!
const cell = (rowId: string, columnId: string) =>
  host.querySelector<HTMLElement>(`[data-row-id="${rowId}"] [data-column-id="${columnId}"]`)!
const activeCells = () => [...host.querySelectorAll<HTMLElement>("[data-active]")]
const activeAt = () => activeCells().map((el) => `${el.closest<HTMLElement>("[data-row-id]")?.dataset.rowId}/${el.dataset.columnId}`)

function press(key: string, init: KeyboardEventInit = {}, target: Element = document.activeElement ?? grid()) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

function clickCell(rowId: string, columnId: string) {
  act(() => {
    cell(rowId, columnId).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }))
    grid().focus()
  })
}

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

/** A mutation calls fetch, and the query cache tells the screen, a timer tick after it is started. */
const settle = async () => {
  for (let round = 0; round < 3; round++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

const titleRequests = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/notes/r1/title"))

describe("the grid", () => {
  it("is a focusable grid whose cells are gridcells", () => {
    mount()
    expect(grid().getAttribute("tabindex")).toBe("0")
    expect(host.querySelectorAll('[role="gridcell"]').length).toBeGreaterThan(0)
  })

  it("makes a clicked cell active, draws the ring on it and names it as the active descendant", () => {
    mount()
    clickCell("r2", "qty")
    expect(activeAt()).toEqual(["r2/qty"])
    expect(document.activeElement).toBe(grid())
    expect(grid().getAttribute("aria-activedescendant")).toBe(cell("r2", "qty").id)
    expect(cell("r2", "qty").className).toContain("outline-accent")
  })

  it("moves the ring with the arrows and Home and End", () => {
    mount()
    clickCell("r1", "title")
    press("ArrowDown")
    press("ArrowRight")
    expect(activeAt()).toEqual(["r2/qty"])
    press("End")
    expect(activeAt()).toEqual(["r2/st"])
    press("Home")
    press("ArrowUp")
    press("ArrowUp")
    expect(activeAt()).toEqual(["r1/title"])
  })

  it("moves on Tab and Shift+Tab, wrapping to the next row", () => {
    mount()
    clickCell("r1", "st")
    press("Tab")
    expect(activeAt()).toEqual(["r2/title"])
    press("Tab", { shiftKey: true })
    expect(activeAt()).toEqual(["r1/st"])
  })

  it("takes the first cell when the grid gets focus from the keyboard", () => {
    mount()
    vi.spyOn(grid(), "matches").mockImplementation((selector) => selector === ":focus-visible")
    act(() => grid().focus())
    expect(activeAt()).toEqual(["r1/title"])
  })

  it("leaves the grid with no active cell when focus did not come from the keyboard", () => {
    mount()
    vi.spyOn(grid(), "matches").mockReturnValue(false)
    act(() => grid().focus())
    expect(activeAt()).toEqual([])
  })

  it("ticks the row on Shift+Space, and Escape clears the tick, then the ring, then lets go", () => {
    mount()
    clickCell("r1", "qty")
    expect(press(" ", { shiftKey: true }).defaultPrevented).toBe(true)
    expect(host.querySelector('[data-row-id="r1"]')?.getAttribute("aria-selected")).toBe("true")
    expect(press("Escape").defaultPrevented).toBe(true)
    expect(host.querySelector('[data-row-id="r1"]')?.getAttribute("aria-selected")).toBeNull()
    expect(activeAt()).not.toEqual([])
    expect(press("Escape").defaultPrevented).toBe(true)
    expect(activeAt()).toEqual([])
    expect(host.querySelector('[data-row-id="r1"]')?.getAttribute("aria-selected")).toBeNull()
    expect(document.activeElement).toBe(grid())
    const third = press("Escape")
    expect(third.defaultPrevented).toBe(false)
    expect(document.activeElement).not.toBe(grid())
  })

  it("does not tick a row on Shift+Space in a read only table", () => {
    mount({ editable: false })
    clickCell("r1", "qty")
    press(" ", { shiftKey: true })
    expect(host.querySelector('[aria-selected="true"][data-row-id]')).toBeNull()
  })

  it("makes the cell the row was opened from active again when focus comes back", () => {
    mount()
    const panel = document.createElement("div")
    panel.tabIndex = -1
    document.body.appendChild(panel)
    clickCell("r2", "qty")
    press("Enter", { ctrlKey: true })
    expect(opened.peek).toHaveBeenCalledWith("r2", "db", expect.any(String))
    act(() => panel.focus())
    expect(activeAt()).toEqual([])
    vi.spyOn(grid(), "matches").mockImplementation((selector) => selector === ":focus-visible")
    act(() => grid().focus())
    expect(activeAt()).toEqual(["r2/qty"])
    panel.remove()
  })

  it("returns to the row opened with its Open button when focus comes back", () => {
    mount()
    const panel = document.createElement("div")
    panel.tabIndex = -1
    document.body.appendChild(panel)
    const open = cell("r2", "title").querySelector<HTMLButtonElement>('button[aria-label="Open"]')!
    act(() => open.focus())
    act(() => open.click())
    expect(opened.peek).toHaveBeenCalledWith("r2", "db", expect.any(String))
    act(() => panel.focus())
    vi.spyOn(grid(), "matches").mockImplementation((selector) => selector === ":focus-visible")
    act(() => grid().focus())
    expect(activeAt()).toEqual(["r2/title"])
    panel.remove()
  })

  it("clears the ring when focus leaves the grid", () => {
    mount()
    const outside = document.createElement("button")
    document.body.appendChild(outside)
    clickCell("r1", "qty")
    act(() => outside.focus())
    expect(activeAt()).toEqual([])
    outside.remove()
  })

  it("keeps the keys it handles from reaching a parent or the document", () => {
    const parent = vi.fn()
    const doc = vi.fn()
    document.addEventListener("keydown", doc)
    mount({ onParentKey: parent })
    clickCell("r1", "title")
    for (const key of ["ArrowDown", "Enter", "Escape", "Escape"]) press(key)
    // The two Escapes end the edit and then clear the cell; every handled key is stopped.
    expect(parent).not.toHaveBeenCalled()
    expect(doc).not.toHaveBeenCalled()
    document.removeEventListener("keydown", doc)
  })

  it("leaves keys it does not handle for the parent", () => {
    const parent = vi.fn()
    mount({ onParentKey: parent })
    clickCell("r1", "qty")
    press("F7")
    expect(parent).toHaveBeenCalledTimes(1)
  })
})

describe("editing a title", () => {
  const input = () => host.querySelector<HTMLInputElement>('[data-row-id="r1"] input')

  /** Text with no key press, as a dictation or an emoji panel sends it, aimed at the note's selection. */
  function insertText(data: string, target: Element) {
    const event = new InputEvent("beforeinput", { inputType: "insertText", data, bubbles: true, cancelable: true })
    act(() => {
      target.dispatchEvent(event)
    })
    return event
  }

  it("takes text that arrives without a key press on an active title cell", () => {
    const editor = document.createElement("div")
    document.body.appendChild(editor)
    mount()
    clickCell("r1", "title")
    const event = insertText("Dune", editor)
    expect(event.defaultPrevented).toBe(true)
    expect(input()?.value).toBe("Dune")
    editor.remove()
  })

  it("drops text that arrives without a key press on another cell, and when the grid has no focus", () => {
    const editor = document.createElement("div")
    document.body.appendChild(editor)
    mount()
    clickCell("r1", "qty")
    expect(insertText("x", editor).defaultPrevented).toBe(true)
    expect(input()).toBeNull()
    act(() => (document.activeElement as HTMLElement).blur())
    expect(insertText("x", editor).defaultPrevented).toBe(false)
    editor.remove()
  })

  it("opens on Return with the title selected and commits on Return", async () => {
    mount()
    clickCell("r1", "title")
    press("Enter")
    expect(input()?.value).toBe("Row 1")
    expect(document.activeElement).toBe(input())
    type(input()!, "Renamed")
    press("Enter", {}, input()!)
    await settle()
    expect(input()).toBeNull()
    expect(document.activeElement).toBe(grid())
    expect(titleRequests()).toHaveLength(1)
    expect(JSON.parse(String((titleRequests()[0][1] as RequestInit).body))).toEqual({ title: "Renamed" })
    expect(cell("r1", "title").textContent).toContain("Renamed")
    expect(activeAt()).toEqual(["r2/title"])
  })

  it("keeps the text on Escape, and the next Escape clears the cell", async () => {
    mount()
    clickCell("r1", "title")
    press("Enter")
    type(input()!, "Kept")
    const escape = press("Escape", {}, input()!)
    expect(escape.defaultPrevented).toBe(true)
    expect(input()).toBeNull()
    await settle()
    expect(titleRequests()).toHaveLength(1)
    expect(cell("r1", "title").textContent).toContain("Kept")
    expect(activeAt()).toEqual(["r1/title"])
  })

  it("commits when the field loses focus", async () => {
    mount()
    clickCell("r1", "title")
    press("Enter")
    type(input()!, "Blurred")
    act(() => input()!.blur())
    await settle()
    expect(titleRequests()).toHaveLength(1)
    expect(cell("r1", "title").textContent).toContain("Blurred")
  })

  it("selects the whole title on Return after a click put the caret in another one", () => {
    document.caretRangeFromPoint = () => {
      const range = document.createRange()
      range.setStart(cell("r1", "title").querySelector("[data-title-text]")!.firstChild!, 2)
      return range
    }
    mount()
    clickCell("r1", "title")
    act(() => {
      cell("r1", "title").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }))
    })
    Reflect.deleteProperty(document, "caretRangeFromPoint")
    expect(input()?.selectionStart).toBe(2)
    press("Enter")
    press("Enter")
    const next = document.activeElement as HTMLInputElement
    expect([next.value, next.selectionStart, next.selectionEnd]).toEqual(["Row 2", 0, 5])
  })

  it("starts with the typed character in place of the title", async () => {
    mount()
    clickCell("r1", "title")
    press("z")
    expect(input()?.value).toBe("z")
    press("Enter", {}, input()!)
    await settle()
    expect(JSON.parse(String((titleRequests()[0][1] as RequestInit).body))).toEqual({ title: "z" })
  })

  it("opens on a double click", () => {
    mount()
    act(() => {
      cell("r1", "title").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
    })
    expect(input()?.value).toBe("Row 1")
  })

  it("writes nothing when the title did not change", () => {
    mount()
    clickCell("r1", "title")
    press("Enter")
    press("Enter", {}, input()!)
    expect(titleRequests()).toHaveLength(0)
  })

  it("lets a keystroke in the field stay in the field", () => {
    const parent = vi.fn()
    mount({ onParentKey: parent })
    clickCell("r1", "title")
    press("Enter")
    parent.mockClear()
    const arrow = press("ArrowLeft", {}, input()!)
    expect(arrow.defaultPrevented).toBe(false)
    expect(activeAt()).toEqual(["r1/title"])
  })
})

describe("a row that shows in two groups", () => {
  const tags = (...ids: string[]) => ({ tags: { t: "multi", v: ids } })
  const copies = () => [...host.querySelectorAll<HTMLElement>('[data-row-id="r1"] [data-column-id="title"]')]
  const click = (target: HTMLElement) =>
    act(() => {
      target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }))
      grid().focus()
      window.dispatchEvent(new Event("pointerup"))
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }))
    })
  // Shown as r1, r2 under A and r1, r3 under B.
  const mountGrouped = () =>
    mount({ view: { ...tableView, group: { propertyId: "tags" } }, values: { 1: tags("a", "b"), 2: tags("a"), 3: tags("b") } })

  it("is one active cell at a time, and the arrows go past it", () => {
    mountGrouped()
    clickCell("r2", "title")
    press("ArrowDown")
    expect(activeCells()).toEqual([copies()[1]])
    expect(grid().getAttribute("aria-activedescendant")).toBe(copies()[1].id)
    expect(copies()[0].id).not.toBe(copies()[1].id)
    press("ArrowDown")
    expect(activeAt()).toEqual(["r3/title"])
  })

  it("edits the title in the copy that was clicked", async () => {
    mountGrouped()
    for (const at of [0, 1]) {
      click(copies()[at])
      const field = copies()[at].querySelector("input")!
      expect(host.querySelectorAll('input[aria-label="Row name"]')).toHaveLength(1)
      expect(document.activeElement).toBe(field)
      press("Escape")
    }
    press("F2")
    type(copies()[1].querySelector("input")!, "Renamed")
    press("Enter")
    await settle()
    expect(titleRequests()).toHaveLength(1)
  })

  it("opens one menu", () => {
    mountGrouped()
    clickCell("r2", "title")
    press("ArrowDown")
    press("F10", { shiftKey: true })
    expect(document.querySelectorAll('[role="menu"]')).toHaveLength(1)
  })
})

describe("opening a row", () => {
  it("activates the opened row and leaves the scroll where it was", () => {
    const scroller = document.createElement("div")
    document.body.appendChild(scroller)
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 340 })
    const ref = { current: scroller as HTMLElement | null }
    mount({ scroller: ref })
    const button = cell("r3", "title").querySelector<HTMLButtonElement>("button")!
    act(() => button.click())
    expect(activeAt()).toEqual(["r3/title"])
    expect(scroller.scrollTop).toBe(0)
    scroller.remove()
  }, 20_000)

  it("opens in the peek on Ctrl+Enter by default", () => {
    mount()
    clickCell("r2", "qty")
    press("Enter", { ctrlKey: true })
    expect(opened.peek).toHaveBeenCalledWith("r2", "db", expect.any(String))
    expect(opened.page).not.toHaveBeenCalled()
  })

  it("opens as a page when the view says so", () => {
    mount({ view: { ...tableView, openIn: "page" } })
    clickCell("r2", "qty")
    press("Enter", { ctrlKey: true })
    expect(opened.page).toHaveBeenCalledWith("#/notes/r2")
    expect(opened.peek).not.toHaveBeenCalled()
  })

  it("opens from the control on the title cell", () => {
    mount()
    const button = cell("r3", "title").querySelector<HTMLButtonElement>("button")!
    expect(button.getAttribute("aria-label")).toBe("Open")
    act(() => button.click())
    expect(opened.peek).toHaveBeenCalledWith("r3", "db", expect.any(String))
  })
})

describe("read only", () => {
  it("moves and opens but does not edit", () => {
    mount({ editable: false })
    clickCell("r1", "title")
    press("Enter")
    press("x")
    act(() => {
      cell("r1", "title").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
    })
    expect(host.querySelector("input")).toBeNull()
    press("ArrowDown")
    expect(activeAt()).toEqual(["r2/title"])
    press("Enter", { ctrlKey: true })
    expect(opened.peek).toHaveBeenCalledWith("r2", "db", expect.any(String))
    expect(titleRequests()).toHaveLength(0)
  })
})

describe("a long list", () => {
  it("keeps the row being edited mounted and writes it when the window has moved past", async () => {
    const scroller = document.createElement("div")
    document.body.appendChild(scroller)
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 340 })
    const ref = { current: scroller as HTMLElement | null }
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const top = this === scroller ? 0 : "databaseBody" in this.dataset ? 100 - scroller.scrollTop : 0
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) }
    })
    mount({ rows: 400, scroller: ref })
    clickCell("r1", "title")
    press("Enter")
    const field = host.querySelector<HTMLInputElement>('[data-row-id="r1"] input')!
    type(field, "Kept")

    act(() => {
      scroller.scrollTop = ROW_HEIGHT * 200
      scroller.dispatchEvent(new Event("scroll"))
    })
    expect(host.querySelector('[data-row-id="r200"]')).not.toBeNull()
    expect(host.querySelector('[data-row-id="r1"] input')).toBe(field)

    act(() => field.blur())
    await settle()
    expect(titleRequests()).toHaveLength(1)
    expect(JSON.parse(String((titleRequests()[0][1] as RequestInit).body))).toEqual({ title: "Kept" })
    scroller.remove()
  })

  it("keeps the title being typed when the rows cannot be read again", async () => {
    mount()
    clickCell("r1", "title")
    press("Enter")
    const field = document.activeElement as HTMLInputElement
    type(field, "Typed")
    fetchMock.mockImplementation(() => Promise.resolve(new Response("{}", { status: 404 })))
    await act(() => client.invalidateQueries({ queryKey: databaseRowsKey("db"), exact: true }))
    await settle()
    expect(client.getQueryState(databaseRowsKey("db"))?.status).toBe("error")
    expect(host.contains(field)).toBe(true)
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))
    press("Enter", {}, field)
    await settle()
    expect(titleRequests()).toHaveLength(1)
  })

  it("trims the title before writing it", async () => {
    mount()
    clickCell("r1", "title")
    press("Enter")
    type(host.querySelector<HTMLInputElement>('[data-row-id="r1"] input')!, "  Spaced  ")
    press("Enter", {}, host.querySelector<HTMLInputElement>('[data-row-id="r1"] input')!)
    await settle()
    expect(JSON.parse(String((titleRequests()[0][1] as RequestInit).body))).toEqual({ title: "Spaced" })
  })
})
