// @vitest-environment jsdom

/** Ranges of cells in the table: Shift+click, Shift+arrows, drag, and how they trade places with ticked rows. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"
import { useToastStore } from "@/stores/toast"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { resetHistoryForTests } from "../history"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"
import { ROW_HEIGHT } from "./use-window"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const database: DatabaseDto = {
  id: "db",
  title: "Reading list",
  placement: "inline",
  hostNoteId: "host",
  isLive: true,
  properties: [
    { id: "title", name: "Name", type: "title" },
    { id: "qty", name: "Pages", type: "number" },
    { id: "st", name: "Shelf", type: "select", config: { options: [{ id: "o1", name: "A" }, { id: "o2", name: "B" }] } },
    { id: "note", name: "Note", type: "text" },
    { id: "done", name: "Done", type: "check" },
  ],
  views: [{ id: "v1", name: "All", layout: "table", order: "a" }],
  createdAt: STAMP,
  updatedAt: STAMP,
} as DatabaseDto

const rows = (): DatabaseRowDto[] =>
  [1, 2, 3, 4].map((n) => ({ noteId: `r${String(n)}`, title: `Row ${String(n)}`, emoji: null, createdAt: STAMP, modifiedAt: null, updatedAt: STAMP, sortKey: `00000${String(n)}`, values: {}, held: false }))

let root: Root | null = null
let client: QueryClient
let host: HTMLElement
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: { DatabaseBulkEdit: "Edit property", DatabaseViews: "Views", DatabaseViewTable: "Table", DatabaseRowsSelectAll: "Select all rows" }, Common: { Undo: "Undo" } } })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  document.body.appendChild(host)
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (String(url).endsWith("/cells/batch") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { writes: { noteId: string; set?: Record<string, unknown>; clear?: string[]; title?: string }[] }
      const answered = body.writes.map((write) => {
        const dto = rows().find((row) => row.noteId === write.noteId)!
        return { ...dto, title: write.title ?? dto.title, values: { ...dto.values, ...write.set } }
      })
      return Promise.resolve(new Response(JSON.stringify({ rows: answered, created: [], previous: [], skipped: [] }), { status: 200, headers: { "Content-Type": "application/json" } }))
    }
    return Promise.resolve(new Response(null, { status: 204 }))
  })
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  host.remove()
  client.clear()
  resetRowsCacheForTests()
  resetHistoryForTests()
  vi.unstubAllGlobals()
  useI18nStore.setState({ bundle: {} })
  useToastStore.setState({ toasts: [] })
  for (const child of [...document.body.children]) child.remove()
})

function mount(editable = true) {
  client.setQueryData(databaseKey("db"), database)
  client.setQueryData(databaseRowsKey("db"), rows().map(rowFromDto))
  root = createRoot(host)
  act(() =>
    root!.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <DatabaseView databaseId="db" editable={editable} />
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
}

const grid = () => host.querySelector<HTMLElement>('[role="grid"]')!
const cell = (rowId: string, columnId: string) => host.querySelector<HTMLElement>(`[data-row-id="${rowId}"] [data-column-id="${columnId}"]`)!
const rects = () => host.querySelectorAll("[data-range-rect]")
const activeAt = () =>
  [...host.querySelectorAll<HTMLElement>("[data-active]")].map((el) => `${el.closest<HTMLElement>("[data-row-id]")?.dataset.rowId}/${el.dataset.columnId}`)

function down(rowId: string, columnId: string, init: MouseEventInit = {}) {
  act(() => {
    cell(rowId, columnId).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ...init }))
    grid().focus()
  })
}

function key(name: string, init: KeyboardEventInit = {}) {
  act(() => {
    grid().dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }))
  })
}

const pointer = (type: string, x: number, y: number, buttons: number) =>
  act(() => {
    window.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons }), {}))
  })

describe("selecting a range", () => {
  it("draws one rectangle for Shift+arrows and drops it on a plain arrow", () => {
    mount()
    down("r1", "qty")
    expect(rects()).toHaveLength(0)
    key("ArrowDown", { shiftKey: true })
    key("ArrowRight", { shiftKey: true })
    expect(rects()).toHaveLength(1)
    key("ArrowUp")
    expect(rects()).toHaveLength(0)
  })

  it("makes a range from the active cell on Shift+click and swallows the click that follows", () => {
    mount()
    down("r1", "qty")
    down("r3", "note", { shiftKey: true })
    expect(rects()).toHaveLength(1)
    expect(activeAt()).toEqual(["r3/note"])
    // The click after the press is not a plain click: no menu opens on a select cell.
    act(() => {
      cell("r3", "st").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1 }))
    })
    expect(document.querySelector('[role="menu"], [data-database-editor]')).toBeNull()
  })

  it("selects every cell on Ctrl+A and collapses on Escape", () => {
    mount()
    down("r2", "qty")
    key("a", { ctrlKey: true })
    expect(rects()).toHaveLength(1)
    key("Escape")
    expect(rects()).toHaveLength(0)
    expect(activeAt()).toHaveLength(1)
  })

  it("drags a range from a select cell without opening its menu", () => {
    mount()
    const y = (row: number) => row * ROW_HEIGHT + ROW_HEIGHT / 2
    down("r1", "st")
    pointer("pointermove", 5, y(2), 1)
    pointer("pointerup", 5, y(2), 0)
    expect(rects()).toHaveLength(1)
    act(() => {
      cell("r1", "st").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1 }))
    })
    expect(document.querySelector('[role="menu"], [data-database-editor]')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("ends a range when a row is ticked, and a range ends the ticks", () => {
    mount()
    down("r1", "qty")
    key("ArrowDown", { shiftKey: true })
    expect(rects()).toHaveLength(1)
    const tick = host.querySelector<HTMLElement>('[data-row-gutter="r4"] [role="checkbox"]')!
    act(() => tick.click())
    expect(rects()).toHaveLength(0)
    expect(host.querySelector("[data-selection-bar]")).not.toBeNull()
    down("r1", "qty")
    down("r2", "note", { shiftKey: true })
    expect(rects()).toHaveLength(1)
    expect(host.querySelector("[data-selection-bar]")).toBeNull()
  })

  it("clears the ticked rows when the keyboard makes a range", () => {
    mount()
    act(() => host.querySelector<HTMLElement>('[data-row-gutter="r4"] [role="checkbox"]')!.click())
    expect(host.querySelector("[data-selection-bar]")).not.toBeNull()
    down("r1", "qty")
    key("ArrowDown", { shiftKey: true })
    expect(host.querySelector("[data-selection-bar]")).toBeNull()
    expect(rects()).toHaveLength(1)
  })

  it("lets the next press click through after a drag that ended on another cell", () => {
    mount()
    const y = (row: number) => row * ROW_HEIGHT + ROW_HEIGHT / 2
    down("r1", "st")
    pointer("pointermove", 5, y(2), 1)
    pointer("pointerup", 5, y(2), 0)
    // The browser sends the click after a drag to an ancestor, not to a cell, so nothing resets the flag there.
    down("r2", "st")
    act(() => {
      cell("r2", "st").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1 }))
    })
    expect(host.querySelector("[data-database-editor], [data-active]")).not.toBeNull()
    expect(rects()).toHaveLength(0)
  })

  it("draws a range in a read only table", () => {
    mount(false)
    down("r1", "qty")
    down("r2", "note", { shiftKey: true })
    expect(rects()).toHaveLength(1)
  })

  function clipboardEvent(type: "copy" | "cut" | "paste", text = "") {
    const data = new Map<string, string>()
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(event, { clipboardData: { getData: (format: string) => (format === "text/plain" ? text : ""), setData: (format: string, value: string) => data.set(format, value) } })
    act(() => {
      grid().dispatchEvent(event)
    })
    return { event, data }
  }

  const batches = () =>
    (fetchMock.mock.calls as [string, RequestInit | undefined][])
      .filter(([url, init]) => init?.method === "POST" && String(url).endsWith("/cells/batch"))
      .map(([, init]) => JSON.parse(String(init!.body)) as { writes: { noteId: string; set?: unknown; clear?: string[]; title?: string }[] })
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

  it("copies a range as tab separated text and a table, and cancels the event", () => {
    mount()
    down("r1", "title")
    key("ArrowDown", { shiftKey: true })
    const { event, data } = clipboardEvent("copy")
    expect(event.defaultPrevented).toBe(true)
    expect(data.get("text/plain")).toBe("Row 1\r\nRow 2")
    expect(data.get("text/html")).toBe("<table><tr><td>Row 1</td></tr><tr><td>Row 2</td></tr></table>")
  })

  it("copies what a cell shows and pastes the stored value back", async () => {
    mount()
    const dtos = rows().map((row) => (row.noteId === "r1" ? { ...row, values: { qty: { t: "number", v: 3.75 }, done: { t: "check", v: true } } } : row))
    const properties = (database.properties as { id: string }[]).map((property) => (property.id === "qty" ? { ...property, config: { format: "plain", decimals: 0 } } : property))
    act(() => {
      client.setQueryData(databaseKey("db"), { ...database, properties })
      client.setQueryData(databaseRowsKey("db"), dtos.map(rowFromDto))
    })
    await settle()
    down("r1", "qty")
    const { data } = clipboardEvent("copy")
    expect(data.get("text/plain")).toBe("4")
    expect(data.get("text/html")).toBe("<table><tr><td>4</td></tr></table>")
    down("r2", "qty")
    const paste = new Event("paste", { bubbles: true, cancelable: true })
    Object.assign(paste, { clipboardData: { getData: (format: string) => data.get(format) ?? "" } })
    act(() => {
      grid().dispatchEvent(paste)
    })
    await settle()
    expect(batches()[0].writes).toEqual([{ noteId: "r2", set: { qty: { t: "number", v: 3.75 } } }])
  })

  it("pastes a block in one request, once, and leaves the keydown alone", async () => {
    mount()
    down("r1", "qty")
    const keydown = new KeyboardEvent("keydown", { key: "v", ctrlKey: true, bubbles: true, cancelable: true })
    act(() => {
      grid().dispatchEvent(keydown)
    })
    expect(keydown.defaultPrevented).toBe(false)
    const { event } = clipboardEvent("paste", "7\thi\n8\tyo")
    await settle()
    expect(event.defaultPrevented).toBe(true)
    expect(batches()).toHaveLength(1)
    expect(batches()[0].writes).toEqual([
      { noteId: "r1", set: { qty: { t: "number", v: 7 }, st: expect.objectContaining({ optionName: "hi" }) } },
      { noteId: "r2", set: { qty: { t: "number", v: 8 }, st: expect.objectContaining({ optionName: "yo" }) } },
    ])
  })

  it("says so and sends nothing when Delete finds no cell to clear in a range", async () => {
    mount()
    down("r1", "note")
    key("ArrowDown", { shiftKey: true })
    key("Delete")
    await settle()
    expect(batches()).toHaveLength(0)
    expect(useToastStore.getState().toasts).toHaveLength(1)
  })

  it.each(["title", "note"])("pastes several cells into the table while %s is being edited", async (columnId) => {
    mount()
    const target = cell("r1", columnId)
    down("r1", columnId)
    // A click only selects a text cell. Enter opens it.
    act(() => {
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1 }))
    })
    if (columnId !== "title") key("Enter")
    await act(() => vi.waitFor(() => expect(document.activeElement?.matches("input, textarea")).toBe(true)))
    const field = document.activeElement!
    const paste = (html: string, text: string) => {
      const event = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData: { getData: (format: string) => (format === "text/plain" ? text : format === "text/html" ? html : "") } })
      act(() => {
        field.dispatchEvent(event)
      })
      return event
    }
    expect(paste("<table><tr><td>a</td></tr></table>", "a").defaultPrevented).toBe(false)
    expect(paste("", "a\tb").defaultPrevented).toBe(false)
    expect(paste("<table><tr><td>a</td></tr><tr><td>b</td></tr></table>", "a\r\nb").defaultPrevented).toBe(true)
    await settle()
    expect(batches()).toHaveLength(1)
    expect(batches()[0].writes.map((write) => write.noteId)).toEqual(["r1", "r2"])
  })

  it("leaves a paste alone while a field is open and in a read only table", async () => {
    mount(false)
    down("r1", "qty")
    clipboardEvent("paste", "5")
    await settle()
    expect(batches()).toHaveLength(0)
  })

  it("ignores a paste aimed at a control inside the grid", async () => {
    mount()
    down("r1", "qty")
    const box = host.querySelector<HTMLElement>('[data-row-gutter="r1"] [role="checkbox"]')!
    const event = new Event("paste", { bubbles: true, cancelable: true })
    Object.assign(event, { clipboardData: { getData: () => "9", setData: () => undefined } })
    act(() => {
      box.dispatchEvent(event)
    })
    await settle()
    expect(event.defaultPrevented).toBe(false)
    expect(batches()).toHaveLength(0)
  })

  it("ticks a checkbox property on every ticked row in one request from the selection bar", async () => {
    mount()
    for (const id of ["r1", "r2"]) act(() => host.querySelector<HTMLElement>(`[data-row-gutter="${id}"] [role="checkbox"]`)!.click())
    const trigger = [...host.querySelectorAll<HTMLButtonElement>("[data-selection-bar] button")].find((b) => b.textContent === "Edit property")!
    act(() => {
      trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, ctrlKey: false }))
    })
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent === "Done")!
    act(() => {
      item.click()
    })
    await settle()
    expect(batches()).toHaveLength(1)
    expect(batches()[0].writes).toEqual([
      { noteId: "r1", set: { done: { t: "check", v: true } } },
      { noteId: "r2", set: { done: { t: "check", v: true } } },
    ])
  })
})

describe("selecting without moving the table", () => {
  const header = (columnId: string) => host.querySelector<HTMLElement>(`[role="columnheader"][data-column-id="${columnId}"] button`)!
  const shiftPress = (columnId: string) =>
    act(() => {
      header(columnId).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, shiftKey: true }))
      header(columnId).dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, shiftKey: true }))
    })
  const tintedColumns = () => [...host.querySelectorAll<HTMLElement>('[role="columnheader"]')].filter((el) => el.className.includes("bg-accent/10")).map((el) => el.dataset.columnId)
  const tintedRows = () => [...host.querySelectorAll<HTMLElement>("[data-row-gutter][data-in-range]")].map((el) => el.dataset.rowGutter)

  it("keeps the active cell on Ctrl+A and leaves it there after Escape", () => {
    mount()
    down("r2", "qty")
    key("a", { ctrlKey: true })
    expect(rects()).toHaveLength(1)
    expect(activeAt()).toEqual(["r2/qty"])
    key("Escape")
    expect(rects()).toHaveLength(0)
    expect(activeAt()).toEqual(["r2/qty"])
  })

  it("selects columns on Shift+click of their headers, with no menu, and stretches on a second one", () => {
    mount()
    shiftPress("qty")
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(rects()).toHaveLength(1)
    expect(tintedColumns()).toEqual(["qty"])
    expect(tintedRows()).toEqual(["r1", "r2", "r3", "r4"])
    shiftPress("note")
    expect(tintedColumns()).toEqual(["qty", "st", "note"])
  })

  it("tints the headers and row gutters a range runs through", () => {
    mount()
    down("r2", "st")
    expect(tintedColumns()).toEqual([])
    key("ArrowDown", { shiftKey: true })
    expect(tintedColumns()).toEqual(["st"])
    expect(tintedRows()).toEqual(["r2", "r3"])
  })

  it("scrolls while a drag is held at the bottom edge and stops on release", () => {
    vi.useFakeTimers()
    const scroller = document.createElement("div")
    scroller.style.overflowY = "auto"
    host.remove()
    scroller.appendChild(host)
    document.body.appendChild(scroller)
    scroller.getBoundingClientRect = () => new DOMRect(0, 0, 400, 100)
    mount()
    down("r1", "qty")
    const y = 2 * ROW_HEIGHT + ROW_HEIGHT / 2
    pointer("pointermove", 5, y, 1)
    pointer("pointermove", 5, 400, 1)
    act(() => void vi.advanceTimersByTime(300))
    const held = scroller.scrollTop
    expect(held).toBeGreaterThan(100)
    pointer("pointerup", 5, 400, 0)
    act(() => void vi.advanceTimersByTime(300))
    expect(scroller.scrollTop).toBe(held)
    vi.useRealTimers()
  })
})
