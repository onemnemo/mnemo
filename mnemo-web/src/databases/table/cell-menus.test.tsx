// @vitest-environment jsdom

/** The option menu of table cells, under StrictMode, against mocked routes. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"
import { useToastStore } from "@/stores/toast"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const EN = {
  DatabaseRowUntitled: "Untitled",
  DatabaseOptionSearch: "Search for an option",
  DatabaseOptionCreate: "Create",
  DatabaseOptionEdit: "Edit option",
  DatabaseOptionDeleted: "Option deleted",
  DatabaseOptionName: "Option name",
}

const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const properties = [
  { id: "title", name: "Name", type: "title" },
  {
    id: "kind",
    name: "Kind",
    type: "select",
    config: {
      options: [
        { id: "o1", name: "Novel", color: "blue" },
        { id: "o2", name: "Essay", color: "green" },
        { id: "o3", name: "Old", deleted: true },
      ],
    },
  },
  {
    id: "tags",
    name: "Tags",
    type: "multi",
    config: { options: [{ id: "t1", name: "Classic" }, { id: "t2", name: "Sci-fi" }, { id: "t3", name: "Gone", deleted: true }] },
  },
  {
    id: "state",
    name: "Status",
    type: "status",
    config: {
      options: [
        { id: "s1", name: "Not started", group: "todo" },
        { id: "s2", name: "Reading", group: "doing" },
        { id: "s3", name: "Read", group: "done" },
      ],
    },
  },
]

const databaseDto = (): DatabaseDto => ({
  id: "db",
  title: "Reading list",
  placement: "inline",
  hostNoteId: "host",
  isLive: true,
  properties: structuredClone(properties),
  views: [{ id: "v1", name: "All", layout: "table", order: "a" }],
  createdAt: STAMP,
  updatedAt: STAMP,
})

const rowDtos = (): DatabaseRowDto[] => [
  {
    noteId: "r1",
    title: "Dune",
    emoji: null,
    createdAt: STAMP,
    modifiedAt: null,
    updatedAt: STAMP,
    sortKey: "000001",
    values: { kind: { t: "select", v: "o1" }, tags: { t: "multi", v: ["t1"] } },
    held: false,
  },
  { noteId: "r2", title: "Emma", emoji: null, createdAt: STAMP, modifiedAt: null, updatedAt: STAMP, sortKey: "000002", values: {}, held: false },
]

let root: Root | null = null
let client: QueryClient
let host: HTMLElement
let fetchMock: ReturnType<typeof vi.fn>
let schema: DatabaseDto

const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }))

beforeEach(() => {
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: EN, Common: { Undo: "Undo", Delete: "Delete" } } })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  document.body.appendChild(host)
  schema = databaseDto()
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const path = String(url)
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    const cells = /\/rows\/(r\d)\/cells$/.exec(path)
    if (cells && init?.method === "PUT") {
      const dto = rowDtos().find((row) => row.noteId === cells[1])!
      return json({ ...dto, values: { ...dto.values, ...(body.set as object) } })
    }
    const added = /\/properties\/(\w+)\/options$/.exec(path)
    if (added && init?.method === "POST") {
      schema = structuredClone(schema)
      const property = schema.properties.find((candidate) => (candidate as { id: string }).id === added[1]) as { config: { options: unknown[] } }
      const id = property.config.options.some((option) => (option as { id: string }).id === "new") ? "new2" : "new"
      property.config.options.push({ id, name: body.name, color: body.color })
      schema = { ...schema, updatedAt: "2026-12-05T09:00:00.0000000+00:00" }
      return json(schema)
    }
    const edited = /\/properties\/(\w+)\/options\/(\w+)$/.exec(path)
    if (edited && init?.method === "PUT") {
      schema = structuredClone(schema)
      const property = schema.properties.find((candidate) => (candidate as { id: string }).id === edited[1]) as { config: { options: { id: string }[] } }
      const option = property.config.options.find((candidate) => candidate.id === edited[2])!
      Object.assign(option, body.set)
      schema = { ...schema, updatedAt: `2026-12-05T09:0${String(fetchMock.mock.calls.length % 10)}:00.0000000+00:00` }
      return json(schema)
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
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  useI18nStore.setState({ bundle: {} })
  useToastStore.setState({ toasts: [] })
  for (const child of [...document.body.children]) child.remove()
})

function mount() {
  client.setQueryData(databaseKey("db"), schema)
  client.setQueryData(databaseRowsKey("db"), rowDtos().map(rowFromDto))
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
const panel = () => document.querySelector<HTMLElement>("[data-database-editor]")
const search = () => panel()?.querySelector<HTMLInputElement>("input") ?? null
const options = () => [...(panel()?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])].map((el) => el.textContent)

function press(key: string, init: KeyboardEventInit = {}, target: Element = document.activeElement ?? grid()) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }))
  })
}

function click(target: Element) {
  act(() => {
    target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }))
    if (host.contains(target)) grid().focus()
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1 }))
  })
}

function type(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

const settle = async () => {
  for (let round = 0; round < 4; round++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

const cellWrites = () =>
  (fetchMock.mock.calls as [string, RequestInit | undefined][])
    .filter(([url, init]) => init?.method === "PUT" && String(url).endsWith("/cells"))
    .map(([url, init]) => ({ row: /\/rows\/(r\d)\//.exec(url)![1], body: JSON.parse(String(init!.body)) as unknown }))

describe("option menu", () => {
  it("opens on a click, lists live options only and searches as you type", () => {
    mount()
    click(cell("r2", "kind"))
    expect(document.activeElement).toBe(search())
    expect(options()).toEqual(["Novel", "Essay"])
    type(search()!, "ess")
    expect(options()).toEqual(["Essay", "Createess"])
  })

  it("sets a select on Return, closes and gives focus back to the grid", async () => {
    mount()
    click(cell("r2", "kind"))
    press("ArrowDown", {}, search()!)
    press("Enter", {}, search()!)
    await settle()
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(grid())
    expect(cellWrites()).toEqual([{ row: "r2", body: { set: { kind: { t: "select", v: "o2" } } } }])
  })

  it("takes the chosen select option off when it is picked again", async () => {
    mount()
    click(cell("r1", "kind"))
    press("Enter", {}, search()!)
    await settle()
    expect(cellWrites()).toEqual([{ row: "r1", body: { clear: ["kind"] } }])
  })

  it("opens with a typed letter in the search", () => {
    mount()
    act(() => {
      cell("r2", "kind").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }))
      grid().focus()
    })
    press("n")
    expect(search()?.value).toBe("n")
    expect(options()).toEqual(["Novel", "Createn"])
  })

  it("toggles multi options and stays open with the search emptied", async () => {
    mount()
    click(cell("r1", "tags"))
    type(search()!, "sci")
    press("Enter", {}, search()!)
    await settle()
    expect(panel()).not.toBeNull()
    expect(search()?.value).toBe("")
    expect(cellWrites()).toEqual([{ row: "r1", body: { set: { tags: { t: "multi", v: ["t1", "t2"] } } } }])
  })

  it("creates an option with the next colour and picks it", async () => {
    mount()
    click(cell("r2", "kind"))
    type(search()!, "Poem")
    press("Enter", {}, search()!)
    await settle()
    const added = (fetchMock.mock.calls as [string, RequestInit | undefined][]).find(([url, init]) => init?.method === "POST" && url.endsWith("/options"))
    expect(JSON.parse(String(added![1]!.body))).toEqual({ name: "Poem", color: "teal", group: null, afterOptionId: "o2" })
    expect(cellWrites()).toEqual([{ row: "r2", body: { set: { kind: { t: "select", v: "new" } } } }])
  })

  it("deletes an option from its menu with an Undo toast", async () => {
    mount()
    click(cell("r2", "kind"))
    const more = panel()!.querySelector<HTMLElement>('button[aria-label="Edit option"]')!
    act(() => {
      more.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }))
    })
    expect(panel()).not.toBeNull()
    const remove = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === "Delete")!
    act(() => remove.click())
    expect(panel()).not.toBeNull()
    await settle()
    expect(panel()).not.toBeNull()
    const edits = (fetchMock.mock.calls as [string, RequestInit | undefined][]).filter(([url, init]) => init?.method === "PUT" && String(url).includes("/options/"))
    expect(edits.map(([url, init]) => [String(url).split("/options/")[1], JSON.parse(String(init!.body)) as unknown])).toEqual([["o1", { set: { deleted: true } }]])
    const toast = useToastStore.getState().toasts.at(-1)!
    expect(toast.title).toBe("Option deleted")
    act(() => toast.primary!.onClick())
    await settle()
    expect(JSON.parse(String((fetchMock.mock.calls.at(-1) as [string, RequestInit])[1].body))).toEqual({ set: { deleted: false } })
    expect(options()).toEqual(["Novel", "Essay"])
  })

  it("tells two creates made before the first answers apart", async () => {
    mount()
    click(cell("r1", "tags"))
    type(search()!, "Poem")
    press("Enter", {}, search()!)
    type(search()!, "Play")
    press("Enter", {}, search()!)
    await settle()
    expect(cellWrites().at(-1)).toEqual({ row: "r1", body: { set: { tags: { t: "multi", v: ["t1", "new", "new2"] } } } })
  })

  it("takes off the last chip shown on Backspace and keeps a deleted option for its Undo", async () => {
    mount()
    act(() => client.setQueryData(databaseRowsKey("db"), [rowFromDto({ ...rowDtos()[0], values: { tags: { t: "multi", v: ["t2", "t1", "t3"] } } }), rowFromDto(rowDtos()[1])]))
    await settle()
    click(cell("r1", "tags"))
    press("Backspace", {}, search()!)
    await settle()
    expect(cellWrites()).toEqual([{ row: "r1", body: { set: { tags: { t: "multi", v: ["t2", "t3"] } } } }])
  })

  it("opens the highlighted option's menu on ArrowRight and keeps a rename when the menu closes", async () => {
    mount()
    click(cell("r2", "kind"))
    press("ArrowRight", {}, search()!)
    await settle()
    const name = document.querySelector<HTMLInputElement>('input[aria-label="Option name"]')!
    expect(name.value).toBe("Novel")
    type(name, "Novella")
    press("Escape", {}, name)
    await settle()
    expect(document.querySelector('input[aria-label="Option name"]')).toBeNull()
    const edits = (fetchMock.mock.calls as [string, RequestInit | undefined][]).filter(([url, init]) => init?.method === "PUT" && String(url).includes("/options/"))
    expect(edits.map(([url, init]) => [String(url).split("/options/")[1], JSON.parse(String(init!.body)) as unknown])).toEqual([["o1", { set: { name: "Novella" } }]])
  })

  it("draws a deleted option as nothing in the cell", () => {
    mount()
    act(() =>
      client.setQueryData(databaseRowsKey("db"), [
        rowFromDto({ ...rowDtos()[1], values: { kind: { t: "select", v: "o3" } } }),
        rowFromDto(rowDtos()[0]),
      ]),
    )
    expect(cell("r2", "kind").textContent).toBe("")
  })

  it("groups status options under their headings and has no create", () => {
    mount()
    click(cell("r2", "state"))
    type(search()!, "Blocked")
    expect(options()).toEqual([])
    type(search()!, "")
    expect(options()).toEqual(["Not started", "Reading", "Read"])
  })
})

describe("after a title edit", () => {
  it("does not write the last title to a row whose menu closes", async () => {
    mount()
    click(cell("r1", "title").querySelector("[data-title-text]")!)
    const input = host.querySelector<HTMLInputElement>('[data-row-id="r1"] input')!
    type(input, "Dune Messiah")
    press("Enter", {}, input)
    await settle()
    click(cell("r2", "kind"))
    press("Escape", {}, search()!)
    await settle()
    const titles = (fetchMock.mock.calls as [string, RequestInit | undefined][]).filter(([url]) => String(url).includes("/title"))
    expect(titles.map(([url]) => String(url))).toEqual([expect.stringContaining("/notes/r1/title")])
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(grid())
  })
})
