// @vitest-environment jsdom

/** The filter and sort bar, the toolbar, search, the rest of the settings list and the empty state, under StrictMode. */

import { readFileSync } from "node:fs"
import path from "node:path"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { DialogHost } from "@/components/shell/DialogHost"
import { getTopLayer } from "@/components/shell/top-layer"
import { useI18nStore } from "@/i18n/store"
import { useDialogStore } from "@/stores/dialog"
import { useToastStore } from "@/stores/toast"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"

// jsdom gives no file URL for the shared bundle helper, so the English file is read from the working folder.
const EN_BUNDLE = JSON.parse(readFileSync(path.resolve("../Mnemo.Infrastructure/Languages/en.json"), "utf8")) as Record<string, Record<string, string>>

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true


const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const LATER = "2026-12-05T09:00:00.0000000+00:00"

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
  { id: "when", name: "Started", type: "date" },
  { id: "ok", name: "Owned", type: "check" },
  { id: "site", name: "Site", type: "url" },
  { id: "old", name: "Old shelf", type: "text", deleted: true },
]

function databaseDto(views: unknown[]): DatabaseDto {
  return {
    id: "db",
    title: "Reading list",
    placement: "inline",
    hostNoteId: "host",
    isLive: true,
    properties,
    views,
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

const rows = [rowDto(1, { qty: { t: "number", v: 4 } }), rowDto(2, { qty: { t: "number", v: 9 } }), rowDto(3)]
const plainView = { id: "v1", name: "All", layout: "table", order: "a" }
const sorts = [
  { id: "s1", propertyId: "title", direction: "asc" },
  { id: "s2", propertyId: "qty", direction: "desc" },
]
const pagesOver4 = { id: "f1", propertyId: "qty", condition: "gt", value: 4 }
const barView = { ...plainView, sorts, filters: [pagesOver4] }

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
  useToastStore.setState({ toasts: [] })
  useI18nStore.setState({ language: "en", bundle: EN_BUNDLE })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  document.body.appendChild(host)
})

afterEach(() => {
  localStorage.clear()
  act(() => root?.unmount())
  root = null
  host.remove()
  client.clear()
  resetRowsCacheForTests()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useI18nStore.setState({ bundle: {} })
  useDialogStore.setState({ queue: [] })
  // The dialog layer is made once and kept, so it stays in the page.
  for (const child of [...document.body.children]) if (child !== getTopLayer()) child.remove()
  getTopLayer().replaceChildren()
})

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })

/** Every write answers with `answer`, or with the cached database later stamped, which carries the optimistic change as the host would. */
function mount(views: unknown[], options: { editable?: boolean; answer?: (call: Call) => DatabaseDto | null; rows?: DatabaseRowDto[]; delayMs?: number; barClosed?: boolean } = {}) {
  const dto = databaseDto(views)
  client.setQueryData(databaseKey("db"), dto)
  client.setQueryData(databaseRowsKey("db"), (options.rows ?? rows).map(rowFromDto))
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET"
    if (method === "GET") return Promise.resolve(json(rows))
    const call: Call = { url: String(url), method, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined }
    const body = json(options.answer?.(call) ?? { ...(client.getQueryData<DatabaseDto>(databaseKey("db")) ?? dto), updatedAt: LATER })
    return options.delayMs === undefined ? Promise.resolve(body) : new Promise<Response>((resolve) => setTimeout(() => resolve(body), options.delayMs))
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
  // The bar starts closed, and most of these tests are about what is in it.
  const opener = host.querySelector<HTMLElement>("button[data-active][aria-expanded='false']")
  if (opener && !options.barClosed) click(opener)
}

const writes = (): Call[] =>
  (fetchMock.mock.calls as [string, RequestInit | undefined][])
    .filter(([, init]) => (init?.method ?? "GET") !== "GET")
    .map(([url, init]) => ({
      url: String(url),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    }))

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))
const settle = async () => {
  for (let round = 0; round < 3; round++) await wait(0)
}

const pointer = (target: Element, type: string, init: PointerEventInit = {}) =>
  act(() => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...init }))
  })
const key = (target: Element, name: string) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }))
  })
function type(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)!
const allByLabel = (label: string) => [...document.querySelectorAll<HTMLElement>(`[aria-label="${label}"]`)]
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.textContent?.trim() === label)!
const item = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("[role^='menuitem']")].find((el) => el.textContent?.trim() === label)!
const choose = (label: string) => act(() => item(label).click())
const openMenu = (trigger: Element) => pointer(trigger, "pointerdown")
const pill = (id: string) => host.querySelector<HTMLElement>(`[data-pill="${id}"]`)
const pillText = (id: string) => pill(id)?.textContent
const click = (element: Element | null) => act(() => (element as HTMLElement).click())
const rowIds = () => [...host.querySelectorAll<HTMLElement>("[data-row-id]")].map((row) => row.dataset.rowId)
const sortRows = () => [...document.querySelectorAll<HTMLElement>("[data-sort-id]")].map((row) => row.dataset.sortId)

describe("the bar", () => {
  it("lists the sorts in one pill, then a pill per filter, then Filter", () => {
    mount([barView])

    const bar = host.querySelector("[data-database-bar]")!
    expect([...bar.querySelectorAll("[data-pill]")].map((el) => el.textContent)).toEqual(["NamePages", "Pages greater than 4"])
    expect(bar.lastElementChild?.textContent).toBe("Add filter")
  })

  it("shows a single sort with its direction", () => {
    mount([{ ...plainView, sorts: [{ id: "s1", propertyId: "qty", direction: "desc" }] }])
    expect(pill("sort")!.querySelector("svg")!.getAttribute("class")).toContain("lucide-arrow-down")
    expect(pill("f1")).toBeNull()
  })

  it("is not there while the view has no filter or sort", () => {
    mount([plainView])
    expect(host.querySelector("[data-database-bar]")).toBeNull()
  })

  it("starts closed, with only the buttons marked", () => {
    mount([{ ...plainView, filters: [pagesOver4] }], { barClosed: true })
    expect(host.querySelector("[data-database-bar]")).toBeNull()
    expect(byLabel("Filter")!.hasAttribute("data-active")).toBe(true)
    expect(byLabel("Sort")!.hasAttribute("data-active")).toBe(false)
    expect(rowIds()).toHaveLength(1)
  })

  it("shows the direction of every sort", () => {
    mount([{ ...plainView, sorts }])
    const arrows = [...pill("sort")!.querySelectorAll("[data-direction]")].map((el) => `${el.getAttribute("data-direction")!} ${el.textContent!}`)
    expect(arrows).toEqual(sorts.map((sort) => `${sort.direction} ${sort.propertyId === "title" ? "Name" : "Pages"}`))
  })

  it("has no filter, sort or search button in a database with no pages", () => {
    mount([plainView], { rows: [] })
    for (const label of ["Filter", "Sort", "Search"]) expect(byLabel(label)).toBeNull()
    expect(byLabel("View settings")).not.toBeNull()
    expect(button("New")).toBeDefined()
  })

  it("shows a filter on a deleted or unknown property as a grey pill that can be removed", async () => {
    mount([
      {
        ...plainView,
        filters: [
          { id: "f9", propertyId: "old", condition: "contains", value: "x" },
          { id: "f8", propertyId: "gone", condition: "is", value: "y" },
        ],
      },
    ])

    expect(pill("f9")?.hasAttribute("data-inactive")).toBe(true)
    expect(pillText("f9")).toBe("Property unavailable")
    expect(pill("f8")?.hasAttribute("data-inactive")).toBe(true)

    click(pill("f9"))
    click(button("Remove filter"))
    expect(pill("f9")).toBeNull()
    expect(pill("f8")).not.toBeNull()
    await settle()
    expect(writes()).toHaveLength(1)
    expect(writes()[0].method).toBe("DELETE")
    expect(writes()[0].url).toMatch(/\/views\/v1\/filters\/f9$/)
  })

  it("greys a filter the engine skips for want of a value", () => {
    mount([{ ...plainView, filters: [{ id: "f3", propertyId: "qty", condition: "gt" }] }])
    expect(pill("f3")?.hasAttribute("data-inactive")).toBe(true)
    expect(pillText("f3")).toBe("Pages greater than")
  })
})

describe("a filter popover", () => {
  it("changes the condition and writes it", async () => {
    mount([barView])
    click(pill("f1"))
    expect(byLabel("Condition").textContent).toBe("Greater than")

    openMenu(byLabel("Condition"))
    choose("Less than")
    await settle()
    expect(pillText("f1")).toBe("Pages less than 4")

    await settle()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { condition: "lt" } } })
    expect(writes()[0].url).toMatch(/\/views\/v1\/filters\/f1$/)
  })

  it("drops a value that does not fit the new condition", async () => {
    mount([barView])
    click(pill("f1"))
    openMenu(byLabel("Condition"))
    choose("Is empty")

    await settle()
    expect(byLabel("Value")).toBeNull()
    await settle()
    expect(writes()[0]).toMatchObject({ body: { set: { condition: "is_empty" }, clear: ["value"] } })
  })

  it("writes a typed number once, 300 ms after the last key", async () => {
    mount([barView])
    click(pill("f1"))
    const field = byLabel("Value") as HTMLInputElement
    expect(field.value).toBe("4")

    type(field, "1")
    type(field, "12")
    await wait(100)
    expect(writes()).toHaveLength(0)

    await wait(300)
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { value: 12 } } })
  })

  it("opens and reads a number the way the German table does", async () => {
    useI18nStore.setState({ language: "de", bundle: EN_BUNDLE })
    mount([{ ...barView, filters: [{ ...pagesOver4, value: 1.234 }] }])
    expect(pill("f1")!.textContent).toContain("1,234")
    click(pill("f1"))
    const field = byLabel("Value") as HTMLInputElement
    expect(field.value).toBe("1,234")

    // The same text means the same number.
    type(field, "1,2345")
    type(field, "1,234")
    await wait(400)
    expect(writes()[0]).toMatchObject({ body: { set: { value: 1.234 } } })

    type(byLabel("Value") as HTMLInputElement, "1.234,5")
    await wait(400)
    expect(writes()[1]).toMatchObject({ body: { set: { value: 1234.5 } } })
  })

  it("writes a pending value when the popover closes", async () => {
    mount([barView])
    click(pill("f1"))
    type(byLabel("Value") as HTMLInputElement, "7")
    expect(writes()).toHaveLength(0)

    key(byLabel("Value"), "Escape")
    await settle()
    expect(document.querySelector("[role='dialog']")).toBeNull()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ body: { set: { value: 7 } } })
  })

  it("writes text and clears an emptied field", async () => {
    mount([{ ...plainView, filters: [{ id: "f4", propertyId: "site", condition: "contains", value: "ex" }] }])
    click(pill("f4"))
    type(byLabel("Value") as HTMLInputElement, "")
    await wait(350)

    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ body: { clear: ["value"] } })
  })

  it("lists the live options with their ticks and writes the ids", async () => {
    mount([{ ...plainView, filters: [{ id: "f2", propertyId: "st", condition: "is", value: ["o1"] }] }])
    expect(pillText("f2")).toBe("Status is Reading")

    click(pill("f2"))
    expect(byLabel("Reading").getAttribute("data-state")).toBe("checked")
    expect(byLabel("Done").getAttribute("data-state")).toBe("unchecked")
    click(byLabel("Done"))
    await settle()
    expect(pillText("f2")).toBe("Status is Reading, Done")

    await settle()
    expect(writes()[0]).toMatchObject({ body: { set: { value: ["o1", "o2"] } } })
  })

  it("shows each option as its coloured pill", () => {
    mount([{ ...plainView, filters: [{ id: "f2", propertyId: "st", condition: "is", value: ["o1"] }] }])
    click(pill("f2"))
    const row = document.querySelector<HTMLElement>('[data-option-id="o1"]')!
    expect(row.querySelector('span[class*="rounded-"]')?.textContent).toBe("Reading")
  })

  it("takes a day typed as YYYY-MM-DD and ignores a half typed one", async () => {
    mount([{ ...plainView, filters: [{ id: "f5", propertyId: "when", condition: "before" }] }])
    click(pill("f5"))
    const field = byLabel("Date") as HTMLInputElement

    type(field, "2026-12")
    await wait(350)
    expect(writes()).toHaveLength(0)

    type(field, "2026-12-05")
    await wait(350)
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ body: { set: { value: { start: "2026-12-05" } } } })
  })

  it("takes two days for between", async () => {
    mount([{ ...plainView, filters: [{ id: "f5", propertyId: "when", condition: "between" }] }])
    click(pill("f5"))

    type(byLabel("Start date") as HTMLInputElement, "2026-12-01")
    type(byLabel("End date") as HTMLInputElement, "2026-12-31")
    await wait(350)
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ body: { set: { value: { start: "2026-12-01", end: "2026-12-31" } } } })
  })

  it("flips a checkbox filter between checked and not checked", async () => {
    mount([{ ...plainView, filters: [{ id: "f6", propertyId: "ok", condition: "is", value: true }] }])
    expect(pillText("f6")).toBe("Owned is Checked")
    click(pill("f6"))
    click([...document.querySelectorAll<HTMLElement>("[role='radio']")].find((el) => el.textContent === "Unchecked")!)

    await settle()
    expect(pillText("f6")).toBe("Owned is Unchecked")
    await settle()
    expect(writes()[0]).toMatchObject({ body: { set: { value: false } } })
  })

  it("deletes the filter, and does not write a value typed just before", async () => {
    mount([barView])
    click(pill("f1"))
    type(byLabel("Value") as HTMLInputElement, "9")
    click(byLabel("Remove filter"))
    await wait(350)

    expect(pill("f1")).toBeNull()
    expect(writes()).toHaveLength(1)
    expect(writes()[0].method).toBe("DELETE")
  })
})

describe("the sort popover", () => {
  it("lists each sort with its property and direction, and removes one", async () => {
    mount([barView])
    click(pill("sort"))

    expect(sortRows()).toEqual(["s1", "s2"])
    expect(allByLabel("Sort by").map((el) => el.textContent)).toEqual(["Name", "Pages"])
    expect(allByLabel("Sort direction").map((el) => el.textContent)).toEqual(["Ascending", "Descending"])

    click(allByLabel("Remove sort")[0])
    await settle()
    expect(sortRows()).toEqual(["s2"])
    await settle()
    expect(writes()[0].method).toBe("DELETE")
    expect(writes()[0].url).toMatch(/\/views\/v1\/sorts\/s1$/)
  })

  it("adds a sort on a property that is not sorted yet", async () => {
    mount([barView])
    click(pill("sort"))
    openMenu(button("Add sort"))
    expect([...document.querySelectorAll("[role^='menuitem']")].map((el) => el.textContent?.trim())).toEqual(["Status", "Started", "Owned", "Site"])
    choose("Started")

    await settle()
    expect(writes()[0]).toMatchObject({ method: "POST", body: { propertyId: "when", direction: "asc" } })
    expect(writes()[0].url).toMatch(/\/views\/v1\/sorts$/)
  })

  it("changes a direction", async () => {
    mount([barView])
    click(pill("sort"))
    openMenu(allByLabel("Sort direction")[0])
    choose("Descending")

    await settle()
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { direction: "desc" } } })
    expect(writes()[0].url).toMatch(/\/sorts\/s1$/)
  })

  it("reorders with the arrow keys on the handle", async () => {
    mount([barView])
    click(pill("sort"))
    key(allByLabel("Reorder sort")[0], "ArrowDown")

    await settle()
    expect(sortRows()).toEqual(["s2", "s1"])
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { afterSortId: "s2" } })
    expect(writes()[0].url).toMatch(/\/sorts\/s1\/position$/)
  })

  it("reorders by dragging a handle past the next row", async () => {
    mount([barView])
    click(pill("sort"))
    document.querySelectorAll<HTMLElement>("[data-sort-id]").forEach((row, index) => {
      row.getBoundingClientRect = () => ({ top: index * 30, height: 30, bottom: index * 30 + 30, left: 0, right: 100, width: 100, x: 0, y: index * 30, toJSON: () => ({}) })
    })
    const grip = allByLabel("Reorder sort")[0]

    pointer(grip, "pointerdown", { clientY: 15, buttons: 1 })
    pointer(grip, "pointermove", { clientY: 60, buttons: 1 })
    expect(sortRows()).toEqual(["s2", "s1"])
    pointer(grip, "pointerup", { clientY: 60 })

    await settle()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { afterSortId: "s2" } })
  })

  it("writes nothing when the drag is cancelled with Escape", async () => {
    mount([barView])
    click(pill("sort"))
    const grip = allByLabel("Reorder sort")[0]
    pointer(grip, "pointerdown", { clientY: 15, buttons: 1 })
    pointer(grip, "pointermove", { clientY: 60, buttons: 1 })
    key(grip, "Escape")
    pointer(grip, "pointerup", { clientY: 60 })

    await settle()
    expect(sortRows()).toEqual(["s1", "s2"])
    expect(writes()).toHaveLength(0)
    expect(document.querySelector("[role='dialog']")).not.toBeNull()
  })

  it("deletes every sort in one call", async () => {
    mount([barView])
    click(pill("sort"))
    click(button("Remove all sorts"))

    expect(pill("sort")).toBeNull()
    await settle()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { clear: ["sorts"] } })
    expect(writes()[0].url).toMatch(/\/views\/v1$/)
  })

  it("lists a sort on a deleted property as unavailable and lets it go", async () => {
    mount([{ ...plainView, sorts: [{ id: "s7", propertyId: "old", direction: "asc" }] }])
    expect(pill("sort")?.hasAttribute("data-inactive")).toBe(true)
    click(pill("sort"))
    expect(document.querySelector("[data-sort-id='s7']")?.textContent).toContain("Property unavailable")
    click(byLabel("Remove sort"))

    await settle()
    expect(writes()[0].method).toBe("DELETE")
  })
})

describe("the toolbar", () => {
  it("adds the first filter through a property picker and opens it", async () => {
    const withFilter = { ...plainView, filters: [{ id: "fnew", propertyId: "qty", condition: "is" }] }
    mount([plainView], { answer: (call) => (call.method === "POST" ? { ...databaseDto([withFilter]), updatedAt: LATER } : null) })

    openMenu(byLabel("Filter"))
    choose("Pages")
    await settle()

    expect(writes()[0]).toMatchObject({ method: "POST", body: { propertyId: "qty", condition: "is" } })
    expect(pill("fnew")).not.toBeNull()
    expect(byLabel("Condition").textContent).toBe("Is")
  })

  it("searches the property picker, and Return takes the first match", async () => {
    mount([plainView])
    openMenu(byLabel("Filter"))
    const search = document.querySelector<HTMLInputElement>('input[aria-label="Search properties"]')!
    expect(search).not.toBeNull()
    const type = (text: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, text)
        search.dispatchEvent(new Event("input", { bubbles: true }))
      })
    const enter = (init: KeyboardEventInit = {}) =>
      act(() => {
        search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init }))
      })

    enter()
    type("nothing has this name")
    enter()
    type("sta")
    enter({ isComposing: true })
    await settle()
    expect(writes()).toEqual([])
    expect([...document.querySelectorAll("[role^='menuitem']")].map((el) => el.textContent?.trim())).toEqual(["Status", "Started"])

    enter()
    await settle()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "POST", body: { propertyId: "st" } })
    expect(document.querySelector('input[aria-label="Search for a property"]')).toBeNull()
  })

  it("adds the first sort through a property picker and opens the popover", async () => {
    const withSort = { ...plainView, sorts: [{ id: "snew", propertyId: "title", direction: "asc" }] }
    mount([plainView], { answer: (call) => (call.method === "POST" ? { ...databaseDto([withSort]), updatedAt: LATER } : null) })

    openMenu(byLabel("Sort"))
    choose("Name")
    await settle()

    expect(writes()[0]).toMatchObject({ method: "POST", body: { propertyId: "title", direction: "asc" } })
    expect(sortRows()).toEqual(["snew"])
  })

  it("closes and opens the bar from the Filter button while filters exist", () => {
    mount([barView])
    click(byLabel("Filter"))
    expect(host.querySelector("[data-database-bar]")).toBeNull()
    click(byLabel("Filter"))
    expect(host.querySelector("[data-database-bar]")).not.toBeNull()
  })

  it("opens the bar from the Sort button while sorts exist", () => {
    mount([barView], { barClosed: true })
    click(byLabel("Sort"))
    click(pill("sort"))
    expect(sortRows()).toEqual(["s1", "s2"])
  })
})

describe("search", () => {
  it("filters the rows 150 ms after the last key, and Escape clears and closes it", async () => {
    mount([plainView])
    expect(rowIds()).toEqual(["r1", "r2", "r3"])

    click(byLabel("Search"))
    const field = byLabel("Search rows") as HTMLInputElement
    expect(document.activeElement).toBe(field)
    type(field, "Row 2")
    expect(rowIds()).toEqual(["r1", "r2", "r3"])

    await wait(250)
    expect(rowIds()).toEqual(["r2"])

    key(field, "Escape")
    await wait(0)
    expect(byLabel("Search rows")).toBeNull()
    expect(rowIds()).toEqual(["r1", "r2", "r3"])
    expect(writes()).toHaveLength(0)
  })

  const answerNewRow = (call: Call) => (/\/rows$/.test(call.url) ? (rowDto(9) as unknown as DatabaseDto) : null)

  it("ends when a new page is made, so the page shows and its name can be typed", async () => {
    mount([plainView], { answer: answerNewRow })
    click(byLabel("Search"))
    type(byLabel("Search rows") as HTMLInputElement, "Row 2")
    await wait(250)
    expect(rowIds()).toEqual(["r2"])

    click(button("New"))
    await settle()
    expect(byLabel("Search rows")).toBeNull()
    expect(rowIds()).toContain("r9")
    expect(host.querySelector('[data-row-id="r9"] textarea, [data-row-id="r9"] input:not([type="checkbox"])')).not.toBeNull()
    expect(useToastStore.getState().toasts).toHaveLength(0)
  })

  it("ends for a new page that a filter hides too, and a toast opens the page", async () => {
    mount([{ ...plainView, openIn: "page", filters: [pagesOver4] }], { answer: answerNewRow })
    click(byLabel("Search"))
    type(byLabel("Search rows") as HTMLInputElement, "Row")
    await wait(250)

    click(button("New"))
    await settle()
    expect(byLabel("Search rows")).toBeNull()
    expect(rowIds()).toEqual(["r2"])
    const shown = useToastStore.getState().toasts.find((toast) => toast.title === "The new page is hidden by a filter.")
    expect(shown?.primary?.label).toBe("Open")
    act(() => shown!.primary!.onClick())
    expect(window.location.hash).toBe("#/notes/r9")
  })

  it("stays in a read only table, where Filter and Sort show only what the view has", () => {
    mount([{ ...plainView, sorts }], { editable: false })
    expect(byLabel("Search")).not.toBeNull()
    expect(byLabel("Sort")).not.toBeNull()
    expect(byLabel("Filter")).toBeNull()
    expect(byLabel("View settings")).toBeNull()
  })
})

describe("the empty state", () => {
  it("shows No results when filters hide every row, and Clear filters removes them in one call", async () => {
    mount([{ ...plainView, filters: [{ id: "f1", propertyId: "qty", condition: "gt", value: 100 }] }])
    expect(rowIds()).toEqual([])
    expect(host.textContent).toContain("No matching rows")

    click(button("Clear filters"))
    await settle()
    expect(host.querySelector("[data-database-bar]")).toBeNull()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { clear: ["filters"] } })
  })

  it("shows it for a search with no match, and Clear search closes the search", async () => {
    mount([plainView])
    click(byLabel("Search"))
    type(byLabel("Search rows") as HTMLInputElement, "zzz")
    await wait(250)
    expect(host.textContent).toContain("No matching rows")
    expect(button("Clear filters")).toBeUndefined()

    click(button("Clear search"))
    await wait(0)
    expect(host.textContent).not.toContain("No matching rows")
    expect(rowIds()).toEqual(["r1", "r2", "r3"])
    expect(writes()).toHaveLength(0)
  })

  it("offers both buttons when a filter and a search apply, and each clears only its own", async () => {
    mount([{ ...plainView, filters: [{ id: "f1", propertyId: "qty", condition: "gt", value: 1 }] }])
    click(byLabel("Search"))
    type(byLabel("Search rows") as HTMLInputElement, "zzz")
    await wait(250)
    expect(button("Clear filters")).toBeDefined()
    expect(button("Clear search")).toBeDefined()

    click(button("Clear search"))
    await settle()
    expect(rowIds()).toEqual(["r1", "r2"])
    expect(pill("f1")).not.toBeNull()
    expect(writes()).toHaveLength(0)
  })

  it("keeps the search when Clear filters is used", async () => {
    mount([{ ...plainView, filters: [{ id: "f1", propertyId: "qty", condition: "gt", value: 100 }] }])
    click(byLabel("Search"))
    type(byLabel("Search rows") as HTMLInputElement, "Row 2")
    await wait(250)
    expect(button("Clear search")).toBeDefined()

    click(button("Clear filters"))
    await settle()
    expect(rowIds()).toEqual(["r2"])
    expect((byLabel("Search rows") as HTMLInputElement).value).toBe("Row 2")
    expect(writes()[0]).toMatchObject({ body: { clear: ["filters"] } })
  })

  it("is not shown for a database with no rows", () => {
    mount([plainView], { rows: [] })
    expect(host.textContent).not.toContain("No matching rows")
  })
})

describe("the column menu", () => {
  it("adds a filter on its property and opens the new pill", async () => {
    const withFilter = { ...plainView, filters: [{ id: "fnew", propertyId: "qty", condition: "is" }] }
    mount([plainView], { answer: (call) => (call.method === "POST" ? { ...databaseDto([withFilter]), updatedAt: LATER } : null) })

    const trigger = host.querySelector<HTMLElement>('[role="columnheader"][data-column-id="qty"] button')!
    pointer(trigger, "pointerdown", { clientX: 40 })
    pointer(trigger, "pointerup", { clientX: 40 })
    choose("Filter")
    await settle()

    expect(writes()[0]).toMatchObject({ method: "POST", body: { propertyId: "qty", condition: "is" } })
    expect(pill("fnew")).not.toBeNull()
    expect(byLabel("Condition")).not.toBeNull()
  })
})

describe("the settings list", () => {
  const openSettings = () => click(byLabel("View settings"))
  const row = (prefix: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.textContent?.trim().startsWith(prefix))!
  const radio = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")].find((el) => el.textContent?.trim().startsWith(label))!

  it("shows the table as the layout and offers the board and the list", () => {
    mount([plainView])
    openSettings()
    click(row("Layout"))

    expect(radio("Table").getAttribute("aria-pressed")).toBe("true")
    expect(radio("Board").disabled).toBe(false)
    expect(radio("List").disabled).toBe(false)
    click(radio("Table"))
    expect(writes()).toHaveLength(0)
  })

  it("groups by a property that can group, and writes the group", async () => {
    mount([plainView])
    openSettings()
    click(row("Group"))

    expect([...document.querySelectorAll("button[aria-pressed]")].map((el) => el.textContent?.trim())).toEqual(["Pages", "Status", "Started", "Owned", "Site"])
    click(radio("Status"))
    await settle()
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { group: { propertyId: "st" } } } })
  })

  it("hides empty groups and removes the grouping", async () => {
    mount([{ ...plainView, group: { propertyId: "st" } }])
    openSettings()
    expect(row("Group").textContent).toContain("Status")
    click(row("Group"))
    expect(radio("Status").getAttribute("aria-pressed")).toBe("true")

    // Empty groups are hidden unless the view says otherwise, so the first press shows them.
    expect(byLabel("Hide empty groups").getAttribute("aria-checked")).toBe("true")
    click(byLabel("Hide empty groups"))
    click(button("Remove grouping"))
    await settle()
    expect(writes()[0]).toMatchObject({ body: { set: { group: { propertyId: "st", hideEmpty: false } } } })
    expect(writes()[1]).toMatchObject({ body: { clear: ["group"] } })
  })

  it("chooses where pages open", async () => {
    mount([plainView])
    openSettings()
    expect(row("Open pages in").textContent).toContain("Side peek")
    click(row("Open pages in"))
    expect(radio("Side peek").getAttribute("aria-pressed")).toBe("true")
    click(radio("Full page"))

    await settle()
    expect(radio("Full page").getAttribute("aria-pressed")).toBe("true")
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { openIn: "page" } } })
  })

  it("duplicates the view, and cannot delete the last one", async () => {
    mount([plainView])
    openSettings()
    expect(row("Delete view").disabled).toBe(true)
    click(row("Duplicate view"))

    await settle()
    expect(writes()[0]).toMatchObject({ method: "POST" })
    expect(writes()[0].url).toMatch(/\/views\/v1\/duplicate$/)
  })

  it("opens on the list from a tab's menu, whatever panel was open last", async () => {
    mount([plainView, { id: "v2", name: "Second", layout: "table", order: "b" }])
    openSettings()
    click(row("Group"))
    expect(row("Layout")).toBeUndefined()
    key(document.activeElement ?? document.body, "Escape")
    await settle()

    const second = [...host.querySelectorAll<HTMLElement>("[role='tab']")].find((el) => el.textContent === "Second")!
    act(() => void second.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })))
    click([...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent === "View settings")!)
    await settle()
    expect(row("Layout")).toBeDefined()
    expect((byLabel("View name") as HTMLInputElement).value).toBe("Second")
  })

  it("deletes a view after the question", async () => {
    mount([plainView, { id: "v2", name: "Second", layout: "table", order: "b" }])
    openSettings()
    click(row("Delete view"))
    expect(writes()).toHaveLength(0)
    expect(document.body.textContent).toContain("Delete view?")

    click(button("Delete view"))
    await settle()
    expect(writes()).toHaveLength(1)
    expect(writes()[0].method).toBe("DELETE")
    expect(writes()[0].url).toMatch(/\/views\/v1$/)
  })
})

describe("read only", () => {
  it("shows the pills and nothing that writes", () => {
    mount([barView], { editable: false })

    const bar = host.querySelector("[data-database-bar]")!
    expect([...bar.querySelectorAll("[data-pill]")].map((el) => el.textContent)).toEqual(["NamePages", "Pages greater than 4"])
    expect(bar.querySelectorAll("button")).toHaveLength(0)
    expect(bar.textContent).not.toContain("Add filter")

    click(pill("f1"))
    click(pill("sort"))
    expect(document.querySelector("[role='dialog']")).toBeNull()
  })

  it("clears only the search from the empty state, and sends no request", async () => {
    mount([{ ...plainView, filters: [{ id: "f1", propertyId: "qty", condition: "gt", value: 1 }] }], { editable: false })
    click(byLabel("Search"))
    type(byLabel("Search rows") as HTMLInputElement, "zzz")
    await wait(250)
    expect(host.textContent).toContain("No matching rows")
    expect(button("Clear filters")).toBeUndefined()

    const before = fetchMock.mock.calls.length
    click(button("Clear search"))
    await settle()
    expect(rowIds()).toEqual(["r1", "r2"])
    expect(fetchMock.mock.calls.length).toBe(before)
    expect(writes()).toHaveLength(0)
  })

  it("keeps the empty state's button off when only a stored filter hides the rows", () => {
    mount([{ ...plainView, filters: [{ id: "f1", propertyId: "qty", condition: "gt", value: 100 }] }], { editable: false })
    expect(host.textContent).toContain("No matching rows")
    expect(button("Clear filters")).toBeUndefined()
  })
})

describe("quick writes", () => {
  const withValue = (value: string[], updatedAt: string) =>
    ({ ...databaseDto([{ ...plainView, filters: [{ id: "f2", propertyId: "st", condition: "is", value }] }]), updatedAt })

  it("keeps both of two fast option ticks, and runs the writes in order", async () => {
    mount([{ ...plainView, filters: [{ id: "f2", propertyId: "st", condition: "is" }] }])
    click(pill("f2"))
    click(byLabel("Done"))
    click(byLabel("Reading"))
    await wait(50)

    expect(byLabel("Done").getAttribute("data-state")).toBe("checked")
    expect(byLabel("Reading").getAttribute("data-state")).toBe("checked")
    expect(writes().map((call) => (call.body as { set: { value: string[] } }).set.value)).toEqual([["o2"], ["o2", "o1"]])
  })

  it("does not let the answer to an earlier write undo a later tick", async () => {
    let seen = 0
    mount([{ ...plainView, filters: [{ id: "f2", propertyId: "st", condition: "is" }] }], {
      delayMs: 100,
      answer: () => (++seen === 1 ? withValue(["o2"], LATER) : withValue(["o2", "o1"], "2026-12-05T10:00:00.0000000+00:00")),
    })
    click(pill("f2"))
    click(byLabel("Done"))
    click(byLabel("Reading"))

    await wait(150)
    expect(writes()).toHaveLength(2)
    expect(pillText("f2")).toBe("Status is Reading, Done")

    await wait(150)
    expect(pillText("f2")).toBe("Status is Reading, Done")
  })

  it("drops a value still waiting when the condition change makes it the wrong kind", async () => {
    mount([barView])
    click(pill("f1"))
    type(byLabel("Value") as HTMLInputElement, "7")
    openMenu(byLabel("Condition"))
    choose("Is empty")
    await wait(450)

    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ body: { set: { condition: "is_empty" }, clear: ["value"] } })
    expect(JSON.stringify(writes()[0].body)).not.toContain("7")
  })

  it("writes a value still waiting before a condition change of the same kind", async () => {
    mount([barView])
    click(pill("f1"))
    type(byLabel("Value") as HTMLInputElement, "7")
    openMenu(byLabel("Condition"))
    choose("Less than")
    await wait(100)

    expect(writes()).toHaveLength(2)
    expect(writes()[0]).toMatchObject({ body: { set: { value: 7 } } })
    expect(writes()[1]).toMatchObject({ body: { set: { condition: "lt" } } })
    await wait(350)
    expect(writes()).toHaveLength(2)
  })
})

describe("day presets", () => {
  it("writes the day as local time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    try {
      vi.setSystemTime(new Date(2026, 11, 31, 23, 30))
      mount([{ ...plainView, filters: [{ id: "f5", propertyId: "when", condition: "before" }] }])
      click(pill("f5"))

      openMenu(byLabel("Choose a date"))
      expect([...document.querySelectorAll("[role^='menuitem']")].map((el) => el.textContent?.trim())).toEqual([
        "Today",
        "Tomorrow",
        "Yesterday",
        "One week ago",
        "In one week",
      ])
      choose("Tomorrow")
      await wait(50)
      expect((byLabel("Date") as HTMLInputElement).value).toBe("2027-01-01")
      expect(writes()[0]).toMatchObject({ body: { set: { value: { start: "2027-01-01" } } } })

      openMenu(byLabel("Choose a date"))
      choose("One week ago")
      await wait(50)
      expect(writes()[1]).toMatchObject({ body: { set: { value: { start: "2026-12-24" } } } })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("the sort handle", () => {
  it("is named Reorder sort with the keys in its description, and keeps focus after a key move", async () => {
    mount([barView])
    click(pill("sort"))
    const grip = allByLabel("Reorder sort")[0]
    expect(grip.getAttribute("aria-description")).toBe("Use the up and down arrow keys to reorder this sort.")

    act(() => grip.focus())
    key(grip, "ArrowDown")
    await settle()
    expect(sortRows()).toEqual(["s2", "s1"])
    expect(document.activeElement).toBe(document.querySelector("[data-sort-id='s1'] [data-sort-grip]"))
  })
})

describe("the tab bar", () => {
  it("lays the tabs and the tools out side by side", () => {
    mount([plainView])
    const bar = host.querySelector<HTMLElement>("[data-slot='database-view-tabs']")!
    const tabs = bar.querySelector("[role='tablist']")!.parentElement!

    expect(tabs.className).toContain("min-w-0")
    expect(tabs.className).not.toMatch(/\bpr-/)
    expect(bar.lastElementChild!.className).not.toContain("absolute")
    expect(bar.lastElementChild!.className).toContain("shrink-0")
  })
})

describe("the bar and the views", () => {
  const openColumnMenu = (columnId: string) => {
    const trigger = host.querySelector<HTMLElement>(`[role="columnheader"][data-column-id="${columnId}"] button`)!
    pointer(trigger, "pointerdown", { clientX: 40 })
    pointer(trigger, "pointerup", { clientX: 40 })
  }
  const tab = (label: string) => [...document.querySelectorAll<HTMLElement>("[role='tab']")].find((el) => el.textContent?.trim() === label)!

  it("opens the filter a property already has from the column menu, and adds no second one", async () => {
    mount([barView], { barClosed: true })
    openColumnMenu("qty")
    choose("Filter")
    await settle()

    expect(writes()).toHaveLength(0)
    expect(byLabel("Condition")).not.toBeNull()
    expect(host.querySelectorAll("[data-pill]")).toHaveLength(2)
  })

  it("goes from the filters to the sorts with the bar open", () => {
    mount([barView], { barClosed: true })
    expect(byLabel("Filter")!.getAttribute("aria-description")).toBe("Pages")
    click(byLabel("Filter"))
    click(byLabel("Sort"))
    expect(host.querySelector("[data-database-bar]")).not.toBeNull()
    expect(sortRows()).toEqual(["s1", "s2"])
  })

  it("closes the bar on a switch to another view", () => {
    mount([barView, { id: "v2", name: "Second", layout: "table", order: "b", sorts: [{ id: "s9", propertyId: "title", direction: "asc" }] }])
    expect(host.querySelector("[data-database-bar]")).not.toBeNull()

    click(tab("Second"))
    expect(host.querySelector("[data-database-bar]")).toBeNull()
  })

  it("leaves the bar closed when a column menu adds a sort", async () => {
    const added = { ...barView, sorts: [...sorts, { id: "s3", propertyId: "st", direction: "asc" }] }
    mount([barView], { barClosed: true, answer: (call) => (call.method === "POST" ? { ...databaseDto([added]), updatedAt: LATER } : null) })

    openColumnMenu("st")
    choose("Sort ascending")
    await settle()
    expect(writes()[0]).toMatchObject({ method: "POST" })
    expect(host.querySelector("[data-database-bar]")).toBeNull()
  })

  it("switches to the copy after Duplicate view", async () => {
    const copy = { id: "v2", name: "All copy", layout: "table", order: "b" }
    mount([plainView], { answer: (call) => (call.method === "POST" ? { ...databaseDto([plainView, copy]), updatedAt: LATER } : null) })
    click(byLabel("View settings"))
    click([...document.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.textContent?.trim() === "Duplicate view")!)
    await settle()

    expect(tab("All copy").getAttribute("aria-selected")).toBe("true")
  })
})
