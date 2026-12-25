// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, createRef, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"
import { saveBeforeLeaving } from "@/lib/leaving"
import { NoteScrollerContext } from "@/lib/scroller-context"
import { useToastStore } from "@/stores/toast"
import { typeInto } from "@/test/type-into"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { resetHistoryForTests } from "../history"
import { STAMP } from "../layout/view-test-support"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"

// These tests make many edits on a full table. They can take over 5 s when every worker is busy.
vi.setConfig({ testTimeout: 15_000 })

const properties = [
  { id: "title", name: "Name", type: "title" },
  { id: "note", name: "Note", type: "text" },
  { id: "pages", name: "Pages", type: "number" },
  { id: "due", name: "Due", type: "date" },
  { id: "genre", name: "Genre", type: "select", config: { options: [{ id: "hist", name: "History" }, { id: "sci", name: "Science" }] } },
  { id: "tags", name: "Tags", type: "multi", config: { options: [{ id: "a", name: "Alpha" }, { id: "b", name: "Beta" }] } },
  { id: "done", name: "Done", type: "check" },
]
const databaseWith = (view: Record<string, unknown>) =>
  ({
    id: "db",
    title: "Books",
    placement: "inline",
    hostNoteId: "host",
    isLive: true,
    properties,
    views: [{ id: "v1", name: "All", layout: "table", order: "a", ...view }],
    createdAt: STAMP,
    updatedAt: STAMP,
  }) as DatabaseDto

const dto = (n: number, values: DatabaseRowDto["values"]): DatabaseRowDto => ({
  noteId: `r${String(n)}`,
  title: `Row ${String(n)}`,
  emoji: null,
  createdAt: STAMP,
  modifiedAt: null,
  updatedAt: STAMP,
  sortKey: `00000${String(n)}`,
  values,
  held: false,
})
const rows = () => [
  dto(1, { note: { t: "text", v: "one" }, genre: { t: "select", v: "hist" }, tags: { t: "multi", v: ["a", "b"] } }),
  dto(2, { note: { t: "text", v: "two" }, genre: { t: "select", v: "sci" }, tags: { t: "multi", v: ["a"] } }),
]

interface Batch {
  writes: { noteId: string; set?: Record<string, unknown>; clear?: string[]; expect?: Record<string, unknown> }[]
}

let root: Root | null = null
let client: QueryClient
let host: HTMLElement
let fetchMock: ReturnType<typeof vi.fn>
let held: DatabaseRowDto[]

beforeEach(() => {
  useI18nStore.setState({
    language: "en",
    bundle: {
      NotesEditor: {
        DatabaseViews: "Views",
        DatabaseViewTable: "Table",
        DatabaseBulkEdit: "Edit property",
        DatabaseBulkMixed: "Mixed values",
        DatabaseBulkMisfit: "Does not fit",
        DatabaseBulkEdited_other: "Edited {count} rows",
        DatabaseBulkEdited_one: "Edited {count} row",
        DatabaseBulkCollapsed_one: "{count} row left out",
        DatabaseBulkCollapsed_other: "{count} rows left out",
      },
      Common: { Undo: "Undo" },
    },
  })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  document.body.appendChild(host)
  held = rows()
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === "POST" && String(url).endsWith("/cells/batch")) {
      const body = JSON.parse(String(init.body)) as Batch
      const previous: { noteId: string; propertyId: string; value: unknown }[] = []
      const changed = body.writes.map((write) => {
        const at = held.findIndex((row) => row.noteId === write.noteId)
        for (const propertyId of [...Object.keys(write.set ?? {}), ...(write.clear ?? [])]) previous.push({ noteId: write.noteId, propertyId, value: held[at].values[propertyId] ?? null })
        const values = { ...held[at].values, ...(write.set as DatabaseRowDto["values"]) }
        for (const id of write.clear ?? []) delete values[id]
        held[at] = { ...held[at], values }
        return held[at]
      })
      return Promise.resolve(new Response(JSON.stringify({ rows: changed, created: [], previous, skipped: [] }), { status: 200, headers: { "Content-Type": "application/json" } }))
    }
    return Promise.resolve(new Response(null, { status: 204 }))
  })
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  client.clear()
  resetRowsCacheForTests()
  resetHistoryForTests()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  useI18nStore.setState({ bundle: {} })
  useToastStore.setState({ toasts: [] })
  for (const child of [...document.body.children]) child.remove()
})

function mount(view: Record<string, unknown> = {}, scroller = createRef<HTMLElement>()) {
  client.setQueryData(databaseKey("db"), databaseWith(view))
  client.setQueryData(databaseRowsKey("db"), held.map(rowFromDto))
  root = createRoot(host)
  act(() =>
    root!.render(
      <StrictMode>
        <NoteScrollerContext value={scroller.current ? scroller : null}>
          <QueryClientProvider client={client}>
            <DatabaseView databaseId="db" editable />
          </QueryClientProvider>
        </NoteScrollerContext>
      </StrictMode>,
    ),
  )
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)))
const batches = () =>
  (fetchMock.mock.calls as [string, RequestInit | undefined][]).filter(([url]) => String(url).endsWith("/cells/batch")).map(([, init]) => JSON.parse(String(init!.body)) as Batch)
const toasts = () => useToastStore.getState().toasts.map((toast) => toast.title)
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const editor = () => document.querySelector<HTMLElement>("[data-database-editor]")
const field = () => editor()!.querySelector<HTMLTextAreaElement>("textarea")!
const option = (name: string) => [...editor()!.querySelectorAll<HTMLElement>('[role="option"]')].find((each) => each.textContent!.startsWith(name))!

function tick(...ids: string[]) {
  for (const id of ids) act(() => host.querySelector<HTMLElement>(`[data-row-gutter="${id}"] [role="checkbox"]`)!.click())
}

function openMenu(bar: Element = host.querySelector("[data-selection-bar]")!) {
  const trigger = [...bar.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === "Edit property")!
  act(() => {
    trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, ctrlKey: false }))
  })
}

async function edit(name: string) {
  openMenu()
  act(() => items().find((each) => each.textContent === name)!.click())
  await settle()
}

function type(text: string) {
  const element = field()
  act(() => {
    typeInto(element, text)
  })
}

async function press(target: Element, key: string) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })
  await settle()
}

describe("leaving the page with the editor open", () => {
  it("writes the text typed so far to every ticked row, once", async () => {
    mount()
    tick("r1", "r2")
    await edit("Note")
    type("both")

    act(() => saveBeforeLeaving())
    act(() => root!.unmount())
    root = null
    await settle()

    expect(batches().map(({ writes }) => writes.map(({ noteId, set }) => [noteId, set]))).toEqual([
      [
        ["r1", { note: { t: "text", v: "both" } }],
        ["r2", { note: { t: "text", v: "both" } }],
      ],
    ])
  })
})

describe("ticked rows in a collapsed group", () => {
  it("are left out of the edit, and the toast says how many", async () => {
    held = [dto(1, {}), dto(2, { genre: { t: "select", v: "sci" } })]
    mount({ group: { propertyId: "genre" } })
    tick("r1", "r2")
    const toggle = [...host.querySelectorAll<HTMLButtonElement>('[data-database-table] button[aria-expanded="true"]')].find((each) => each.closest('[role="row"]')?.textContent?.includes("Science"))!
    act(() => toggle.click())
    await edit("Done")
    expect(batches()[0].writes).toEqual([{ noteId: "r1", set: { done: { t: "check", v: true } } }])
    expect(toasts()).toEqual(["Edited 1 row. 1 row left out"])
  })

  it("are not duplicated either, and Ctrl+D says so", async () => {
    held = [dto(1, {}), dto(2, { genre: { t: "select", v: "sci" } })]
    mount({ group: { propertyId: "genre" } })
    tick("r1", "r2")
    const toggle = [...host.querySelectorAll<HTMLButtonElement>('[data-database-table] button[aria-expanded="true"]')].find((each) => each.closest('[role="row"]')?.textContent?.includes("Science"))!
    act(() => toggle.click())
    act(() => {
      host.querySelector('[data-row-gutter="r1"] [role="checkbox"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "d", ctrlKey: true, bubbles: true, cancelable: true }))
    })
    expect(toasts()).toContain("1 row left out")
  })
})

describe("Delete with rows ticked", () => {
  const press = (on: Element) => act(() => void on.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true })))
  const sent = (path: string) =>
    (fetchMock.mock.calls as [string, RequestInit | undefined][]).filter(([url]) => String(url).endsWith(path)).map(([, init]) => JSON.parse(String(init?.body)) as unknown)

  const cellWrites = () => (fetchMock.mock.calls as [string, RequestInit | undefined][]).map(([url]) => String(url)).filter((url) => /\/cells(\/batch)?$/.test(url))

  it("moves them to the Trash from a checkbox", async () => {
    mount()
    tick("r1", "r2")
    press(host.querySelector('[data-row-gutter="r1"] [role="checkbox"]')!)
    await settle()
    expect(sent("/rows/trash")).toEqual([{ noteIds: ["r1", "r2"] }])
  })

  it("says that it is running when it takes long, until it is done", async () => {
    mount()
    let answer: (response: Response) => void = () => undefined
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)))
    tick("r1", "r2")
    press(host.querySelector('[data-row-gutter="r1"] [role="checkbox"]')!)
    expect(toasts()).toEqual([])
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)))
    expect(toasts()).toEqual(["MovingManyFormat"])
    answer(new Response(null, { status: 500 }))
    await act(() => vi.waitFor(() => expect(toasts()).toEqual(["MutationErrorTitle"])))
  })

  it("does nothing from an open menu", async () => {
    mount()
    tick("r1", "r2")
    openMenu()
    press(items()[0])
    await settle()
    expect(sent("/rows/trash")).toEqual([])
  })

  it("does not clear the active cell when the key is held", async () => {
    mount()
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    act(() => grid.focus())
    act(() => void grid.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })))
    act(() => void grid.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })))
    tick("r2")
    press(grid)
    act(() => void grid.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", repeat: true, bubbles: true, cancelable: true })))
    await settle()
    expect(cellWrites()).toEqual([])
  })

  it("leaves the active cell alone", async () => {
    mount()
    const grid = host.querySelector<HTMLElement>('[role="grid"]')!
    act(() => grid.focus())
    act(() => void grid.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })))
    act(() => void grid.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })))
    tick("r2")
    press(grid)
    await settle()
    expect(sent("/rows/trash")).toEqual([{ noteIds: ["r2"] }])
    expect(cellWrites()).toEqual([])
  })
})

describe("the property list", () => {
  it("draws an icon for each type", () => {
    mount()
    tick("r1")
    openMenu()
    expect(items().length).toBe(6)
    expect(items().every((each) => each.querySelector("svg") !== null)).toBe(true)
  })
})

describe("picking a property", () => {
  it("opens its editor only after the menu has closed", async () => {
    mount()
    tick("r1", "r2")
    openMenu()
    act(() => items().find((each) => each.textContent === "Note")!.click())
    expect(editor()).toBeNull()
    await settle()
    expect(editor()).not.toBeNull()
    expect(document.activeElement).toBe(field())
  })
})

describe("a typed property", () => {
  it("opens an empty field that says the values are mixed, and writes every row on Enter", async () => {
    mount()
    tick("r1", "r2")
    await edit("Note")
    expect(field().value).toBe("")
    expect(field().placeholder).toBe("Mixed values")
    type("same")
    await press(field(), "Enter")
    expect(batches()[0].writes).toEqual([
      { noteId: "r1", set: { note: { t: "text", v: "same" } } },
      { noteId: "r2", set: { note: { t: "text", v: "same" } } },
    ])
    expect(editor()).toBeNull()
  })

  it("writes nothing on Escape, or when nothing was typed", async () => {
    mount()
    tick("r1", "r2")
    await edit("Note")
    type("dropped")
    await press(field(), "Escape")
    expect(editor()).toBeNull()
    await edit("Note")
    await press(field(), "Enter")
    expect(batches()).toHaveLength(0)
  })

  it("clears every row with Delete on the untouched mixed field", async () => {
    mount()
    tick("r1", "r2")
    await edit("Note")
    await press(field(), "Delete")
    expect(batches()[0].writes).toEqual([
      { noteId: "r1", clear: ["note"] },
      { noteId: "r2", clear: ["note"] },
    ])
  })

  it("keeps the editor and the text when the value does not fit", async () => {
    mount()
    tick("r1", "r2")
    await edit("Pages")
    type("many")
    await press(field(), "Enter")
    expect(field().value).toBe("many")
    expect(field().getAttribute("aria-invalid")).toBe("true")
    expect(editor()!.textContent).toContain("Does not fit")
    expect(batches()).toHaveLength(0)
  })

  it("drops a picked date on Escape", async () => {
    mount()
    tick("r1", "r2")
    await edit("Due")
    act(() => editor()!.querySelector<HTMLElement>('[data-day$="-15"]')!.click())
    await press(editor()!.querySelector("input")!, "Escape")
    expect(editor()).toBeNull()
    expect(batches()).toHaveLength(0)
  })

  it("uses the calendar for a date", async () => {
    mount()
    tick("r1", "r2")
    await edit("Due")
    const day = editor()!.querySelector<HTMLElement>('[data-day$="-15"]')!
    act(() => day.click())
    await settle()
    expect(batches()).toHaveLength(0)
    await press(editor()!.querySelector("input")!, "Enter")
    expect(batches()).toHaveLength(1)
    expect(batches()[0].writes.map((write) => write.noteId)).toEqual(["r1", "r2"])
    expect(batches()[0].writes[0].set?.due).toEqual({ t: "date", v: { start: day.dataset.day } })
  })
})

describe("undo of a bulk edit", () => {
  it("writes back the old value of each row", async () => {
    mount()
    tick("r1", "r2")
    await edit("Note")
    type("both")
    await press(field(), "Enter")

    await act(async () => {
      host.querySelector('[role="grid"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }))
    })
    await settle()

    const text = (v: string) => ({ t: "text", v })
    expect(batches().at(-1)!.writes).toEqual([
      { noteId: "r1", set: { note: text("one") }, expect: { note: text("both") } },
      { noteId: "r2", set: { note: text("two") }, expect: { note: text("both") } },
    ])
  })
})

describe("an option property", () => {
  it("lists pills with a search, and writes the pick to every row", async () => {
    mount()
    tick("r1", "r2")
    await edit("Genre")
    expect(editor()!.querySelector("input")).not.toBeNull()
    act(() => option("Science").click())
    await settle()
    expect(batches()[0].writes).toEqual([
      { noteId: "r1", set: { genre: { t: "select", v: "sci" } } },
      { noteId: "r2", set: { genre: { t: "select", v: "sci" } } },
    ])
    expect(editor()).toBeNull()
  })

  it("marks a multi-select option only some rows hold, and stays open while picking", async () => {
    mount()
    tick("r1", "r2")
    await edit("Tags")
    expect(option("Alpha").getAttribute("aria-selected")).toBe("true")
    expect(option("Beta").querySelector("[data-mixed]")).not.toBeNull()
    act(() => option("Beta").click())
    await settle()
    expect(batches()[0].writes).toEqual([{ noteId: "r2", set: { tags: { t: "multi", v: ["a", "b"] } } }])
    expect(option("Beta").getAttribute("aria-selected")).toBe("true")
    act(() => option("Alpha").click())
    await settle()
    expect(batches()[1].writes).toEqual([
      { noteId: "r1", set: { tags: { t: "multi", v: ["b"] } } },
      { noteId: "r2", set: { tags: { t: "multi", v: ["b"] } } },
    ])
  })
})

describe("the selection bar", () => {
  it("is drawn over the column names once the table is scrolled past", () => {
    const scroller = createRef<HTMLElement>()
    scroller.current = document.body.appendChild(document.createElement("div"))
    let top = 100
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return new DOMRect(0, this.hasAttribute("data-database-table") ? top : 0, 600, 400)
    })
    mount({}, scroller)
    tick("r1")
    const bars = () => host.querySelectorAll("[data-selection-bar]").length
    expect(bars()).toBe(1)
    top = -200
    act(() => {
      scroller.current!.dispatchEvent(new Event("scroll"))
    })
    expect(bars()).toBe(2)
    expect(host.querySelector("[data-database-table] [data-selection-bar]")).not.toBeNull()
    expect(host.querySelectorAll('[data-selection-bar] [role="status"]')).toHaveLength(1)
  })
})
