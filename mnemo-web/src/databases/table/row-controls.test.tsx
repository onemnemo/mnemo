// @vitest-environment jsdom

/** The row controls under StrictMode: gutter, row menu, drag, selection, footer, groups and new rows. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { DialogHost } from "@/components/shell/DialogHost"
import { getTopLayer } from "@/components/shell/top-layer"
import { useI18nStore } from "@/i18n/store"
import { useDialogStore } from "@/stores/dialog"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { entriesForTests, resetHistoryForTests } from "../history"
import { resetRowsCacheForTests } from "../rows-cache"
import { clearFresh, isFresh, markFresh } from "../fresh"
import { DatabaseView } from "./DatabaseView"
import { ROW_HEIGHT } from "./use-window"

const hoisted = vi.hoisted(() => ({ undo: vi.fn(), peek: vi.fn(), page: vi.fn() }))
vi.mock("@/trash/undo", () => ({ useUndoDelete: () => hoisted.undo }))
vi.mock("@/peek/store", async (original) => ({ ...(await original<typeof import("@/peek/store")>()), openRowInPeek: hoisted.peek }))
vi.mock("@/app/router", async (original) => ({ ...(await original<typeof import("@/app/router")>()), navigateTo: hoisted.page }))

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
  DatabaseColumnCalculate: "Calculate",
  DatabaseCalcNone: "None",
  DatabaseCalcSum: "Sum",
  DatabaseCalcCountAll: "Count all",
  DatabaseRowAddBelow: "Add a row below",
  DatabaseRowDrag: "Drag to move, click for options",
  DatabaseRowSelect: "Select row",
  DatabaseRowsSelectAll: "Select all rows",
  DatabaseRowOpenInPeek: "Open in side peek",
  DatabaseRowOpenAsPage: "Open as page",
  DatabaseRowDuplicate: "Duplicate",
  DatabaseRowTrash: "Move to Trash",
  DatabaseSelected_one: "{count} selected",
  DatabaseSelected_other: "{count} selected",
  DatabaseSelectedDelete: "Delete",
  DatabaseSelectionClear: "Clear selection",
  DatabaseSortRemoveTitle: "Remove sorting?",
  DatabaseSortRemoveBody: "Sorting is removed from this view so the row can be placed.",
  DatabaseSortRemoveConfirm: "Remove sorting",
  DatabaseSortRemoveGroupBody: "Remove sorting to place the row, or keep sorting to change only its group.",
  DatabaseSortKeep: "Keep sorting",
  DatabaseNewRow: "New",
  DatabaseGroupAddRow: "Add a row to this group",
  DatabaseGroupMore: "Group options",
  DatabaseGroupCollapseAll: "Collapse all groups",
  DatabaseGroupExpandAll: "Expand all groups",
  DatabaseViewSettings: "View settings",
}
const HANDLE = "Drag to move, click for options"

const STAMP = "2026-12-05T08:00:00.0000000+00:00"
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

function databaseDto(view: object, props: unknown[] = properties): DatabaseDto {
  return {
    id: "db",
    title: "Reading list",
    placement: "inline",
    hostNoteId: "host",
    isLive: true,
    properties: props,
    views: [view],
    createdAt: STAMP,
    updatedAt: STAMP,
  }
}

function rowDto(index: number, values: Record<string, unknown> = {}): DatabaseRowDto {
  return {
    noteId: `r${String(index)}`,
    title: `Row ${String(index)}`,
    emoji: null,
    createdAt: STAMP,
    modifiedAt: null,
    updatedAt: STAMP,
    sortKey: String(index).padStart(6, "0"),
    values,
    held: false,
  }
}

const plainRows = [rowDto(1, { qty: { t: "number", v: 4 } }), rowDto(2, { qty: { t: "number", v: 9 } }), rowDto(3)]
const groupedRows = [
  rowDto(1, { st: { t: "select", v: "o1" } }),
  rowDto(2, { st: { t: "select", v: "o1" } }),
  rowDto(3, { st: { t: "select", v: "o2" } }),
  rowDto(4),
]
const sortedRows = [
  rowDto(1, { qty: { t: "number", v: 4 } }),
  rowDto(2, { qty: { t: "number", v: 9 } }),
  rowDto(3, { qty: { t: "number", v: 12 } }),
]
const tableView = { id: "v1", name: "All", layout: "table", order: "a" }
const groupedView = { ...tableView, group: { propertyId: "st" } }
const created = { ...rowDto(9), noteId: "n1", title: "", sortKey: "000001a" }

interface Call {
  url: string
  method: string
  body: unknown
}

let root: Root | null = null
let client: QueryClient
let host: HTMLElement
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: EN, Common: { Cancel: "Cancel" } } })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  document.body.appendChild(host)
  hoisted.undo.mockClear()
  hoisted.peek.mockClear()
  hoisted.page.mockClear()
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  host.remove()
  client.clear()
  resetRowsCacheForTests()
  resetHistoryForTests()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useI18nStore.setState({ bundle: {} })
  useDialogStore.setState({ queue: [] })
  // The dialog layer is made once and kept, so it stays in the page.
  for (const child of [...document.body.children]) if (child !== getTopLayer()) child.remove()
  getTopLayer().replaceChildren()
})

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })

function mount(view: object, options: { editable?: boolean; rows?: DatabaseRowDto[]; props?: unknown[] } = {}) {
  const dto = databaseDto(view, options.props)
  const rows = options.rows ?? plainRows
  client.setQueryData(databaseKey("db"), dto)
  client.setQueryData(databaseRowsKey("db"), rows.map(rowFromDto))
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET"
    const target = String(url)
    if (method === "GET") return Promise.resolve(json(/\/databases\/db$/.test(target) ? dto : /\/rows$/.test(target) ? rows : {}))
    if (/\/rows\/trash$/.test(target)) {
      const ids = (JSON.parse(String(init?.body ?? "{}")) as { noteIds?: string[] }).noteIds ?? []
      return Promise.resolve(json({ action: { batchId: "b1", entries: ids.map((id) => ({ id: `e-${id}`, itemId: id })), skippedCount: 0 }, skipped: [] }))
    }
    if (/\/rows$/.test(target)) return Promise.resolve(json(created))
    const rowPath = /\/rows\/([^/]+)\/(duplicate|position|cells)$/.exec(target)
    if (rowPath?.[2] === "cells") {
      const row = rows.find((each) => each.noteId === rowPath[1])!
      const set = (JSON.parse(String(init?.body ?? "{}")) as { set?: Record<string, unknown> }).set ?? {}
      const previous = Object.keys(set).map((propertyId) => ({ noteId: row.noteId, propertyId, value: row.values[propertyId] ?? null }))
      return Promise.resolve(json({ ...row, values: { ...row.values, ...set }, previous }))
    }
    if (rowPath?.[2] === "position") {
      const row = rows.find((each) => each.noteId === rowPath[1])!
      const viewId = (JSON.parse(String(init?.body)) as { viewId: string }).viewId
      return Promise.resolve(json({ row: { ...row, orders: { ...row.orders, [viewId]: `${row.sortKey}m` } }, previousKey: row.orders?.[viewId] ?? null }))
    }
    if (rowPath) return Promise.resolve(json({ ...rowDto(8), noteId: "copy1" }))
    // A view edit answers with what the cleared fields held, as the host does, so the history can record it.
    const viewPath = /\/views\/([^/]+)$/.exec(target)
    const cleared = viewPath ? ((JSON.parse(String(init?.body ?? "{}")) as { clear?: string[] }).clear ?? []) : []
    const before = view as Record<string, unknown>
    const previous = viewPath && cleared.length > 0 ? { views: [{ id: viewPath[1], fields: Object.fromEntries(cleared.map((field) => [field, before[field] ?? null])) }] } : undefined
    return Promise.resolve(json({ ...dto, updatedAt: "2026-12-05T09:00:00.0000000+00:00", ...(previous ? { previous } : {}) }))
  })
  vi.stubGlobal("fetch", fetchMock)
  root = createRoot(host)
  act(() =>
    root!.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <DatabaseView databaseId="db" editable={options.editable ?? true} />
          <DialogHost />
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
}

const writes = (): Call[] =>
  (fetchMock.mock.calls as [string, RequestInit | undefined][])
    .filter(([, init]) => (init?.method ?? "GET") !== "GET")
    .map(([url, init]) => ({
      url: String(url),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    }))
const writesTo = (pattern: RegExp) => writes().filter((call) => pattern.test(call.url))

const settle = async () => {
  for (let round = 0; round < 4; round++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

const rowIds = () => [...host.querySelectorAll<HTMLElement>("[data-row-id]")].map((row) => row.dataset.rowId)
const gutter = (rowId: string) => host.querySelector<HTMLElement>(`[data-row-gutter="${rowId}"]`)!
const handle = (rowId: string) => gutter(rowId).querySelector<HTMLButtonElement>(`button[aria-label="${HANDLE}"]`)!
const tickBox = (rowId: string) => gutter(rowId).querySelector<HTMLElement>("[role='checkbox']")!
const menuLabels = () => [...document.querySelectorAll("[role^='menuitem']")].map((el) => el.textContent?.trim())
const item = (label: string) => [...document.querySelectorAll<HTMLElement>("[role^='menuitem']")].find((el) => el.textContent?.trim() === label)!
const choose = (label: string) => act(() => item(label).click())
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.textContent?.trim() === label)!
const titleInput = () => document.querySelector<HTMLInputElement>('input[aria-label="Row name"]')

const pointer = (target: EventTarget, type: string, init: PointerEventInit = {}) =>
  act(() => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...init }))
  })
const key = (target: EventTarget, name: string) => {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}
const shiftClick = (target: Element) =>
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: true }))
  })

/** The list is one row tall per entry from the top of the body, so a pointer at `entry * ROW_HEIGHT` is the line above that entry. */
const LINE = (entry: number) => entry * ROW_HEIGHT

function dragHandle(rowId: string, toEntry: number) {
  pointer(handle(rowId), "pointerdown", { clientX: 5, clientY: 5 })
  pointer(window, "pointermove", { clientX: 5, clientY: LINE(toEntry), buttons: 1 })
}

describe("gutter", () => {
  it("adds a row right below and starts editing its title", async () => {
    mount(tableView)
    act(() => gutter("r1").querySelector<HTMLButtonElement>('button[aria-label="Add a row below"]')!.click())
    await settle()

    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "POST", body: { afterRowId: "r1", viewId: "v1" } })
    expect(writes()[0].url).toMatch(/\/databases\/db\/rows$/)
    expect(rowIds()).toEqual(["r1", "n1", "r2", "r3"])
    expect(titleInput()).not.toBeNull()
    expect(host.querySelector('[data-row-id="n1"] [data-active]')).not.toBeNull()
  })

  it("undoes an added row by trashing it when it is unchanged, and redoes by restoring it", async () => {
    mount(tableView)
    act(() => gutter("r1").querySelector<HTMLButtonElement>('button[aria-label="Add a row below"]')!.click())
    await settle()
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    act(() => {
      titleInput()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
    })
    act(() => grid.focus())
    act(() => {
      grid.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }))
    })
    await settle()

    const trash = writesTo(/\/rows\/trash$/)
    expect(trash).toHaveLength(1)
    expect(trash[0].body).toMatchObject({ noteIds: ["n1"], expect: { n1: { values: {}, title: "" } } })

    act(() => {
      grid.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))
    })
    await settle()
    expect(writesTo(/\/trash\/batches\/b1\/restore$/)).toHaveLength(1)
  })

  it("is not drawn in a read only table", () => {
    mount(tableView, { editable: false })
    expect(host.querySelector("[data-row-gutter]")).toBeNull()
    expect(host.querySelector('[aria-label="Select all rows"]')).toBeNull()
    expect(host.querySelector("[data-new-row]")).toBeNull()
    expect(host.querySelector("[data-footer]")).toBeNull()
    expect(host.textContent).not.toContain("New")
  })
})

describe("gutter in a narrow note", () => {
  it("leaves the add button out when the note has too little room left of the table", () => {
    const original = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("role") === "grid" ? ({ left: 30, right: 430, top: 0, bottom: 200, width: 400, height: 200, x: 30, y: 0, toJSON: () => ({}) } as DOMRect) : original.call(this)
    })
    mount(tableView)
    expect(gutter("r1").querySelector('button[aria-label="Add a row below"]')).toBeNull()
    expect(handle("r1")).not.toBeNull()
    expect(gutter("r1").querySelector('[role="checkbox"]')).not.toBeNull()
  })
})

describe("row menu", () => {
  it("opens from the handle with the verbs for the view's way of opening rows", () => {
    mount(tableView)
    act(() => handle("r1").click())
    expect(menuLabels()).toEqual(["Open", "Open as page", "Duplicate", "Move to Trash"])
    expect(document.querySelectorAll("[role='menu'] [role='separator']")).toHaveLength(2)

    choose("Open as page")
    expect(hoisted.page).toHaveBeenCalledWith("#/notes/r1")
  })

  it("offers the side peek when rows open as pages", () => {
    mount({ ...tableView, openIn: "page" })
    act(() => handle("r2").click())
    expect(menuLabels()).toEqual(["Open", "Open in side peek", "Duplicate", "Move to Trash"])
    choose("Open in side peek")
    expect(hoisted.peek).toHaveBeenCalledWith("r2", "db", expect.any(String))
  })

  it("opens from a right click on the row with the same verbs", () => {
    mount(tableView)
    const row = host.querySelector<HTMLElement>('[data-row-id="r1"]')!
    act(() => {
      row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
    })
    expect(menuLabels()).toEqual(["Open", "Open as page", "Duplicate", "Move to Trash"])
  })

  it("duplicates a row", async () => {
    mount(tableView)
    act(() => handle("r1").click())
    choose("Duplicate")
    await settle()

    expect(writes()).toHaveLength(1)
    expect(writes()[0].method).toBe("POST")
    expect(writes()[0].url).toMatch(/\/databases\/db\/rows\/r1\/duplicate$/)
  })

  it("moves a row to the trash in one call and hands the batch to the undo toast", async () => {
    mount(tableView)
    act(() => handle("r2").click())
    choose("Move to Trash")
    await settle()

    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "POST", body: { noteIds: ["r2"] } })
    expect(writes()[0].url).toMatch(/\/databases\/db\/rows\/trash$/)
    expect(hoisted.undo).toHaveBeenCalledWith(expect.objectContaining({ batchId: "b1" }), expect.any(Function))
  })
})

/** The rows take up 800 by 600 px at the top left, which jsdom does not lay out itself. */
function layOutRows() {
  const original = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (!this.matches("[data-database-body]") && !this.querySelector(":scope > [data-database-body]")) return original.call(this)
    return { x: 0, y: 0, left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, toJSON: () => ({}) }
  })
}

describe("drag", () => {
  beforeEach(layOutRows)

  it.each([
    ["to the right of", 1200, LINE(2)],
    ["below", 5, 900],
    ["to the left of", -300, LINE(2)],
  ])("moves nothing when the row is let go %s the table", async (_where, x, y) => {
    mount(tableView)
    dragHandle("r1", 2)
    expect(host.querySelector("[data-drop-line]")).not.toBeNull()
    pointer(window, "pointermove", { clientX: x, clientY: y, buttons: 1 })
    expect(host.querySelector("[data-drop-line]")).toBeNull()
    pointer(window, "pointerup", { clientX: x, clientY: y })
    await settle()
    expect(writes()).toHaveLength(0)
  })

  it("still takes a drop from the margin the handles hang in", async () => {
    mount(tableView)
    dragHandle("r1", 2)
    pointer(window, "pointermove", { clientX: -60, clientY: LINE(2), buttons: 1 })
    pointer(window, "pointerup", { clientX: -60, clientY: LINE(2) })
    await settle()
    expect(writes()).toHaveLength(1)
  })

  it("writes one move with the rows on both sides and draws the line while dragging", async () => {
    mount(tableView)
    dragHandle("r1", 2)
    expect(host.querySelector<HTMLElement>("[data-drop-line]")?.style.top).toBe(`${String(LINE(2) - 1)}px`)
    expect(writes()).toHaveLength(0)

    pointer(window, "pointerup", { clientX: 5, clientY: LINE(2) })
    await settle()

    expect(host.querySelector("[data-drop-line]")).toBeNull()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { afterRowId: "r2", beforeRowId: "r3", viewId: "v1" } })
    expect(writes()[0].url).toMatch(/\/databases\/db\/rows\/r1\/position$/)
  })

  it("opens the menu when the press does not move", () => {
    mount(tableView)
    pointer(handle("r1"), "pointerdown", { clientX: 5, clientY: 5 })
    pointer(window, "pointerup", { clientX: 5, clientY: 5 })
    expect(menuLabels()).toContain("Duplicate")
    expect(writes()).toHaveLength(0)
  })

  it("ticks the row when the handle is clicked, and keeps a selection the row is already in", () => {
    mount(tableView)
    pointer(handle("r1"), "pointerdown", { clientX: 5, clientY: 5 })
    pointer(window, "pointerup", { clientX: 5, clientY: 5 })
    expect(gutter("r1").querySelector('[role="checkbox"]')?.getAttribute("aria-checked")).toBe("true")
    expect(host.textContent).toContain("1 selected")
  })

  it("keeps a selection the row is already in", () => {
    mount(tableView)
    act(() => tickBox("r1").click())
    act(() => tickBox("r2").click())
    pointer(handle("r2"), "pointerdown", { clientX: 5, clientY: 5 })
    pointer(window, "pointerup", { clientX: 5, clientY: 5 })
    expect(host.textContent).toContain("2 selected")
    expect(menuLabels()).toContain("Duplicate")
  })

  it("writes nothing when the row is dropped where it was", async () => {
    mount(tableView)
    dragHandle("r2", 1)
    pointer(window, "pointerup", { clientX: 5, clientY: LINE(1) })
    await settle()
    expect(writes()).toHaveLength(0)
  })

  it("ends when a move arrives with no button down, so a release outside the window leaves nothing stuck", async () => {
    mount(tableView)
    dragHandle("r1", 2)
    expect(host.querySelector("[data-drop-line]")).not.toBeNull()
    pointer(window, "pointermove", { clientX: 5, clientY: LINE(2), buttons: 0 })
    expect(host.querySelector("[data-drop-line]")).toBeNull()
    await settle()
    expect(writes()).toHaveLength(0)
  })

  it("ends when the window loses focus", () => {
    mount(tableView)
    dragHandle("r1", 2)
    act(() => {
      window.dispatchEvent(new Event("blur"))
    })
    expect(host.querySelector("[data-drop-line]")).toBeNull()
  })

  it("waits for a touch press to hold still before it drags, so a swipe is left to scroll", async () => {
    mount(tableView)
    pointer(handle("r1"), "pointerdown", { clientX: 5, clientY: 5, pointerType: "touch" })
    pointer(window, "pointermove", { clientX: 5, clientY: LINE(2), buttons: 1, pointerType: "touch" })
    expect(host.querySelector("[data-drop-line]")).toBeNull()
    pointer(window, "pointerup", { clientX: 5, clientY: LINE(2), pointerType: "touch" })

    pointer(handle("r1"), "pointerdown", { clientX: 5, clientY: 5, pointerType: "touch" })
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 320)))
    pointer(window, "pointermove", { clientX: 5, clientY: LINE(2), buttons: 1, pointerType: "touch" })
    expect(host.querySelector("[data-drop-line]")).not.toBeNull()
    pointer(window, "pointerup", { clientX: 5, clientY: LINE(2), pointerType: "touch" })
    await settle()
    expect(writesTo(/\/rows\/r1\/position$/)).toHaveLength(1)
  })

  it("is cancelled by Escape, which goes no further than the drag", async () => {
    mount(tableView)
    const later = vi.fn()
    document.addEventListener("keydown", later)
    dragHandle("r1", 2)
    expect(host.querySelector("[data-drop-line]")).not.toBeNull()

    const event = key(document.body, "Escape")
    expect(event.defaultPrevented).toBe(true)
    expect(later).not.toHaveBeenCalled()
    expect(host.querySelector("[data-drop-line]")).toBeNull()

    pointer(window, "pointerup", { clientX: 5, clientY: LINE(2) })
    await settle()
    expect(writes()).toHaveLength(0)
    document.removeEventListener("keydown", later)
  })

  it("asks before it removes a sort, and writes nothing when the answer is no", async () => {
    mount({ ...tableView, sorts: [{ id: "s1", propertyId: "qty", direction: "asc" }] }, { rows: sortedRows })
    dragHandle("r1", 2)
    pointer(window, "pointerup", { clientX: 5, clientY: LINE(2) })
    await settle()

    expect(document.body.textContent).toContain("Remove sorting?")
    expect(writes()).toHaveLength(0)
    act(() => button("Cancel").click())
    await settle()
    expect(writes()).toHaveLength(0)
  })

  it("clears the sorts and then moves the row after the one above it", async () => {
    mount({ ...tableView, sorts: [{ id: "s1", propertyId: "qty", direction: "asc" }] }, { rows: sortedRows })
    dragHandle("r1", 2)
    pointer(window, "pointerup", { clientX: 5, clientY: LINE(2) })
    await settle()
    act(() => button("Remove sorting").click())
    await settle()

    const all = writes()
    expect(all).toHaveLength(2)
    expect(all[0]).toMatchObject({ method: "PUT", body: { clear: ["sorts"] } })
    expect(all[0].url).toMatch(/\/databases\/db\/views\/v1$/)
    expect(all[1]).toMatchObject({ method: "PUT", body: { afterRowId: "r2", beforeRowId: null } })
    // The cleared sorts and the move are one entry, so one undo puts both back.
    const undo = entriesForTests("db").undo
    expect(undo).toHaveLength(1)
    expect(undo[0].parts.map((part) => part.kind)).toEqual(["schema", "row-moved"])
  })

  it("changes only the group of a row dropped in another group when the sort is kept", async () => {
    mount({ ...groupedView, sorts: [{ id: "s1", propertyId: "qty", direction: "asc" }] }, { rows: groupedRows })
    dragHandle("r1", 11)
    pointer(window, "pointerup", { clientX: 5, clientY: LINE(11) })
    await settle()
    expect(document.body.textContent).toContain("keep sorting to change only its group")
    act(() => button("Keep sorting").click())
    await settle()

    expect(writes()).toHaveLength(1)
    expect(writesTo(/\/rows\/r1\/cells$/)[0].body).toMatchObject({ set: { st: { t: "select", v: "o2" } } })
    const undo = entriesForTests("db").undo
    expect(undo).toHaveLength(1)
    expect(undo[0].parts.map((part) => part.kind)).toEqual(["cells"])
  })

  it("writes nothing when the sort prompt is closed with Escape", async () => {
    mount({ ...groupedView, sorts: [{ id: "s1", propertyId: "qty", direction: "asc" }] }, { rows: groupedRows })
    dragHandle("r1", 11)
    pointer(window, "pointerup", { clientX: 5, clientY: LINE(11) })
    await settle()
    expect(document.body.textContent).toContain("keep sorting to change only its group")
    key(document.activeElement ?? document.body, "Escape")
    await settle()
    expect(document.body.textContent).not.toContain("keep sorting to change only its group")
    expect(writes()).toEqual([])
  })

  it("sets the value of the group it is dropped in, along with the move", async () => {
    mount(groupedView, { rows: groupedRows })
    // Entries: none header, r4, new, Reading header, r1, r2, new, Done header, r3, new.
    dragHandle("r1", 9)
    pointer(window, "pointerup", { clientX: 5, clientY: LINE(9) })
    await settle()

    const cells = writesTo(/\/rows\/r1\/cells$/)
    expect(cells).toHaveLength(1)
    expect(cells[0].body).toMatchObject({ set: { st: { t: "select", v: "o2" } } })
    const moves = writesTo(/\/rows\/r1\/position$/)
    expect(moves).toHaveLength(1)
    expect(moves[0].body).toMatchObject({ afterRowId: "r3", beforeRowId: null })
  })

  it("keeps a row in its own group when the group's property is not one a drop can set", () => {
    const multi = { id: "st", name: "Tags", type: "multi", config: { options: [{ id: "o1", name: "Reading" }] } }
    const rows = [rowDto(1, { st: { t: "multi", v: ["o1"] } }), rowDto(2, { st: { t: "multi", v: ["o1"] } }), rowDto(3)]
    mount(groupedView, { rows, props: [...properties.slice(0, 2), multi] })
    // Entries: none header, r3, new, Reading header, r1, r2, new.
    dragHandle("r1", 1)
    expect(host.querySelector("[data-drop-line]")).toBeNull()
    pointer(window, "pointermove", { clientX: 5, clientY: LINE(6), buttons: 1 })
    expect(host.querySelector<HTMLElement>("[data-drop-line]")?.style.top).toBe(`${String(LINE(6) - 1)}px`)
    pointer(window, "pointerup", { clientX: 5, clientY: LINE(6) })
  })
})

describe("keyboard", () => {
  it("opens the active row's menu with Shift+F10", async () => {
    mount(tableView)
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    act(() => host.querySelector<HTMLElement>('[data-row-id="r2"] [data-column-id="qty"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })))
    act(() => grid.focus())
    const event = new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true })
    act(() => {
      grid.dispatchEvent(event)
    })
    expect(event.defaultPrevented).toBe(true)
    expect(menuLabels()).toEqual(["Open", "Open as page", "Duplicate", "Move to Trash"])
    choose("Duplicate")
    await settle()
    expect(writes()[0]?.url ?? "").toMatch(/\/rows\/r2\/duplicate$/)
  })

  it("opens the active row's menu with the menu key", () => {
    mount(tableView)
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    act(() => host.querySelector<HTMLElement>('[data-row-id="r2"] [data-column-id="qty"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })))
    act(() => grid.focus())
    const event = new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true, cancelable: true })
    act(() => {
      grid.dispatchEvent(event)
    })
    expect(event.defaultPrevented).toBe(true)
    expect(menuLabels()).toEqual(["Open", "Open as page", "Duplicate", "Move to Trash"])
  })

  it("takes the keys back when a menu they opened closes", async () => {
    mount(tableView)
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    act(() => host.querySelector<HTMLElement>('[data-row-id="r2"] [data-column-id="qty"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })))
    act(() => grid.focus())
    act(() => void grid.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true })))
    await settle()
    expect(document.activeElement).not.toBe(grid)
    act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })))
    await settle()
    expect(menuLabels()).toEqual([])
    expect(document.activeElement).toBe(grid)
  })

  it("keeps the gutter controls out of the tab order", () => {
    mount(tableView)
    for (const control of gutter("r1").querySelectorAll("button")) expect(control.tabIndex).toBe(-1)
  })
})

describe("selection", () => {
  it("ticks a row, then a range with shift, and shows the count in the tools", () => {
    mount(tableView, { rows: [...plainRows, rowDto(4)] })
    act(() => tickBox("r1").click())
    expect(host.querySelector("[data-selection-bar]")?.textContent).toContain("1 selected")

    shiftClick(tickBox("r3"))
    expect(host.querySelector("[data-selection-bar]")?.textContent).toContain("3 selected")
    expect(tickBox("r2").getAttribute("data-state")).toBe("checked")
    expect(tickBox("r4").getAttribute("data-state")).toBe("unchecked")
    expect(host.querySelector('[data-row-id="r2"]')?.getAttribute("aria-selected")).toBe("true")
  })

  it("ticks every shown row from the header box", () => {
    mount(tableView)
    act(() => host.querySelector<HTMLElement>('[aria-label="Select all rows"]')!.click())
    expect(host.querySelector("[data-selection-bar]")?.textContent).toContain("3 selected")
    act(() => host.querySelector<HTMLElement>('[aria-label="Select all rows"]')!.click())
    expect(host.querySelector("[data-selection-bar]")).toBeNull()
  })

  it("deletes the ticked rows with one call and hands the batch to the undo toast", async () => {
    mount(tableView)
    act(() => tickBox("r1").click())
    shiftClick(tickBox("r3"))
    act(() => button("Delete").click())
    await settle()

    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "POST", body: { noteIds: ["r1", "r2", "r3"] } })
    expect(writes()[0].url).toMatch(/\/databases\/db\/rows\/trash$/)
    expect(hoisted.undo).toHaveBeenCalledWith(expect.objectContaining({ batchId: "b1" }), expect.any(Function))
    expect(host.querySelector("[data-selection-bar]")).toBeNull()
  })

  it("puts the deleted rows back on Ctrl+Z in the grid", async () => {
    mount(tableView)
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    act(() => grid.focus())
    act(() => grid.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true })))
    expect(writes()).toHaveLength(0)

    act(() => tickBox("r1").click())
    act(() => button("Delete").click())
    await settle()
    act(() => grid.focus())
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true })
    act(() => {
      grid.dispatchEvent(event)
    })
    await settle()

    expect(event.defaultPrevented).toBe(true)
    expect(writes().map((call) => call.url).filter((url) => /\/trash\/batches\/b1\/restore$/.test(url))).toHaveLength(1)
  })

  it("waits for a delete that is still being sent, and then undoes it", async () => {
    mount(tableView)
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    act(() => host.querySelector<HTMLElement>('[data-row-id="r2"] [data-column-id="qty"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })))
    act(() => grid.focus())
    key(grid, "Delete")
    await settle()
    const edits = writes().length

    const answer = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>
    let release: () => void = () => undefined
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      /\/rows\/trash$/.test(String(url)) ? new Promise((resolve) => (release = () => resolve(answer(url, init)))) : answer(url, init),
    )
    act(() => tickBox("r1").click())
    act(() => button("Delete").click())
    act(() => grid.focus())
    act(() => {
      grid.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }))
    })
    await settle()
    expect(writes().slice(edits).map((call) => call.url).filter((url) => !/\/rows\/trash$/.test(url))).toEqual([])

    release()
    await settle()
    const after = writes().slice(edits).map((call) => call.url)
    expect(after.filter((url) => /\/trash\/batches\/b1\/restore$/.test(url))).toHaveLength(1)
    expect(after.filter((url) => /\/cells/.test(url))).toHaveLength(0)
  })

  it("undoes a row delete before an older cell edit on Ctrl+Z", async () => {
    const rows = [...plainRows]
    mount(tableView, { rows })
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    act(() => host.querySelector<HTMLElement>('[data-row-id="r2"] [data-column-id="qty"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })))
    act(() => grid.focus())
    key(grid, "Delete")
    await settle()
    const edits = writes().length
    expect(writesTo(/\/rows\/r2\/cells$/)).toHaveLength(1)
    // The server now holds the cleared cell, so the cell undo could run.
    rows[1] = rowDto(2)
    act(() => client.setQueryData(databaseRowsKey("db"), rows.map(rowFromDto)))

    act(() => tickBox("r1").click())
    act(() => button("Delete").click())
    await settle()
    act(() => grid.focus())
    act(() => {
      grid.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }))
    })
    await settle()

    const after = writes().slice(edits).map((call) => call.url)
    expect(after.filter((url) => /\/trash\/batches\/b1\/restore$/.test(url))).toHaveLength(1)
    expect(after.filter((url) => /\/cells/.test(url))).toHaveLength(0)
  })

  it("is cleared by Escape even while a cell is active, and not while a title is being edited", () => {
    mount(tableView)
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    act(() => host.querySelector<HTMLElement>('[data-row-id="r1"] [data-column-id="qty"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })))
    act(() => grid.focus())
    act(() => tickBox("r2").click())
    key(grid, "Escape")
    expect(host.querySelector("[data-selection-bar]")).toBeNull()
  })

  it("deletes more than a thousand rows in chunks under one undo", async () => {
    const many = Array.from({ length: 1001 }, (_, i) => rowDto(i + 1))
    mount(tableView, { rows: many })
    act(() => host.querySelector<HTMLElement>('[aria-label="Select all rows"]')!.click())
    act(() => button("Delete").click())
    await settle()

    const calls = writesTo(/\/rows\/trash$/)
    expect(calls.map((call) => (call.body as { noteIds: string[] }).noteIds.length)).toEqual([1000, 1])
    expect(hoisted.undo).toHaveBeenCalledTimes(1)
    expect(hoisted.undo).toHaveBeenCalledWith(expect.objectContaining({ batchId: "b1,b1" }), expect.any(Function))
  })

  it("is cleared by Escape when no cell is active, and by the close button", () => {
    mount(tableView)
    act(() => tickBox("r1").click())
    const event = key(tickBox("r1"), "Escape")
    expect(event.defaultPrevented).toBe(true)
    expect(host.querySelector("[data-selection-bar]")).toBeNull()

    act(() => tickBox("r2").click())
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Clear selection"]')!.click())
    expect(host.querySelector("[data-selection-bar]")).toBeNull()
  })
})

describe("footer", () => {
  it("shows the chosen calculation and offers Calculate in an empty cell", () => {
    mount({ ...tableView, calcs: { qty: "sum" } })
    expect(host.querySelector('[data-footer] [data-column-id="qty"]')?.textContent).toBe("Sum13")
    expect(host.querySelector('[data-footer] [data-column-id="title"]')?.textContent).toBe("Calculate")
  })

  it("writes the calculation picked from the menu", async () => {
    mount(tableView)
    const cell = host.querySelector<HTMLButtonElement>('[data-footer] [data-column-id="title"] button')!
    pointer(cell, "pointerdown", { clientX: 10 })
    pointer(cell, "pointerup", { clientX: 10 })
    expect(menuLabels()[0]).toBe("None")
    choose("Count all")
    await settle()

    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { calcs: { title: "count_all" } } } })
    expect(writes()[0].url).toMatch(/\/databases\/db\/views\/v1$/)
  })

  it("shows a chosen calculation in a read only table without a menu", () => {
    mount({ ...tableView, calcs: { qty: "sum" } }, { editable: false })
    expect(host.querySelector('[data-footer] [data-column-id="qty"]')?.textContent).toBe("Sum13")
    expect(host.querySelector("[data-footer] button")).toBeNull()
  })

  it("draws no footer under groups until a calculation is chosen", () => {
    mount(groupedView, { rows: groupedRows })
    expect(host.querySelector("[data-footer]")).toBeNull()
  })

  it("draws a footer under each group once a calculation is chosen", () => {
    mount({ ...groupedView, calcs: { qty: "sum" } }, { rows: groupedRows })
    expect(host.querySelectorAll("[data-footer]")).toHaveLength(3)
  })
})

describe("a database just made", () => {
  const title = () => host.querySelector<HTMLInputElement>("input[placeholder='Untitled database']")

  it("puts the caret in its title once", () => {
    markFresh("db")
    mount(tableView, { rows: [] })
    expect(document.activeElement).toBe(title())
    expect(isFresh("db")).toBe(false)
  })

  it("leaves the title alone when the view is read only", () => {
    markFresh("db")
    mount(tableView, { rows: [], editable: false })
    expect(document.activeElement).not.toBe(title())
    clearFresh("db")
  })

  it("does not take the focus from a field outside the note", () => {
    const outside = document.body.appendChild(document.createElement("input"))
    outside.focus()
    markFresh("db")
    mount(tableView, { rows: [] })
    expect(document.activeElement).toBe(outside)
    outside.remove()
  })
})

describe("groups and new rows", () => {
  it("adds a row to a group with the group's value and starts editing", async () => {
    mount(groupedView, { rows: groupedRows })
    act(() => host.querySelector<HTMLButtonElement>('[data-group-key="opt:o2"] button[aria-label="Add a row to this group"]')!.click())
    await settle()

    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "POST", body: { afterRowId: null, cells: { st: { t: "select", v: "o2" } } } })
    expect(titleInput()).not.toBeNull()
  })

  it("collapses and expands every group from the group menu", () => {
    mount(groupedView, { rows: groupedRows })
    pointer(host.querySelector('[data-group-key="opt:o1"] button[aria-label="Group options"]')!, "pointerdown")
    choose("Collapse all groups")
    expect(rowIds()).toEqual([])
    pointer(host.querySelector('[data-group-key="opt:o1"] button[aria-label="Group options"]')!, "pointerdown")
    choose("Expand all groups")
    expect(rowIds()).toHaveLength(4)
  })

  it("adds a row at the end from the New line and starts editing it", async () => {
    mount(tableView)
    act(() => host.querySelector<HTMLButtonElement>("[data-new-row] button")!.click())
    await settle()

    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "POST", body: { afterRowId: null, beforeRowId: null, viewId: "v1" } })
    expect(titleInput()).not.toBeNull()
  })

  it("keeps what is typed while the new row is on its way and starts its title with it", async () => {
    mount(tableView)
    act(() => button("New").click())
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    expect(document.activeElement).toBe(grid)
    for (const letter of ["S", "n", "o", "w"]) key(grid, letter)
    expect(titleInput()).toBeNull()
    await settle()
    expect(titleInput()?.value).toBe("Snow")
  })

  it("throws away what was typed for a row that was not made", async () => {
    mount(tableView)
    fetchMock.mockImplementation(() => Promise.resolve(new Response("{}", { status: 500 })))
    act(() => button("New").click())
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    key(grid, "S")
    await settle()
    expect(titleInput()).toBeNull()
    // The grid is back to its own keys: a letter on an active title cell starts that cell's edit.
    act(() => host.querySelector<HTMLElement>('[data-row-id="r1"] [data-column-id="title"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })))
    key(grid, "Q")
    expect(titleInput()?.value).toBe("Q")
  })

  it("adds a row from the New button in the tools", async () => {
    mount(tableView)
    act(() => button("New").click())
    await settle()
    expect(writes()).toHaveLength(1)
    expect(writes()[0].url).toMatch(/\/databases\/db\/rows$/)
  })

  it("draws no group controls in a read only table", () => {
    mount(groupedView, { rows: groupedRows, editable: false })
    expect(host.querySelector('[aria-label="Add a row to this group"]')).toBeNull()
    expect(host.querySelector('[aria-label="Group options"]')).toBeNull()
  })
})
