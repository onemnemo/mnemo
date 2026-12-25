// @vitest-environment jsdom

/** Paste past the last row, copy, cut and Ctrl+D on selected rows, and undo of many cells. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"
import { useToastStore } from "@/stores/toast"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { entriesForTests, resetHistoryForTests } from "../history"
import { STAMP } from "../layout/view-test-support"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"

// Many edits on a full table. These can take more than 5 s when every worker is busy.
vi.setConfig({ testTimeout: 15_000 })

const properties = [
  { id: "title", name: "Name", type: "title" },
  { id: "genre", name: "Genre", type: "select", config: { options: [{ id: "hist", name: "History" }, { id: "sci", name: "Science" }] } },
  { id: "st", name: "Status", type: "status", config: { options: [{ id: "todo", name: "Not started", group: "todo" }, { id: "done", name: "Done", group: "done" }] } },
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

const dto = (n: number): DatabaseRowDto => ({
  noteId: `r${String(n)}`,
  title: `Row ${String(n)}`,
  emoji: null,
  createdAt: STAMP,
  modifiedAt: null,
  updatedAt: STAMP,
  sortKey: `00000${String(n)}`,
  values: { genre: { t: "select", v: "hist" }, st: { t: "status", v: "done" } },
  held: false,
})
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })

interface Batch {
  writes: { noteId: string; title?: string; set?: Record<string, unknown>; clear?: string[]; expect?: Record<string, unknown> }[]
  newRows?: { rows: { title?: string; set?: Record<string, unknown>; clear?: string[] }[] }
  guarded?: boolean
}

let root: Root | null = null
let client: QueryClient
let host: HTMLElement
let fetchMock: ReturnType<typeof vi.fn>
let made = 0
let held: DatabaseRowDto[]
/** Answers a batch like the host does when it changes too many rows to send back. */
let answerWithoutRows: boolean

/** Applies a batch to the held rows. `previous` holds the values from before the write. */
function applyBatch(body: Batch) {
  const previous: { noteId: string; propertyId: string; value: unknown }[] = []
  const changed = body.writes.map((write) => {
    const row = held.find((each) => each.noteId === write.noteId)!
    if (write.title !== undefined) previous.push({ noteId: row.noteId, propertyId: "title", value: row.title })
    const values: Record<string, unknown> = { ...row.values, ...write.set }
    for (const propertyId of [...Object.keys(write.set ?? {}), ...(write.clear ?? [])]) previous.push({ noteId: row.noteId, propertyId, value: row.values[propertyId] ?? null })
    for (const propertyId of write.clear ?? []) delete values[propertyId]
    return { ...row, title: write.title ?? row.title, values: values as DatabaseRowDto["values"] }
  })
  const created = (body.newRows?.rows ?? []).map((row, index) => ({ ...dto(index + 3), title: row.title ?? "", values: (row.set ?? {}) as DatabaseRowDto["values"] }))
  held = [...held.map((row) => changed.find((each) => each.noteId === row.noteId) ?? row), ...created]
  return { rows: [...changed, ...created], created: created.map((row) => row.noteId), previous, skipped: [] }
}

beforeEach(() => {
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: { DatabaseViews: "Views", DatabaseViewTable: "Table", DatabaseRangeCut_other: "Cut {count} cells", DatabaseRowsDuplicating: "Duplicating {count} rows", DatabaseRangeCleared_other: "Cleared {count} cells" }, Common: { Undo: "Undo" } } })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  document.body.appendChild(host)
  made = 0
  held = [dto(1), dto(2)]
  answerWithoutRows = false
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const target = String(url)
    if (init?.method === "POST" && target.endsWith("/cells/batch")) {
      const answer = applyBatch(JSON.parse(String(init.body)) as Batch)
      return Promise.resolve(json(answerWithoutRows ? { ...answer, rows: [], refetch: true } : answer))
    }
    if (init?.method === "POST" && target.endsWith("/rows/trash")) {
      const { noteIds } = JSON.parse(String(init.body)) as { noteIds: string[] }
      held = held.filter((row) => !noteIds.includes(row.noteId))
      return Promise.resolve(json({ action: { batchId: "b1", entries: noteIds.map((id) => ({ id: `e-${id}`, itemId: id })), skippedCount: 0 }, skipped: [] }))
    }
    if (!init?.method && target.endsWith("/databases/db")) return Promise.resolve(json(databaseWith({})))
    if (!init?.method && target.endsWith("/databases/db/rows")) return Promise.resolve(json(held))
    if (init?.method === "POST" && target.endsWith("/duplicate")) {
      made++
      return Promise.resolve(json({ ...dto(10 + made), sortKey: `9${String(made)}` }))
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
  useI18nStore.setState({ bundle: {} })
  useToastStore.setState({ toasts: [] })
  for (const child of [...document.body.children]) child.remove()
})

function mount(view: Record<string, unknown> = {}) {
  client.setQueryData(databaseKey("db"), databaseWith(view))
  client.setQueryData(databaseRowsKey("db"), held.map(rowFromDto))
  root = createRoot(host)
  act(() =>
    root!.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <DatabaseView databaseId="db" editable />
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
}

const grid = () => host.querySelector<HTMLElement>('[role="grid"]')!
const cell = (rowId: string, columnId: string) => host.querySelector<HTMLElement>(`[data-row-id="${rowId}"] [data-column-id="${columnId}"]`)!
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
const calls = (suffix: string) => (fetchMock.mock.calls as [string, RequestInit | undefined][]).filter(([url]) => String(url).endsWith(suffix))
const batches = () => calls("/cells/batch").map(([, init]) => JSON.parse(String(init!.body)) as Batch)

function down(rowId: string, columnId: string) {
  act(() => {
    cell(rowId, columnId).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }))
    grid().focus()
  })
}

function tick(rowId: string) {
  const box = host.querySelector<HTMLElement>(`[data-row-gutter="${rowId}"] [role="checkbox"]`)!
  act(() => {
    box.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }))
    box.focus()
    box.click()
  })
  return box
}

function key(target: Element, name: string) {
  const event = new KeyboardEvent("keydown", { key: name, ctrlKey: true, bubbles: true, cancelable: true })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

function clipboard(type: "copy" | "cut" | "paste", target: Element, text = "") {
  const data = new Map<string, string>()
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { clipboardData: { getData: (format: string) => (format === "text/plain" ? text : ""), setData: (format: string, value: string) => data.set(format, value) } })
  act(() => {
    target.dispatchEvent(event)
  })
  return { event, data }
}

describe("pasting past the last row", () => {
  it("gives the new rows the view's filter value", async () => {
    mount({ filters: [{ id: "f1", propertyId: "genre", condition: "is", value: ["hist"] }] })
    down("r2", "title")
    clipboard("paste", grid(), "Two\r\nThree")
    await settle()
    expect(batches()[0].newRows?.rows).toEqual([{ title: "Three", set: { genre: { t: "select", v: "hist" } } }])
  })

  it("gives them the group of the last shown row, and a pasted value wins", async () => {
    mount({ group: { propertyId: "st" }, filters: [{ id: "f1", propertyId: "genre", condition: "is", value: ["hist"] }] })
    down("r2", "title")
    clipboard("paste", grid(), "Two\t\r\nThree\tScience")
    await settle()
    expect(batches()[0].newRows?.rows).toEqual([{ title: "Three", set: { genre: { t: "select", v: "sci" }, st: { t: "status", v: "done" } } }])
  })

  it("selects the pasted block, new rows included, and keeps the active cell at its top", async () => {
    mount()
    down("r2", "title")
    clipboard("paste", grid(), "Two\r\nThree")
    await settle()
    await settle()
    expect(host.querySelector('[data-row-gutter="r2"][data-in-range]')).not.toBeNull()
    expect(host.querySelector('[data-row-gutter="r3"][data-in-range]')).not.toBeNull()
    expect(host.querySelector('[data-row-gutter="r1"][data-in-range]')).toBeNull()
    expect(cell("r2", "title").hasAttribute("data-active")).toBe(true)
  })
})

describe("ticked rows", () => {
  it("are what Ctrl+C copies, in the order shown, over the active cell", () => {
    mount()
    down("r1", "genre")
    tick("r2")
    const box = tick("r1")
    const { event, data } = clipboard("copy", box)
    expect(event.defaultPrevented).toBe(true)
    expect(data.get("text/plain")).toBe("Row 1\tHistory\tDone\r\nRow 2\tHistory\tDone")
  })

  it("are copied from the grid and from the body too", () => {
    mount()
    tick("r2")
    expect(clipboard("copy", grid()).data.get("text/plain")).toBe("Row 2\tHistory\tDone")
    expect(clipboard("copy", document.body).data.get("text/plain")).toBe("Row 2\tHistory\tDone")
  })

  it("give way to text marked in the view", () => {
    mount()
    const box = tick("r2")
    const text = host.querySelector("[data-database-state]")!.appendChild(document.createElement("span"))
    text.textContent = "marked"
    window.getSelection()!.selectAllChildren(text)
    expect(clipboard("copy", box).event.defaultPrevented).toBe(false)
    window.getSelection()!.removeAllRanges()
  })

  it.each(["button", "p"])("are not copied after a click on a %s outside the view", (tag) => {
    mount()
    tick("r2")
    const other = document.body.appendChild(document.createElement(tag))
    act(() => {
      other.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }))
    })
    expect(clipboard("copy", document.body).event.defaultPrevented).toBe(false)
  })

  it("are cleared by a cut that keeps the titles", async () => {
    mount()
    const box = tick("r2")
    clipboard("cut", box)
    await settle()
    expect(batches()[0].writes).toEqual([{ noteId: "r2", clear: ["genre", "st"] }])
    expect(entriesForTests("db").undo.map((entry) => entry.label)).toEqual(["Cut"])
    expect(useToastStore.getState().toasts.map((each) => each.title)).toEqual(["Cut 2 cells"])
  })

  it("are each duplicated by Ctrl+D, as one history entry", async () => {
    mount()
    tick("r1")
    const box = tick("r2")
    expect(key(box, "d").defaultPrevented).toBe(true)
    await settle()
    await settle()
    expect(calls("/duplicate").map(([url]) => url.split("/").at(-2))).toEqual(["r1", "r2"])
    expect(entriesForTests("db").undo).toHaveLength(1)
  })

  it("show progress when duplicating is slow", async () => {
    mount()
    tick("r1")
    const box = tick("r2")
    let release = () => {}
    const answer = fetchMock.getMockImplementation() as (...args: unknown[]) => Promise<Response>
    fetchMock.mockImplementationOnce((...args: unknown[]) => new Promise((resolve) => (release = () => resolve(answer(...args)))))
    vi.useFakeTimers()
    try {
      key(box, "d")
      await act(() => vi.advanceTimersByTimeAsync(600))
      expect(useToastStore.getState().toasts.map(({ type, title }) => ({ type, title }))).toEqual([{ type: "progress", title: "Duplicating 2 rows" }])
      release()
      await act(() => vi.advanceTimersByTimeAsync(50))
      expect(useToastStore.getState().toasts).toHaveLength(0)
      expect(calls("/duplicate")).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("are each duplicated from the selection bar", async () => {
    mount()
    tick("r1")
    tick("r2")
    act(() => [...host.querySelectorAll<HTMLButtonElement>("[data-selection-bar] button")].find((el) => el.textContent === "DatabaseRowDuplicate")!.click())
    await settle()
    await settle()
    expect(calls("/duplicate").map(([url]) => url.split("/").at(-2))).toEqual(["r1", "r2"])
    expect(entriesForTests("db").undo).toHaveLength(1)
  })
})

describe("Ctrl+D on one cell", () => {
  it("duplicates its row", async () => {
    mount()
    down("r2", "genre")
    expect(key(grid(), "d").defaultPrevented).toBe(true)
    await settle()
    expect(calls("/duplicate").map(([url]) => url.split("/").at(-2))).toEqual(["r2"])
  })
})

describe("edit toasts", () => {
  it("replace each other instead of stacking", async () => {
    mount()
    for (const name of ["One", "Won"]) {
      down("r1", "title")
      clipboard("paste", grid(), name)
      await settle()
    }
    expect(useToastStore.getState().toasts).toHaveLength(1)
  })
})

describe("undoing an edit of many cells", () => {
  const science = { t: "select", v: "sci" }
  const history = { t: "select", v: "hist" }
  const done = { t: "status", v: "done" }
  const guarded = () => batches().filter((batch) => batch.guarded).map((batch) => batch.writes)
  const trashed = () => calls("/rows/trash").map(([, init]) => JSON.parse(String(init!.body)) as { noteIds: string[]; expect: Record<string, { title: string }> })

  async function undo() {
    key(grid(), "z")
    for (let round = 0; round < 6; round++) await settle()
  }

  async function pastePastTheEnd() {
    mount()
    down("r2", "title")
    clipboard("paste", grid(), "Two\tScience\r\nThree\tHistory")
    await settle()
    await undo()
  }

  it.each([false, true])("restores pasted cells and titles and trashes the new rows with refetch %s", async (refetch) => {
    answerWithoutRows = refetch
    await pastePastTheEnd()
    expect(guarded()).toEqual([[{ noteId: "r2", set: { genre: history }, title: "Row 2", expect: { genre: science, title: "Two" } }]])
    expect(trashed().map((body) => body.noteIds)).toEqual([["r3"]])
    expect(trashed()[0].expect.r3.title).toBe("Three")
  })

  it("writes cut values back", async () => {
    mount()
    clipboard("cut", tick("r2"))
    await settle()
    await undo()
    expect(guarded()).toEqual([[{ noteId: "r2", set: { genre: history, st: done }, expect: { genre: null, st: null } }]])
  })

  it("restores the values a fill replaced", async () => {
    held = [dto(1), { ...dto(2), values: { genre: { t: "select", v: "sci" }, st: { t: "status", v: "done" } } }]
    mount()
    down("r1", "genre")
    act(() => {
      cell("r2", "genre").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, shiftKey: true }))
    })
    key(grid(), "d")
    await settle()
    await undo()
    expect(guarded()).toEqual([[{ noteId: "r2", set: { genre: science }, expect: { genre: history } }]])
  })
})
