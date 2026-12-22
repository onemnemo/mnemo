// @vitest-environment jsdom

/** The field editors of text, number and link cells, under StrictMode: how they open, what they write, where focus goes. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { saveBeforeLeaving } from "@/lib/leaving"
import { useI18nStore } from "@/i18n/store"
import { useToastStore } from "@/stores/toast"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { resetHistoryForTests } from "../history"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"

const external = vi.hoisted(() => ({ open: vi.fn() }))
vi.mock("@/lib/external", () => ({ openExternally: external.open }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const EN = {
  DatabaseRowUntitled: "Untitled",
  DatabaseRowTitle: "Row name",
  DatabaseRowOpen: "Open",
  DatabaseViews: "Views",
  DatabaseViewTable: "Table",
  DatabaseCellEdit: "Edit cell",
  DatabaseCellCleared: "Cell cleared",
}

const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const properties = [
  { id: "title", name: "Name", type: "title" },
  { id: "qty", name: "Pages", type: "number" },
  { id: "note", name: "Note", type: "text" },
  { id: "site", name: "Site", type: "url" },
  { id: "mail", name: "Mail", type: "email" },
  { id: "done", name: "Done", type: "check" },
]

let databaseDto: DatabaseDto = {
  id: "db",
  title: "Reading list",
  placement: "inline",
  hostNoteId: "host",
  isLive: true,
  properties,
  views: [{ id: "v1", name: "All", layout: "table", order: "a" }],
  createdAt: STAMP,
  updatedAt: STAMP,
}
const plainDto = databaseDto

const rowDtos = (): DatabaseRowDto[] => [
  {
    noteId: "r1",
    title: "Dune",
    emoji: null,
    createdAt: STAMP,
    modifiedAt: null,
    updatedAt: STAMP,
    sortKey: "000001",
    values: { qty: { t: "number", v: 412 }, note: { t: "text", v: "Sand" }, site: { t: "url", v: "example.com" }, mail: { t: "email", v: "javascript:alert(1)" } },
    held: false,
  },
  { noteId: "r2", title: "Emma", emoji: null, createdAt: STAMP, modifiedAt: null, updatedAt: STAMP, sortKey: "000002", values: {}, held: false },
]

let root: Root | null = null
let client: QueryClient
let host: HTMLElement
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: EN, Common: { Undo: "Undo" } } })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  document.body.appendChild(host)
  // A cell write answers with the row as the host would store it.
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const match = /\/rows\/(r\d)\/cells$/.exec(String(url))
    if (match && init?.method === "PUT") {
      const dto = rowDtos().find((row) => row.noteId === match[1])!
      const body = JSON.parse(String(init.body)) as { set?: Record<string, unknown>; clear?: string[] }
      const values: Record<string, unknown> = { ...dto.values, ...body.set }
      for (const id of body.clear ?? []) delete values[id]
      const previous = [...Object.keys(body.set ?? {}), ...(body.clear ?? [])]
        .map((id) => ({ noteId: dto.noteId, propertyId: id, value: dto.values?.[id] ?? null }))
      return Promise.resolve(new Response(JSON.stringify({ ...dto, values, previous }), { status: 200, headers: { "Content-Type": "application/json" } }))
    }
    if (String(url).endsWith("/cells/batch") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { writes: { noteId: string; set?: Record<string, unknown>; clear?: string[] }[] }
      const rows = body.writes.map((write) => {
        const dto = rowDtos().find((row) => row.noteId === write.noteId)!
        const values: Record<string, unknown> = { ...dto.values, ...write.set }
        for (const id of write.clear ?? []) delete values[id]
        return { ...dto, values }
      })
      return Promise.resolve(new Response(JSON.stringify({ rows, created: [], previous: [], skipped: [] }), { status: 200, headers: { "Content-Type": "application/json" } }))
    }
    return Promise.resolve(new Response(null, { status: 204 }))
  })
  vi.stubGlobal("fetch", fetchMock)
  external.open.mockClear()
  databaseDto = plainDto
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  host.remove()
  client.clear()
  resetRowsCacheForTests()
  resetHistoryForTests()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  useI18nStore.setState({ bundle: {} })
  useToastStore.setState({ toasts: [] })
  for (const child of [...document.body.children]) child.remove()
})

function mount(onParentKey?: (event: React.KeyboardEvent) => void) {
  client.setQueryData(databaseKey("db"), databaseDto)
  client.setQueryData(databaseRowsKey("db"), rowDtos().map(rowFromDto))
  root = createRoot(host)
  act(() =>
    root!.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <div onKeyDown={onParentKey}>
            <DatabaseView databaseId="db" editable />
          </div>
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
}

const grid = () => host.querySelector<HTMLElement>('[role="grid"]')!
const cell = (rowId: string, columnId: string) => host.querySelector<HTMLElement>(`[data-row-id="${rowId}"] [data-column-id="${columnId}"]`)!
const field = () => document.querySelector<HTMLTextAreaElement>("[data-database-editor] textarea")
const activeAt = () =>
  [...host.querySelectorAll<HTMLElement>("[data-active]")].map((el) => `${el.closest<HTMLElement>("[data-row-id]")?.dataset.rowId}/${el.dataset.columnId}`)

function press(key: string, init: KeyboardEventInit = {}, target: Element = document.activeElement ?? grid()) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

function activate(rowId: string, columnId: string) {
  act(() => {
    cell(rowId, columnId).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }))
    grid().focus()
  })
}

function click(target: Element) {
  act(() => {
    target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }))
    grid().focus()
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1 }))
  })
}

function type(input: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

const settle = async () => {
  for (let round = 0; round < 3; round++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

const batchWrites = () =>
  (fetchMock.mock.calls as [string, RequestInit | undefined][])
    .filter(([url, init]) => init?.method === "POST" && String(url).endsWith("/cells/batch"))
    .flatMap(([, init]) => (JSON.parse(String(init!.body)) as { writes: { noteId: string; set?: unknown; clear?: string[] }[] }).writes)
const cellWrites = () =>
  (fetchMock.mock.calls as [string, RequestInit | undefined][])
    .filter(([url, init]) => init?.method === "PUT" && String(url).endsWith("/cells"))
    .map(([url, init]) => ({ row: /\/rows\/(r\d)\//.exec(url)![1], body: JSON.parse(String(init!.body)) as unknown }))

describe("field editors", () => {
  it("opens on a typed character, writes the number on Return and gives focus back to the grid", async () => {
    mount()
    activate("r2", "qty")
    press("7")
    expect(field()?.value).toBe("7")
    expect(document.activeElement).toBe(field())
    type(field()!, "1,250.5")
    press("Enter", {}, field()!)
    await settle()

    expect(field()).toBeNull()
    expect(document.activeElement).toBe(grid())
    expect(activeAt()).toEqual(["r2/qty"])
    expect(cellWrites()).toEqual([{ row: "r2", body: { set: { qty: { t: "number", v: 1250.5 } } } }])
  })

  it("opens on Return with the stored value and keeps the edit on Escape", async () => {
    mount()
    activate("r1", "note")
    press("Enter")
    expect(field()?.value).toBe("Sand")
    type(field()!, "Sand and spice")
    press("Escape", {}, field()!)
    await settle()

    expect(field()).toBeNull()
    expect(document.activeElement).toBe(grid())
    expect(cellWrites()).toEqual([{ row: "r1", body: { set: { note: { t: "text", v: "Sand and spice" } } } }])
    expect(cell("r1", "note").textContent).toBe("Sand and spice")
  })

  it("writes what is typed in a cell or a title when another view is opened", async () => {
    databaseDto = { ...plainDto, views: [...plainDto.views, { id: "v2", name: "Second", layout: "table", order: "z" }] }
    mount()
    const tabs = () => [...host.querySelectorAll<HTMLElement>("[role='tab']")]
    activate("r2", "qty")
    press("7")
    act(() => tabs()[1].click())
    await settle()
    expect(tabs()[1].getAttribute("aria-selected")).toBe("true")
    expect(cellWrites()).toEqual([{ row: "r2", body: { set: { qty: { t: "number", v: 7 } } } }])

    activate("r2", "title")
    press("Enter")
    type(document.activeElement as HTMLInputElement, "Persuasion")
    act(() => tabs()[0].click())
    await settle()
    const titles = (fetchMock.mock.calls as [string, RequestInit | undefined][]).filter(([url]) => String(url).endsWith("/notes/r2/title"))
    expect(titles.map(([, init]) => JSON.parse(String(init!.body)) as unknown)).toMatchObject([{ title: "Persuasion" }])
    localStorage.clear()
  })

  it("writes nothing when the value did not change", async () => {
    mount()
    activate("r1", "note")
    press("Enter")
    press("Enter", {}, field()!)
    await settle()
    expect(cellWrites()).toEqual([])
  })

  it("shows a number without the digits arithmetic adds, and leaves the stored one when it is only looked at", async () => {
    mount()
    const [first, second] = rowDtos()
    act(() => client.setQueryData(databaseRowsKey("db"), [{ ...first, values: { qty: { t: "number", v: -31.80000000000001 } } }, second].map(rowFromDto)))
    await settle()
    expect(cell("r1", "qty").textContent).toBe("-31.8")
    activate("r1", "qty")
    press("Enter")
    expect(field()?.value).toBe("-31.8")
    press("Enter", {}, field()!)
    await settle()
    expect(cellWrites()).toEqual([])
  })

  it("goes to the cell below on Return, so a column can be filled in, and stays on the last row", async () => {
    mount()
    activate("r1", "qty")
    press("5")
    press("Enter", {}, field()!)
    expect(field()).toBeNull()
    expect(activeAt()).toEqual(["r2/qty"])
    press("6")
    press("Enter", {}, field()!)
    await settle()

    expect(activeAt()).toEqual(["r2/qty"])
    expect(document.activeElement).toBe(grid())
    expect(cellWrites()).toEqual([
      { row: "r1", body: { set: { qty: { t: "number", v: 5 } } } },
      { row: "r2", body: { set: { qty: { t: "number", v: 6 } } } },
    ])
  })

  it("commits and moves one cell on Tab", async () => {
    mount()
    activate("r1", "qty")
    press("Enter")
    type(field()!, "500")
    press("Tab", {}, field()!)
    await settle()

    expect(activeAt()).toEqual(["r1/note"])
    expect(cellWrites()).toEqual([{ row: "r1", body: { set: { qty: { t: "number", v: 500 } } } }])
  })

  it("writes to the cell it opened on when a press on another cell closes it", async () => {
    mount()
    activate("r1", "note")
    press("Enter")
    type(field()!, "Spice")
    act(() => {
      cell("r2", "note").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }))
      cell("r2", "note").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }))
    })
    await settle()

    expect(field()).toBeNull()
    expect(activeAt()).toEqual(["r2/note"])
    expect(cellWrites()).toEqual([{ row: "r1", body: { set: { note: { t: "text", v: "Spice" } } } }])
  })

  it("writes nothing for text that is not a number, and clears a field left empty", async () => {
    mount()
    activate("r1", "qty")
    press("Enter")
    type(field()!, "many")
    press("Enter", {}, field()!)
    activate("r1", "note")
    press("Enter")
    type(field()!, "")
    press("Enter", {}, field()!)
    await settle()

    expect(cellWrites()).toEqual([{ row: "r1", body: { clear: ["note"] } }])
  })

  it("keeps the editor's keys from the note around the table", async () => {
    const parent = vi.fn()
    mount(parent)
    activate("r1", "note")
    press("x")
    press("Enter", {}, field()!)
    await settle()
    expect(parent).not.toHaveBeenCalled()
  })

  it("only makes a text or number cell active on a click", () => {
    mount()
    click(cell("r1", "qty"))
    expect(activeAt()).toEqual(["r1/qty"])
    expect(field()).toBeNull()
  })

  it("opens on a double-click", () => {
    mount()
    act(() => cell("r1", "note").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })))
    expect(field()?.value).toBe("Sand")
  })
})

describe("title", () => {
  it("edits the title on a single click", () => {
    mount()
    click(cell("r1", "title").querySelector("[data-title-text]")!)
    const input = host.querySelector<HTMLInputElement>('[data-row-id="r1"] input')
    expect(input?.value).toBe("Dune")
    expect(document.activeElement).toBe(input)
  })
})

describe("leaving the page with an editor open", () => {
  it("writes the title typed so far", async () => {
    mount()
    click(cell("r1", "title").querySelector("[data-title-text]")!)
    type(host.querySelector<HTMLInputElement>('[data-row-id="r1"] input')!, "Dune Messiah")
    act(() => saveBeforeLeaving())
    await settle()

    const renamed = (fetchMock.mock.calls as [string, RequestInit | undefined][]).filter(([, init]) => String(init?.body).includes("Dune Messiah"))
    expect(renamed).toHaveLength(1)
  })

  it("writes the cell typed so far, once", async () => {
    mount()
    activate("r2", "qty")
    press("7")
    act(() => saveBeforeLeaving())
    act(() => root!.unmount())
    root = null
    await settle()

    expect(cellWrites()).toEqual([{ row: "r2", body: { set: { qty: { t: "number", v: 7 } } } }])
  })
})

describe("links", () => {
  it("opens a link cell's text on a click and edits it from the keyboard", () => {
    mount()
    click(cell("r1", "site").querySelector("[data-cell-link]")!)
    expect(external.open).toHaveBeenCalledWith("https://example.com")
    expect(field()).toBeNull()
    press("Enter", { shiftKey: true })
    expect(external.open).toHaveBeenCalledTimes(2)
    press("Enter")
    expect(field()?.value).toBe("example.com")
  })

  it("draws text that is not a safe link as plain text that does not open", () => {
    mount()
    expect(cell("r1", "mail").querySelector("[data-cell-link]")).toBeNull()
    click(cell("r1", "mail"))
    press("Enter", { shiftKey: true })
    expect(external.open).not.toHaveBeenCalled()
  })
})

describe("keys on an active cell", () => {
  it("opens a cell on F2 with its value, the title too", () => {
    mount()
    activate("r1", "note")
    press("F2")
    expect(field()?.value).toBe("Sand")
    press("Escape", {}, field()!)
    activate("r1", "title")
    press("F2")
    expect(host.querySelector<HTMLInputElement>('[data-row-id="r1"] input')?.value).toBe("Dune")
  })

  it("keeps letters and Ctrl+Z typed in the field from the note", async () => {
    const parent = vi.fn()
    mount(parent)
    activate("r1", "note")
    press("Enter")
    press("q", {}, field()!)
    press("z", { ctrlKey: true }, field()!)
    press("ArrowLeft", {}, field()!)
    expect(parent).not.toHaveBeenCalled()
    press("Enter", {}, field()!)
    await settle()
  })

  it("opens a field with its value selected when an input method starts, so the text replaces it", async () => {
    mount()
    activate("r1", "qty")
    press("Process", { keyCode: 229 } as KeyboardEventInit)
    const input = field()!
    expect(input.value).toBe("412")
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 3])
    press("Escape", {}, input)
    await settle()
    expect(cellWrites()).toEqual([])
  })

  it("clears a cell on Delete with a toast whose Undo puts it back", async () => {
    mount()
    activate("r1", "note")
    press("Delete")
    await settle()
    expect(cellWrites()).toEqual([{ row: "r1", body: { clear: ["note"] } }])
    const toast = useToastStore.getState().toasts.at(-1)!
    expect(toast.title).toBe("Cell cleared")
    act(() => toast.primary!.onClick())
    await settle()
    expect(batchWrites()).toMatchObject([{ noteId: "r1", set: { note: { t: "text", v: "Sand" } }, expect: { note: null } }])
  })

  it("toggles a checkbox on Space and on a click, and undoes the last write on Ctrl+Z", async () => {
    mount()
    activate("r2", "done")
    press(" ")
    await settle()
    click(cell("r1", "done").querySelector('[role="checkbox"]')!)
    await settle()
    press("z", { ctrlKey: true })
    await settle()
    expect(cellWrites()).toEqual([
      { row: "r2", body: { set: { done: { t: "check", v: true } } } },
      { row: "r1", body: { set: { done: { t: "check", v: true } } } },
    ])
    expect(batchWrites()).toMatchObject([{ noteId: "r1", clear: ["done"] }])
    expect(activeAt()).toEqual(["r1/done"])
  })

  it("toggles a checkbox once while the key is held", async () => {
    mount()
    activate("r2", "done")
    press(" ")
    await settle()
    expect(press(" ", { repeat: true }).defaultPrevented).toBe(true)
    await settle()
    expect(cellWrites()).toEqual([{ row: "r2", body: { set: { done: { t: "check", v: true } } } }])
  })

  it("closes the clear toast when Ctrl+Z undoes the clear", async () => {
    mount()
    activate("r1", "note")
    press("Delete")
    await settle()
    expect(useToastStore.getState().toasts).toHaveLength(1)
    press("z", { ctrlKey: true })
    await settle()
    expect(useToastStore.getState().toasts).toHaveLength(0)
    expect(batchWrites()).toMatchObject([{ noteId: "r1", set: { note: { t: "text", v: "Sand" } } }])
  })

  it("keeps Ctrl+Z from the note when there is nothing to undo", () => {
    const parent = vi.fn()
    mount(parent)
    activate("r1", "note")
    press("z", { ctrlKey: true })
    expect(parent).not.toHaveBeenCalled()
  })

  it("opens a field on a character typed with AltGr", () => {
    mount()
    activate("r2", "note")
    press("@", { ctrlKey: true, altKey: true })
    expect(field()?.value).toBe("@")
  })

  it("leaves a value this build cannot read as it is", async () => {
    mount()
    const rows = rowDtos().map((row) => (row.noteId === "r2" ? { ...row, values: { note: { t: "vector", v: [1, 2] } } } : row))
    act(() => client.setQueryData(databaseRowsKey("db"), rows.map(rowFromDto)))
    await settle()
    activate("r2", "note")
    press("a")
    press("Enter", {}, field()!)
    await settle()
    expect(cellWrites()).toEqual([])
  })
})

describe("rows while editing", () => {
  it("holds the edited row in place until the editor closes, then sorts it", async () => {
    databaseDto = { ...plainDto, views: [{ id: "v1", name: "All", layout: "table", order: "a", sorts: [{ id: "s1", propertyId: "qty", direction: "asc" }] }] }
    mount()
    const order = () => [...host.querySelectorAll<HTMLElement>("[data-row-id]")].map((row) => row.dataset.rowId)
    expect(order()).toEqual(["r1", "r2"])
    activate("r2", "qty")
    press("5")
    // A write that lands while the field is open, as from another window, does not move the rows.
    act(() =>
      client.setQueryData(databaseRowsKey("db"), [
        rowFromDto(rowDtos()[0]),
        rowFromDto({ ...rowDtos()[1], values: { qty: { t: "number", v: 5 } } }),
      ]),
    )
    expect(order()).toEqual(["r1", "r2"])
    press("Enter", {}, field()!)
    await settle()
    expect(order()).toEqual(["r2", "r1"])
  })
})
