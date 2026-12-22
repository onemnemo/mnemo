// @vitest-environment jsdom

/** The table a database block draws: header, windowed rows, groups, cells and row notices, under StrictMode. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode, createRef } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { notifySubscribers, resetSubscribersForTests } from "@/events/subscribers"
import { EventType } from "@/events/types"
import { useI18nStore } from "@/i18n/store"
import { NoteEditableContext, NoteScrollerContext } from "@/lib/scroller-context"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"
import { ROW_HEIGHT, windowRange } from "./use-window"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const EN = {
  DatabaseUntitled: "Untitled database",
  DatabaseTitleField: "Database name",
  DatabaseRowUntitled: "Untitled",
  DatabaseLoading: "Loading database",
  DatabaseMissing: "This database is not on this device",
  DatabaseLoadFailed: "This database could not be loaded",
  DatabaseRetry: "Try again",
  DatabaseViews: "Views",
  DatabaseViewUntitled: "Untitled view",
  DatabaseViewTable: "Table",
  DatabaseViewBoard: "Board",
  DatabaseLayoutNote: "This layout is not shown here, so only the Name column appears.",
  DatabaseGroupCollapse: "Collapse group",
  DatabaseGroupExpand: "Expand group",
  DatabaseGroupNone: "No value",
  DatabaseGroupNoneNamed: "No {name}",
  DatabaseChecked: "Checked",
  DatabaseUnchecked: "Not checked",
}

const STAMP = "2026-12-05T08:00:00.0000000+00:00"

const properties = [
  { id: "title", name: "Name", type: "title" },
  { id: "qty", name: "Pages", type: "number", config: { decimals: 1 } },
  {
    id: "st",
    name: "Status",
    type: "select",
    config: {
      options: [
        { id: "o1", name: "Reading", color: "blue" },
        { id: "o2", name: "Done", color: "green" },
      ],
    },
  },
  { id: "when", name: "Started", type: "date" },
  { id: "ok", name: "Owned", type: "check" },
  { id: "site", name: "Site", type: "url" },
]

function databaseDto(views: unknown[], extra: Partial<DatabaseDto> = {}): DatabaseDto {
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
    ...extra,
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

const tableView = { id: "v1", name: "All", layout: "table", order: "a" }

let root: Root | null = null
let client: QueryClient
let host: HTMLElement

beforeEach(() => {
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: EN } })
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
  resetSubscribersForTests()
  resetRowsCacheForTests()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useI18nStore.setState({ bundle: {} })
})

function seed(dto: DatabaseDto, rows: DatabaseRowDto[]) {
  client.setQueryData(databaseKey("db"), dto)
  client.setQueryData(databaseRowsKey("db"), rows.map(rowFromDto))
}

function mount(scroller?: React.RefObject<HTMLElement | null>, editable = true) {
  root = createRoot(host)
  const view = <DatabaseView databaseId="db" editable={editable} />
  act(() =>
    root!.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          {scroller ? <NoteScrollerContext value={scroller}>{view}</NoteScrollerContext> : view}
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
}

const rowIds = () => [...host.querySelectorAll<HTMLElement>("[data-row-id]")].map((row) => row.dataset.rowId)
const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
/** Row notices are collected for one animation frame before they are read. */
const frame = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 40)))

describe("windowRange", () => {
  it("covers the viewport with the overscan on both sides and stays inside the list", () => {
    expect(windowRange(1000, 0, 340, 34)).toEqual({ start: 0, end: 24 })
    expect(windowRange(1000, 34 * 100, 340, 34)).toEqual({ start: 90, end: 124 })
    expect(windowRange(50, 34 * 100, 340, 34)).toEqual({ start: 50, end: 50 })
  })
})

describe("DatabaseView", () => {
  it("draws the title line, the view tab, the header and the rows", () => {
    seed(databaseDto([tableView]), [
      rowDto(1, { qty: { t: "number", v: 12 }, st: { t: "select", v: "o1" }, when: { t: "date", v: { start: "2026-03-04" } }, ok: { t: "check", v: true }, site: { t: "url", v: "https://example.com" } }),
      { ...rowDto(2), title: "", emoji: "📚" },
    ])
    mount()

    expect(host.querySelector("[data-database-state]")?.getAttribute("data-database-state")).toBe("ready")
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Database name"]')?.value).toBe("Reading list")
    expect(host.querySelector('[role="tab"]')?.textContent).toBe("All")
    expect([...host.querySelectorAll('[role="columnheader"]')].map((cell) => cell.textContent)).toEqual([
      "Name",
      "Pages",
      "Status",
      "Started",
      "Owned",
      "Site",
    ])
    expect(rowIds()).toEqual(["r1", "r2"])

    const first = host.querySelector('[data-row-id="r1"]')!
    const cells = [...first.querySelectorAll('[role="gridcell"]')].map((cell) => cell.textContent)
    expect(cells[0]).toBe("Row 1")
    expect(cells[1]).toBe("12.0")
    expect(cells[2]).toBe("Reading")
    expect(cells[3]).toBe(new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 2, 4))))
    expect(cells[5]).toBe("https://example.com")
    expect(first.querySelector('[role="checkbox"]')?.getAttribute("data-state")).toBe("checked")
    // An editable table ticks its checkboxes.
    expect(first.querySelector('[role="checkbox"]')?.hasAttribute("data-disabled")).toBe(false)

    const second = host.querySelector('[data-row-id="r2"]')!
    expect(second.textContent).toContain("📚")
    expect(second.textContent).toContain("Untitled")
  })

  it("keeps the fallback line for a layout it does not draw", () => {
    seed(databaseDto([{ id: "v2", name: "Shelf", layout: "calendar", order: "a" }]), [rowDto(1)])
    mount()
    expect(host.querySelector("[data-database-layout-note]")?.textContent).toContain("Name column")
    expect([...host.querySelectorAll('[role="columnheader"]')].map((cell) => cell.textContent)).toEqual(["Name"])
  })

  it("shows the loading state until the rows have arrived", () => {
    client.setQueryData(databaseKey("db"), databaseDto([tableView]))
    mount()
    expect(host.querySelector("[data-database-state]")?.getAttribute("data-database-state")).toBe("loading")
  })

  it("mounts a few rows of ten thousand", () => {
    seed(
      databaseDto([tableView]),
      Array.from({ length: 10_000 }, (_, i) => rowDto(i)),
    )
    mount()
    const mounted = host.querySelectorAll("[data-row-id]").length
    expect(mounted).toBeGreaterThan(0)
    expect(mounted).toBeLessThan(100)
    const body = host.querySelector<HTMLElement>("[data-database-body]")!
    const spacers = [...body.children].filter((child) => child.getAttribute("aria-hidden") === "true")
    expect(spacers).toHaveLength(2)
  })

  describe("scrolling", () => {
    function rig() {
      const scroller = document.createElement("div")
      document.body.appendChild(scroller)
      Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 340 })
      const ref = createRef<HTMLElement>() as { current: HTMLElement | null }
      ref.current = scroller
      // The table starts 100 px down the scroller's content.
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        const top = this === scroller ? 0 : "databaseBody" in this.dataset ? 100 - scroller.scrollTop : 0
        return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) }
      })
      return { scroller, ref }
    }

    it("does not scroll a pressed cell into view, and does when the keys move on from it", () => {
      seed(
        databaseDto([tableView]),
        Array.from({ length: 100 }, (_, i) => rowDto(i)),
      )
      const { scroller, ref } = rig()
      mount(ref)
      // The tenth row starts below the bottom of the view.
      const cell = host.querySelector('[data-row-id="r9"] [role="gridcell"]')!
      act(() => {
        cell.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
        window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }))
      })
      expect(host.querySelector('[data-row-id="r9"] [data-active]')).not.toBeNull()
      expect(scroller.scrollTop).toBe(0)

      act(() => {
        host.querySelector('[role="grid"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
      })
      expect(host.querySelector('[data-row-id="r10"] [data-active]')).not.toBeNull()
      expect(scroller.scrollTop).toBeGreaterThan(0)
      scroller.remove()
    })

    it("follows a pressed cell when its row later moves out of view", async () => {
      const rows = Array.from({ length: 100 }, (_, i) => rowDto(i))
      seed(databaseDto([tableView]), rows)
      const { scroller, ref } = rig()
      mount(ref)
      const cell = host.querySelector('[data-row-id="r2"] [role="gridcell"]')!
      await act(async () => {
        cell.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
        window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }))
      })
      expect(scroller.scrollTop).toBe(0)

      await act(async () => {
        seed(
          databaseDto([tableView]),
          rows.map((row, i) => (i === 2 ? { ...row, sortKey: "999999" } : row)),
        )
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      expect(scroller.scrollTop).toBeGreaterThan(0)
      scroller.remove()
    })

    it("brings an active row that was scrolled away back before its menu opens", async () => {
      seed(
        databaseDto([tableView]),
        Array.from({ length: 100 }, (_, i) => rowDto(i)),
      )
      const { scroller, ref } = rig()
      mount(ref)
      const scrollTo = (top?: number) =>
        act(async () => {
          if (top !== undefined) scroller.scrollTop = top
          scroller.dispatchEvent(new Event("scroll"))
        })
      await act(async () => {
        host.querySelector('[data-row-id="r2"] [role="gridcell"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
        window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }))
      })
      await scrollTo(ROW_HEIGHT * 60)
      expect(host.querySelector('[data-row-id="r2"]')).toBeNull()

      act(() => {
        host.querySelector('[role="grid"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }))
      })
      await scrollTo()
      expect(host.querySelector('[data-row-id="r2"]')).not.toBeNull()
      expect(document.querySelector("[role='menu']")).not.toBeNull()
      scroller.remove()
    })

    it("mounts the slice under the scroller's position", () => {
      seed(
        databaseDto([tableView]),
        Array.from({ length: 10_000 }, (_, i) => rowDto(i)),
      )
      const { scroller, ref } = rig()
      mount(ref)
      expect(rowIds()[0]).toBe("r0")

      act(() => {
        scroller.scrollTop = ROW_HEIGHT * 500 + 100
        scroller.dispatchEvent(new Event("scroll"))
      })
      const ids = rowIds()
      expect(ids.length).toBeLessThan(100)
      expect(ids[0]).toBe("r490")
      expect(ids.at(-1)).toBe("r522")
      expect(ids).toContain("r500")
      expect(ids).not.toContain("r0")
      scroller.remove()
    })
  })

  describe("groups", () => {
    const grouped = { ...tableView, group: { propertyId: "st" } }
    const rows = [
      rowDto(1, { st: { t: "select", v: "o1" } }),
      rowDto(2, { st: { t: "select", v: "o1" } }),
      rowDto(3, { st: { t: "select", v: "o2" } }),
      rowDto(4),
    ]

    it("draws a header row for each group and hides a collapsed group's rows", () => {
      seed(databaseDto([grouped]), rows)
      mount()
      const headers = [...host.querySelectorAll<HTMLElement>("[data-group-key]")]
      expect(headers.map((header) => header.dataset.groupKey)).toEqual(["none", "opt:o1", "opt:o2"])
      const reading = host.querySelector('[data-group-key="opt:o1"]')!
      expect(reading.textContent).toBe("Reading2")
      expect(host.querySelector('[data-group-key="none"]')?.textContent).toBe("No Status1")
      expect(rowIds()).toHaveLength(4)

      act(() => host.querySelector<HTMLButtonElement>('[data-group-key="opt:o1"] button')!.click())
      expect(rowIds()).toEqual(["r4", "r3"])
      expect(host.querySelector('[data-group-key="opt:o1"] button')?.getAttribute("aria-expanded")).toBe("false")

      act(() => host.querySelector<HTMLButtonElement>('[data-group-key="opt:o1"] button')!.click())
      expect(rowIds()).toHaveLength(4)
    })

    it("keeps a collapsed group collapsed when the table is mounted again", () => {
      seed(databaseDto([grouped]), rows)
      mount()
      act(() => host.querySelector<HTMLButtonElement>('[data-group-key="opt:o1"] button')!.click())
      act(() => root?.unmount())
      root = null
      host.replaceChildren()

      mount()
      expect(host.querySelector('[data-group-key="opt:o1"] button')?.getAttribute("aria-expanded")).toBe("false")
      expect(host.querySelector('[data-group-key="opt:o2"] button')?.getAttribute("aria-expanded")).toBe("true")
    })
  })

  describe("the open view", () => {
    const board = { id: "v2", name: "By status", layout: "board", order: "b", group: { propertyId: "st" } }
    const remount = () => {
      act(() => root?.unmount())
      root = null
      host.replaceChildren()
      mount()
    }
    const selectedTab = () => host.querySelector('[role="tab"][aria-selected="true"]')?.textContent
    const openBoard = () => act(() => [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) => tab.textContent === "By status")!.click())

    it("is the one that was open last when the database is mounted again", () => {
      seed(databaseDto([tableView, board]), [rowDto(1)])
      mount()
      expect(selectedTab()).toBe("All")
      openBoard()
      remount()
      expect(selectedTab()).toBe("By status")
    })

    it("is the first view once the last one is gone", () => {
      seed(databaseDto([tableView, board]), [rowDto(1)])
      mount()
      openBoard()
      client.setQueryData(databaseKey("db"), databaseDto([tableView]))
      remount()
      expect(selectedTab()).toBe("All")
    })
  })

  it("renames the database from its title when the field is left", async () => {
    seed(databaseDto([tableView]), [rowDto(1)])
    mount()
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ ...databaseDto([tableView]), title: "Shelf" }), { status: 200, headers: { "Content-Type": "application/json" } })),
    )
    vi.stubGlobal("fetch", fetchMock)
    const field = host.querySelector<HTMLInputElement>('input[aria-label="Database name"]')!
    act(() => field.focus())
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Shelf")
      field.dispatchEvent(new Event("input", { bubbles: true }))
    })
    act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })))
    act(() => field.blur())
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

    const call = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([url]) => String(url).endsWith("/databases/db/title"))
    expect(call?.[1].method).toBe("PUT")
    expect(JSON.parse(String(call?.[1].body))).toEqual({ title: "Shelf" })
  })

  it("keeps the old title when Escape leaves the title field", async () => {
    seed(databaseDto([tableView]), [rowDto(1)])
    mount()
    const fetchMock = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })))
    vi.stubGlobal("fetch", fetchMock)
    const field = host.querySelector<HTMLInputElement>('input[aria-label="Database name"]')!
    act(() => field.focus())
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Typed")
      field.dispatchEvent(new Event("input", { bubbles: true }))
    })
    act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })))
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

    expect(fetchMock).not.toHaveBeenCalled()
    expect(field.value).toBe("Reading list")
  })

  describe("row notices", () => {
    function stubRow(answer: () => Response) {
      const fetchMock = vi.fn(() => Promise.resolve(answer()))
      vi.stubGlobal("fetch", fetchMock)
      return fetchMock
    }
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

    it("reads a changed row again and writes its new title into the list", async () => {
      seed(databaseDto([tableView]), [rowDto(1), rowDto(2)])
      mount()
      const fetchMock = stubRow(() => json(200, { ...rowDto(1), title: "Renamed", updatedAt: "2026-12-05T09:00:00.0000000+00:00" }))

      act(() => notifySubscribers({ type: EventType.NoteChanged, data: { noteId: "r1", ver: 2, kind: "metadata", origin: "this-window" } } as never))
      await frame()
      await tick()
      await tick()

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(host.querySelector('[data-row-id="r1"]')?.textContent).toContain("Renamed")
      expect(host.querySelector('[data-row-id="r2"]')?.textContent).toContain("Row 2")
    })

    it("ignores a note that is not a row", async () => {
      seed(databaseDto([tableView]), [rowDto(1)])
      mount()
      const fetchMock = stubRow(() => json(200, rowDto(1)))
      act(() => notifySubscribers({ type: EventType.NoteChanged, data: { noteId: "elsewhere", ver: 1, kind: "content", origin: null } } as never))
      await tick()
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it("drops a row whose note was trashed", async () => {
      seed(databaseDto([tableView]), [rowDto(1), rowDto(2)])
      mount()
      stubRow(() => json(404, { error: "unknown_row" }))
      act(() => notifySubscribers({ type: EventType.NoteChanged, data: { noteId: "r1", ver: 2, kind: "deleted", origin: null } } as never))
      await frame()
      await tick()
      await tick()
      expect(rowIds()).toEqual(["r2"])
    })

    it("reads exactly one row for the window's own notice and nothing else", async () => {
      seed(databaseDto([tableView]), [rowDto(1), rowDto(2)])
      mount()
      const fetchMock = stubRow(() => json(200, rowDto(1)))
      act(() => notifySubscribers({ type: EventType.NoteChanged, data: { noteId: "r1", ver: 3, kind: "content", origin: "this-window" } } as never))
      await frame()
      await tick()
      await tick()
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(String((fetchMock.mock.calls as unknown[][])[0][0])).toMatch(/\/rows\/r1$/)
    })
  })
})

describe("editable", () => {
  function probe(editable: boolean | null, hostEditable: boolean) {
    seed(databaseDto([tableView]), [rowDto(1)])
    root = createRoot(host)
    act(() =>
      root!.render(
        <StrictMode>
          <QueryClientProvider client={client}>
            <NoteEditableContext value={editable}>
              <DatabaseView databaseId="db" editable={hostEditable} />
            </NoteEditableContext>
          </QueryClientProvider>
        </StrictMode>,
      ),
    )
    return host.querySelector("[data-database-state]")?.hasAttribute("data-database-editable")
  }

  it("reads false for a trashed note whose view was built editable", () => {
    expect(probe(false, true)).toBe(false)
  })

  it("falls back to the prop outside a note surface", () => {
    expect(probe(null, true)).toBe(true)
  })
})
