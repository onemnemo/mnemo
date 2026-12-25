// @vitest-environment jsdom

/** Editing columns from the table header, under StrictMode: the column menu, change type, add property, resize, reorder and Edit properties. */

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
import { getSnapshot, resetHistoryForTests, undo } from "../history"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const EN = {
  DatabaseUntitled: "Untitled database",
  DatabaseRowUntitled: "Untitled",
  DatabaseLoading: "Loading database",
  DatabaseViews: "Views",
  DatabaseViewTable: "Table",
  DatabasePropertyTypeTitle: "Name",
  DatabasePropertyTypeText: "Text",
  DatabasePropertyTypeNumber: "Number",
  DatabasePropertyTypeSelect: "Select",
  DatabasePropertyTypeDate: "Date",
  DatabasePropertyTypeCheck: "Checkbox",
  DatabasePropertyTypeUrl: "URL",
  DatabasePropertyTypeStatus: "Status",
  DatabaseStatusNotStarted: "Not started",
  DatabaseStatusInProgress: "In progress",
  DatabaseStatusDoneOption: "Done",
  DatabaseColumnName: "Property name",
  DatabaseColumnChangeType: "Change type",
  DatabaseColumnEditProperty: "Edit property",
  DatabaseNumberFormat: "Number format",
  DatabaseNumberPercent: "Percent",
  DatabaseNumberUnit: "Unit",
  DatabasePropertyDescription: "Description",
  DatabaseDecimals: "Decimal places",
  DatabaseDecimalsDefault: "Default",
  DatabaseTimeFormat: "Time format",
  DatabaseTime24: "24 hour",
  DatabaseColumnFilter: "Filter",
  DatabaseColumnSortAscending: "Sort ascending",
  DatabaseColumnSortDescending: "Sort descending",
  DatabaseColumnGroup: "Group",
  DatabaseColumnUngroup: "Remove grouping",
  DatabaseColumnCalculate: "Calculate",
  DatabaseColumnHide: "Hide",
  DatabaseColumnInsertLeft: "Insert left",
  DatabaseColumnInsertRight: "Insert right",
  DatabaseColumnDelete: "Delete",
  DatabaseRowDuplicate: "Duplicate",
  DatabaseColumnResize: "Resize column",
  DatabaseCalcNone: "None",
  DatabaseCalcSum: "Sum",
  DatabaseChangeTypeTitle: "Change type to {type}?",
  DatabaseChangeTypeEmpty_one: "{count} value will show empty.",
  DatabaseChangeTypeEmpty_other: "{count} values will show empty.",
  DatabaseChangeTypeConfirm: "Change type",
  DatabaseAddProperty: "Add property",
  DatabaseAddPropertyType: "Type",
  DatabaseViewSettings: "View settings",
  DatabaseResetWidths: "Reset column widths",
  DatabaseEditProperties: "Edit properties",
  DatabaseShowPageIcon: "Show page icon",
  DatabasePropertiesShown_one: "{count} shown",
  DatabasePropertiesShown_other: "{count} shown",
  DatabaseShowProperty: "Show {name}",
  DatabasePropertiesDeleted: "Deleted properties",
  DatabasePropertyRestore: "Restore {name}",
  DatabasePropertyDeleteForever: "Delete {name} permanently",
  DatabaseDeleteForeverTitle: "Delete {name} permanently?",
  DatabaseDeleteForeverBody: "Every row loses its value for this property. This cannot be undone.",
  DatabaseDeleteForeverConfirm: "Delete permanently",
}
const COMMON = { Cancel: "Cancel", Close: "Close", Back: "Back" }

const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const LATER = "2026-12-05T09:00:00.0000000+00:00"

const properties = [
  { id: "title", name: "Name", type: "title" },
  { id: "qty", name: "Pages", type: "number" },
  { id: "st", name: "Status", type: "select", config: { options: [{ id: "o1", name: "Reading" }] } },
  { id: "when", name: "Started", type: "date" },
  { id: "ok", name: "Owned", type: "check" },
  { id: "site", name: "Site", type: "url" },
  { id: "old", name: "Old shelf", type: "text", deleted: true },
]

function databaseDto(views: unknown[], props: unknown[] = properties): DatabaseDto {
  return {
    id: "db",
    title: "Reading list",
    placement: "inline",
    hostNoteId: "host",
    isLive: true,
    properties: props,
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
const tableView = { id: "v1", name: "All", layout: "table", order: "a" }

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
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: EN, Common: COMMON } })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  document.body.appendChild(host)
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

/** Every write answers with `answer` (the database as it is now, later stamped, unless given). */
function mount(views: unknown[], options: { editable?: boolean; answer?: (call: Call) => DatabaseDto | null; props?: unknown[] } = {}) {
  const dto = databaseDto(views, options.props)
  client.setQueryData(databaseKey("db"), dto)
  client.setQueryData(databaseRowsKey("db"), rows.map(rowFromDto))
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET"
    if (method === "GET") return Promise.resolve(json(rows))
    const call: Call = { url: String(url), method, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined }
    return Promise.resolve(json(options.answer?.(call) ?? { ...dto, updatedAt: LATER }))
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

const settle = async () => {
  for (let round = 0; round < 3; round++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

const pointer = (target: Element, type: string, init: PointerEventInit = {}) =>
  act(() => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...init }))
  })

const header = (id: string) => host.querySelector<HTMLElement>(`[role="columnheader"][data-column-id="${id}"]`)!
const trigger = (id: string) => header(id).querySelector<HTMLButtonElement>("button")!

function openMenu(id: string) {
  pointer(trigger(id), "pointerdown", { clientX: 40 })
  pointer(trigger(id), "pointerup", { clientX: 40 })
}

const item = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("[role^='menuitem']")].find((el) => el.textContent?.trim() === label)!
const choose = (label: string) => act(() => item(label).click())
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.textContent?.trim() === label)!
const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)!
const nameField = () => document.querySelector<HTMLInputElement>('input[aria-label="Property name"]')!

function type(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}
const key = (target: Element, name: string, init: KeyboardEventInit = {}) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }))
  })

describe("column menu", () => {
  it("opens from a header and lists the groups for a property", () => {
    mount([tableView])
    openMenu("qty")

    const labels = [...document.querySelectorAll("[role^='menuitem']")].map((el) => el.textContent?.trim())
    expect(labels).toEqual([
      "Change type",
      "Edit property",
      "Description",
      "Filter",
      "Sort ascending",
      "Sort descending",
      "Group",
      "Calculate",
      "Hide",
      "Insert left",
      "Insert right",
      "Duplicate",
      "Delete",
    ])
    expect(document.querySelectorAll("[role='menu'] [role='separator']")).toHaveLength(3)
  })

  it("leaves Change type, Hide, Insert left, Duplicate and Delete off the title", () => {
    mount([tableView])
    openMenu("title")

    const labels = [...document.querySelectorAll("[role^='menuitem']")].map((el) => el.textContent?.trim())
    expect(labels).toEqual(["Filter", "Sort ascending", "Sort descending", "Calculate", "Insert right"])
  })

  it("shows the name in the header as it is typed", () => {
    mount([tableView])
    openMenu("qty")
    type(nameField(), "Pages re")
    expect(header("qty").textContent).toBe("Pages re")
    expect(writes()).toHaveLength(0)
    key(nameField(), "Escape")
    expect(header("qty").textContent).toBe("Pages")
  })

  it("renames on Return, keeps the menu open and writes once", async () => {
    mount([tableView])
    openMenu("qty")
    type(nameField(), "Pages read")
    key(nameField(), "Enter")
    await settle()

    expect(document.querySelector("[role='menu']")).not.toBeNull()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { name: "Pages read" } } })
    expect(writes()[0].url).toMatch(/\/databases\/db\/properties\/qty$/)
  })

  it("leaves the keys of an input method alone while the name is converted", async () => {
    mount([tableView])
    openMenu("qty")
    type(nameField(), "ぺーじ")
    act(() => nameField().focus())
    // The second is the Return that confirms the conversion as WebKit sends it, after the composition ended.
    for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
      key(nameField(), "ArrowDown", init)
      expect(document.activeElement).toBe(nameField())
      key(nameField(), "Enter", init)
      key(nameField(), "Escape", init)
      await settle()
      expect(writes()).toHaveLength(0)
      expect(header("qty").textContent).toBe("ぺーじ")
    }
    key(nameField(), "Enter")
    await settle()
    expect(writes()[0]).toMatchObject({ body: { set: { name: "ぺーじ" } } })
  })

  it("renames on blur, and not again when the menu closes", async () => {
    mount([tableView])
    openMenu("qty")
    type(nameField(), "Leaves")
    act(() => {
      nameField().dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
    })
    key(nameField(), "Escape")
    await settle()

    expect(writes()).toHaveLength(1)
    expect(writes()[0].body).toMatchObject({ set: { name: "Leaves" } })
  })

  it("drops the draft on Escape", async () => {
    mount([tableView])
    openMenu("qty")
    type(nameField(), "Nope")
    key(nameField(), "Escape")
    await settle()

    expect(writes()).toHaveLength(0)
  })

  it("writes nothing for an unchanged name", async () => {
    mount([tableView])
    openMenu("qty")
    type(nameField(), "Pages")
    key(nameField(), "Enter")
    await settle()

    expect(writes()).toHaveLength(0)
  })

  it("adds a sort, or changes the one the view has for that property", async () => {
    mount([tableView])
    openMenu("qty")
    choose("Sort ascending")
    await settle()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "POST", body: { propertyId: "qty", direction: "asc" } })
    expect(writes()[0].url).toMatch(/\/databases\/db\/views\/v1\/sorts$/)

    act(() => root?.unmount())
    root = null
    client.clear()
    mount([{ ...tableView, sorts: [{ id: "s1", propertyId: "qty", direction: "asc" }] }])
    openMenu("qty")
    choose("Sort descending")
    await settle()
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { direction: "desc" } } })
    expect(writes()[0].url).toMatch(/\/sorts\/s1$/)
  })

  it("reads the database again when the host refuses an edit", async () => {
    mount([tableView])
    const read = vi.fn(() => json(databaseDto([tableView])))
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      Promise.resolve(init?.method === "POST" ? new Response("{}", { status: 500 }) : /\/databases\/db$/.test(String(url)) ? read() : json(rows)),
    )
    openMenu("qty")
    choose("Sort ascending")
    await settle()
    expect(read).toHaveBeenCalledOnce()
  })

  it("hides a column by writing the visible list without it", async () => {
    mount([tableView])
    openMenu("qty")
    choose("Hide")
    await settle()

    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { visible: ["title", "st", "when", "ok", "site"] } } })
    expect(writes()[0].url).toMatch(/\/databases\/db\/views\/v1$/)
  })

  it("sets a footer calculation and groups by a groupable property", async () => {
    mount([tableView])
    openMenu("qty")
    choose("Calculate")
    choose("Sum")
    await settle()
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { calcs: { qty: "sum" } } } })

    openMenu("st")
    choose("Group")
    await settle()
    expect(writes()[1]).toMatchObject({ method: "PUT", body: { set: { group: { propertyId: "st" } } } })
  })

  it("writes number and time settings from Edit property", async () => {
    mount([tableView])
    const startsWith = (label: string) =>
      act(() => [...document.querySelectorAll<HTMLElement>("[role^='menuitem']")].find((el) => el.textContent?.trim().startsWith(label))!.click())
    openMenu("qty")
    choose("Edit property")
    startsWith("Number format")
    choose("Percent")
    await settle()
    openMenu("qty")
    choose("Edit property")
    startsWith("Decimal places")
    choose("Default")
    await settle()
    openMenu("when")
    choose("Edit property")
    startsWith("Time format")
    choose("24 hour")
    await settle()
    expect(writes().map((write) => write.body)).toEqual([{ set: { format: "percent" } }, { clear: ["decimals"] }, { set: { hour12: false } }])
  })

  it("writes a currency and a unit with their format, and lifts an emptied unit", async () => {
    const number = (config: object) => properties.map((property) => (property.id === "qty" ? { ...property, config } : property))
    mount([tableView], { props: number({ format: "unit", unit: "h" }) })
    const openFormats = () => {
      openMenu("qty")
      choose("Edit property")
      act(() => [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent?.startsWith("Number format"))!.click())
    }
    const unit = () => document.querySelector<HTMLInputElement>('input[aria-label="Unit"]')!
    openFormats()
    act(() => [...document.querySelectorAll<HTMLElement>("[role^='menuitem']")].find((el) => el.textContent?.startsWith("Norwegian Krone"))!.click())
    await settle()
    openFormats()
    act(() => item("Unith").click())
    expect(unit().value).toBe("h")
    type(unit(), " 2 km ")
    key(unit(), "Enter")
    type(unit(), "")
    key(unit(), "Enter")
    await settle()
    expect(writes().map((write) => write.body)).toEqual([
      { set: { format: "currency", currency: "NOK" } },
      { set: { format: "unit", unit: "km" } },
      { set: { format: "plain" }, clear: ["unit"] },
    ])
  })

  it("writes a description, shows it in the header's hint and lifts an emptied one", async () => {
    const described = properties.map((property) => (property.id === "qty" ? { ...property, description: "Without the index" } : property))
    mount([tableView], { props: described })
    const hinted = [...host.querySelectorAll<HTMLElement>("[data-tooltip-detail]")]
    expect(hinted.map((el) => [el.closest<HTMLElement>("[data-column-id]")?.dataset.columnId, el.dataset.tooltip, el.dataset.tooltipDetail])).toEqual([["qty", "Pages", "Without the index"]])
    expect(hinted[0].getAttribute("aria-description")).toBe("Without the index")

    openMenu("qty")
    act(() => item("Description").click())
    const field = () => document.querySelector<HTMLInputElement>('input[aria-label="Description"]')!
    expect(field().value).toBe("Without the index")
    type(field(), " Pages\tyou read ")
    key(field(), "Enter")
    type(field(), " ")
    key(field(), "Enter")
    await settle()
    expect(writes().map((write) => write.body)).toEqual([{ set: { description: "Pages you read" } }, { clear: ["description"] }])

    openMenu("title")
    expect(item("Description")).toBeUndefined()
  })

  it("copies a column into this view, reads the rows again and takes the copy back on undo", async () => {
    const copy = { ...properties[1], id: "copy", name: "Pages (1)" }
    const copied = { ...databaseDto([tableView], [...properties.slice(0, 2), copy, ...properties.slice(2)]), updatedAt: LATER }
    mount([tableView], {
      answer: (call) => (call.url.endsWith("/duplicate") ? { ...copied, previous: { addedProperties: ["copy"] } } : null),
    })
    openMenu("qty")
    choose("Duplicate")
    await settle()

    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "POST", body: { name: "Pages (1)", viewId: "v1" } })
    expect(writes()[0].url).toMatch(/\/properties\/qty\/duplicate$/)
    expect(fetchMock.mock.calls.some(([url, init]) => (init as RequestInit | undefined)?.method === undefined && String(url).includes("/rows"))).toBe(true)
    expect(header("copy").textContent).toContain("Pages (1)")

    await act(() => undo("db"))
    expect(writes()[1]).toMatchObject({
      body: { changes: [{ kind: "property", propertyId: "copy", set: { deleted: true } }] },
    })
  })

  it("marks a column deleted without a dialog", async () => {
    mount([tableView])
    openMenu("qty")
    choose("Delete")
    await settle()

    expect(document.querySelector("[role='dialog']")).toBeNull()
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { deleted: true } } })
    expect(writes()[0].url).toMatch(/\/properties\/qty$/)
  })
})

describe("change type", () => {
  it("changes at once when no value would show empty", async () => {
    mount([tableView])
    openMenu("qty")
    choose("Change type")
    choose("Text")
    await settle()

    expect(document.querySelector("[role='dialog']")).toBeNull()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { type: "text" } } })
  })

  it("asks first when values would show empty, and writes on Change type", async () => {
    mount([tableView])
    openMenu("qty")
    choose("Change type")
    choose("Date")
    await settle()

    const dialog = document.querySelector<HTMLElement>("[role='dialog']")!
    expect(dialog.textContent).toContain("2 values will show empty.")
    expect(dialog.textContent).toContain("Change type to Date?")
    expect(writes()).toHaveLength(0)

    act(() => button("Change type").click())
    await settle()
    expect(document.querySelector("[role='dialog']")).toBeNull()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { type: "date" } } })
  })

  it("keeps numbers as options without asking, and reads the rows again once the host answers", async () => {
    mount([tableView])
    const reads = () =>
      (fetchMock.mock.calls as [string, RequestInit | undefined][]).filter(([url, init]) => (init?.method ?? "GET") === "GET" && /\/databases\/db\/rows$/.test(String(url))).length
    const before = reads()
    openMenu("qty")
    choose("Change type")
    choose("Select")
    await settle()

    expect(document.querySelector("[role='dialog']")).toBeNull()
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { type: "select" } } })
    expect(reads()).toBeGreaterThan(before)
  })

  it("gives a column with no options the three status options when it becomes a status", async () => {
    mount([tableView])
    openMenu("site")
    choose("Change type")
    choose("Status")
    await settle()

    expect(writes()[0].body).toEqual({
      set: {
        type: "status",
        options: [
          { name: "Not started", group: "todo" },
          { name: "In progress", color: "blue", group: "doing" },
          { name: "Done", color: "green", group: "done" },
        ],
      },
    })
  })

  it("keeps the options a select already has when it becomes a status", async () => {
    mount([tableView])
    openMenu("st")
    choose("Change type")
    choose("Status")
    await settle()

    expect(writes()[0].body).toEqual({ set: { type: "status" } })
  })

  it("writes nothing on Cancel", async () => {
    mount([tableView])
    openMenu("qty")
    choose("Change type")
    choose("Date")
    await settle()
    act(() => button("Cancel").click())
    await settle()

    expect(document.querySelector("[role='dialog']")).toBeNull()
    expect(writes()).toHaveLength(0)
  })
})

describe("add property", () => {
  it("adds after the column it was chosen from, to this view", async () => {
    mount([tableView])
    openMenu("qty")
    choose("Insert right")
    await settle()
    type(document.querySelector<HTMLInputElement>('[role="dialog"] input')!, "Due")
    act(() => button("Date").click())
    await settle()

    expect(writes()[0]).toMatchObject({ method: "POST", body: { name: "Due", type: "date", viewId: "v1", afterPropertyId: "qty" } })
    expect(writes()[0].url).toMatch(/\/databases\/db\/properties$/)
  })

  it("adds before the column it was chosen from, after the one to its left", async () => {
    mount([tableView])
    openMenu("qty")
    choose("Insert left")
    await settle()
    act(() => button("Number").click())
    await settle()

    expect(writes()[0]).toMatchObject({ method: "POST", body: { name: "", type: "number", viewId: "v1", afterPropertyId: "title" } })
  })

  it("leaves the place of the column to the host, in a view without its own list too", async () => {
    const created = { id: "new1", name: "Due", type: "date" }
    mount([tableView], {
      answer: (call) =>
        call.url.endsWith("/properties") ? { ...databaseDto([tableView], [...properties, created]), previous: { addedProperties: ["new1"] } } : null,
    })
    openMenu("qty")
    choose("Insert right")
    await settle()
    act(() => button("Date").click())
    await settle()

    expect(writes()).toHaveLength(1)
    expect(getSnapshot("db").undoLabel).toBe("Property")
  })

  it("adds at the end from the plus", async () => {
    mount([tableView])
    act(() => byLabel("Add property").click())
    act(() => button("URL").click())
    await settle()

    expect(writes()[0]).toMatchObject({ method: "POST", body: { type: "url", viewId: "v1", afterPropertyId: "site" } })
  })

  it("starts a new status with the three status options", async () => {
    mount([tableView])
    act(() => byLabel("Add property").click())
    const panel = document.querySelector<HTMLElement>("[role='dialog']")!
    act(() => [...panel.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.textContent?.trim() === "Status")!.click())
    await settle()

    expect(writes()[0]).toMatchObject({
      method: "POST",
      body: { type: "status", options: [{ name: "Not started" }, { name: "In progress" }, { name: "Done" }] },
    })
  })

  it("moves through the types with the arrows and adds the highlighted one on Return", async () => {
    mount([tableView])
    act(() => byLabel("Add property").click())
    const field = document.querySelector<HTMLInputElement>('input[aria-label="Property name"]')!
    type(field, "Pages")
    // An Escape that drops a conversion keeps the panel and its text.
    key(field, "Escape", { keyCode: 229 })
    expect(field.isConnected).toBe(true)
    key(field, "ArrowDown")
    key(field, "ArrowDown")
    // The types fill two columns row by row, and Down stays in the column.
    expect(document.querySelector("[data-highlighted]")?.textContent?.trim()).toBe("Select")
    key(field, "ArrowUp")
    expect(document.querySelector("[data-highlighted]")?.textContent?.trim()).toBe("Text")
    key(field, "ArrowDown")
    key(field, "Enter")
    await settle()

    expect(writes()[0]).toMatchObject({ method: "POST", body: { name: "Pages", type: "select" } })
  })
})

describe("resize and reorder", () => {
  it("shows the width while the edge is dragged and writes once on release", async () => {
    mount([tableView])
    const edge = header("qty").querySelector<HTMLElement>("[role='separator']")!

    pointer(edge, "pointerdown", { clientX: 100 })
    pointer(edge, "pointermove", { clientX: 130, buttons: 1 })
    pointer(edge, "pointermove", { clientX: 150, buttons: 1 })
    expect(header("qty").style.width).toBe("250px")
    expect(writes()).toHaveLength(0)

    pointer(edge, "pointerup", { clientX: 150 })
    await settle()
    // The others are stored where they are, so none of them moves once the columns stop sharing the room.
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({
      method: "PUT",
      body: { set: { widths: { title: 280, qty: 250, st: 200, when: 200, ok: 200, site: 200 } } },
    })
  })

  it("shares the measured room, and draws no row again when the room changes", () => {
    let width = 1100
    const resized: (() => void)[] = []
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { resized.push(callback) }
      observe() {}
      disconnect() {}
    })
    const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, width, 500))
    mount([tableView])
    const shown = () => [...host.querySelectorAll<HTMLElement>("[role='columnheader']")].map((el) => parseInt(el.style.width))
    // The add column at the end takes 36.
    expect(shown().reduce((sum, own) => sum + own, 0)).toBe(1064)

    const cells = new MutationObserver(() => undefined)
    cells.observe(host.querySelector("[data-database-body]")!, { subtree: true, attributes: true, childList: true })
    width = 1200
    act(() => resized.forEach((callback) => callback()))
    expect(shown().reduce((sum, own) => sum + own, 0)).toBe(1164)
    expect(cells.takeRecords().filter((record) => (record.target as HTMLElement).closest("[data-row-id]"))).toEqual([])
    cells.disconnect()
    measure.mockRestore()
  })

  it("clears the stored widths from View settings, where there are any", async () => {
    const reset = () => [...document.querySelectorAll("button")].find((el) => el.textContent === "Reset column widths")
    mount([{ ...tableView, widths: { qty: 320 } }], { answer: () => ({ ...databaseDto([tableView]), updatedAt: LATER }) })
    expect(header("qty").style.width).toBe("320px")
    act(() => byLabel("View settings").click())
    act(() => reset()!.click())
    await settle()
    expect(header("qty").style.width).toBe("200px")
    expect(writes().map((call) => call.body)).toEqual([{ clear: ["widths"] }])

    act(() => byLabel("View settings").click())
    expect(reset()).toBeUndefined()
  })

  it("keeps a column at 60 or more", async () => {
    mount([tableView])
    const edge = header("qty").querySelector<HTMLElement>("[role='separator']")!

    pointer(edge, "pointerdown", { clientX: 300 })
    pointer(edge, "pointermove", { clientX: 0, buttons: 1 })
    pointer(edge, "pointerup", { clientX: 0 })
    await settle()

    expect(writes()[0].body).toMatchObject({ set: { widths: { qty: 60 } } })
  })

  it("writes nothing for a release where it began", async () => {
    mount([tableView])
    const edge = header("qty").querySelector<HTMLElement>("[role='separator']")!

    pointer(edge, "pointerdown", { clientX: 100 })
    pointer(edge, "pointerup", { clientX: 100 })
    await settle()

    expect(writes()).toHaveLength(0)
  })

  it("writes the visible list in the new order when a header is dragged", async () => {
    mount([tableView])
    const cell = trigger("qty")

    pointer(cell, "pointerdown", { clientX: 300 })
    pointer(cell, "pointermove", { clientX: 700, buttons: 1 })
    expect(document.querySelector("[role='menu']")).toBeNull()
    expect(writes()).toHaveLength(0)
    pointer(cell, "pointerup", { clientX: 700 })
    await settle()

    expect(document.querySelector("[role='menu']")).toBeNull()
    expect(writes()).toHaveLength(1)
    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { visible: ["title", "st", "when", "qty", "ok", "site"] } } })
  })
})

describe("cancelling a gesture", () => {
  const escape = () =>
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
    })

  it("drops a resize on Escape and writes nothing on release", async () => {
    mount([tableView])
    const edge = header("qty").querySelector<HTMLElement>("[role='separator']")!
    pointer(edge, "pointerdown", { clientX: 100 })
    pointer(edge, "pointermove", { clientX: 150, buttons: 1 })
    escape()
    expect(header("qty").style.width).toBe("200px")
    pointer(edge, "pointerup", { clientX: 150 })
    await settle()
    expect(writes()).toHaveLength(0)
  })

  it("drops a header drag on Escape and does not open the menu on release", async () => {
    mount([tableView])
    const cell = trigger("qty")
    pointer(cell, "pointerdown", { clientX: 300 })
    pointer(cell, "pointermove", { clientX: 700, buttons: 1 })
    escape()
    pointer(cell, "pointerup", { clientX: 700 })
    await settle()
    expect(writes()).toHaveLength(0)
    expect(document.querySelector("[role='menu']")).toBeNull()
  })

  it("ignores a move with no button held", async () => {
    mount([tableView])
    const edge = header("qty").querySelector<HTMLElement>("[role='separator']")!
    pointer(edge, "pointerdown", { clientX: 100 })
    pointer(edge, "pointermove", { clientX: 150, buttons: 0 })
    expect(header("qty").style.width).toBe("200px")
  })
})

describe("a view list that holds ids the view does not show", () => {
  const stored = { ...tableView, visible: ["title", "qty", "old", "ghost", "st"] }

  it("keeps them when a column is hidden", async () => {
    mount([stored])
    openMenu("qty")
    choose("Hide")
    await settle()
    expect(writes()[0]).toMatchObject({ body: { set: { visible: ["title", "old", "ghost", "st"] } } })
  })

  it("keeps them when a column is dragged, and shows the new order at once", async () => {
    const reordered = ["title", "old", "ghost", "st", "qty"]
    mount([stored], { answer: () => ({ ...databaseDto([{ ...stored, visible: reordered }]), updatedAt: LATER }) })
    const cell = trigger("qty")
    pointer(cell, "pointerdown", { clientX: 300 })
    pointer(cell, "pointermove", { clientX: 700, buttons: 1 })
    pointer(cell, "pointerup", { clientX: 700 })
    // The query cache tells the screen on a timer tick.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
    expect([...host.querySelectorAll<HTMLElement>("[role='columnheader']")].map((el) => el.dataset.columnId)).toEqual(["title", "st", "qty"])
    await settle()
    expect(writes()[0]).toMatchObject({ body: { set: { visible: reordered } } })
  })
})

describe("edit properties", () => {
  // The popover may have closed when a dialog took focus, and may still show the panel when it did not.
  const openProperties = () => {
    if (!document.querySelector('[role="dialog"][aria-label="View settings"]')) act(() => byLabel("View settings").click())
    if (document.querySelector("[data-property-id]")) return
    const row = [...document.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.textContent?.startsWith("Edit properties"))!
    act(() => row.click())
  }

  it("toggles page icons from the settings list", async () => {
    mount([tableView])
    act(() => byLabel("View settings").click())
    act(() => document.querySelector<HTMLElement>('[role="switch"][aria-label="Show page icon"]')!.click())
    await settle()

    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { showIcon: false } } })
  })

  it("hides and shows a column from its switch", async () => {
    mount([tableView])
    openProperties()
    act(() => byLabel("Show Pages").click())
    await settle()
    expect(writes()[0]).toMatchObject({ body: { set: { visible: ["title", "st", "when", "ok", "site"] } } })
  })

  it("restores a deleted property", async () => {
    mount([tableView])
    openProperties()
    act(() => byLabel("Restore Old shelf").click())
    await settle()

    expect(writes()[0]).toMatchObject({ method: "PUT", body: { set: { deleted: false } } })
    expect(writes()[0].url).toMatch(/\/properties\/old$/)
  })

  it("deletes a property for good only after the dialog, which says it cannot be undone", async () => {
    mount([tableView])
    openProperties()
    act(() => byLabel("Delete Old shelf permanently").click())

    const dialog = [...document.querySelectorAll<HTMLElement>("[role='dialog']")].find((el) => el.textContent?.includes("Delete Old shelf permanently?"))!
    expect(dialog.textContent).toContain("This cannot be undone.")
    expect(writes()).toHaveLength(0)

    act(() => button("Cancel").click())
    await settle()
    expect(writes()).toHaveLength(0)

    openProperties()
    act(() => byLabel("Delete Old shelf permanently").click())
    act(() => button("Delete permanently").click())
    await settle()
    expect(writes()).toHaveLength(1)
    expect(writes()[0].method).toBe("DELETE")
    expect(writes()[0].url).toMatch(/\/databases\/db\/properties\/old$/)
  })
})

describe("read only", () => {
  it("draws no menu, resize edge, plus or settings", () => {
    mount([tableView], { editable: false })

    expect(header("qty")).not.toBeNull()
    expect(header("qty").querySelector("button")).toBeNull()
    expect(host.querySelector("[role='separator']")).toBeNull()
    expect(host.querySelector('[aria-label="Add property"]')).toBeNull()
    expect(host.querySelector('[aria-label="View settings"]')).toBeNull()
  })
})
