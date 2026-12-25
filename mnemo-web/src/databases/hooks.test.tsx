// @vitest-environment jsdom

/** The row cache, the pending-edit overlay and the hooks over them, against a fake host. */

import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"

import {
  databaseKey,
  databaseRowKey,
  databaseRowQueryOptions,
  databaseRowsKey,
  databasesKey,
  useCreateDatabaseRow,
  useDeleteDatabaseProperty,
  useDuplicateDatabaseRow,
  useAddDatabaseView,
  useDuplicateDatabaseView,
  useMoveDatabaseRow,
  useSetDatabaseCells,
  type WritableCell,
} from "./api"
import { useDatabaseRows, useDatabaseView } from "./hooks"
import { resetRowsCacheForTests, rowsCacheEntriesForTests } from "./rows-cache"
import { getPending, pendingEntriesForTests, resetPendingForTests } from "./rows-overlay"

vi.mock("./view/engine", async (original) => {
  const actual = await original<typeof import("./view/engine")>()
  return { ...actual, runView: vi.fn(actual.runView) }
})

import { compareRowOrder, runView } from "./view/engine"

interface Hold {
  release: () => void
}

interface FakeHost {
  rows: DatabaseRowDto[]
  calls: string[]
  /** `late` applies a write to the host when the request is released, so a read meanwhile sees the state before it. */
  hold: (match: string, options?: { fail?: boolean; late?: boolean }) => Hold
  count: (label: string) => number
}

const text = (value: string): WritableCell => ({ kind: "text", tag: "text", value })
const wireText = (value: string) => ({ t: "text", v: value })

function rowDto(noteId: string, sortKey: string, values: Record<string, unknown> = {}): DatabaseRowDto {
  return {
    noteId,
    title: noteId,
    emoji: null,
    createdAt: "2026-12-05T08:00:00.0000000+00:00",
    modifiedAt: null,
    updatedAt: "2026-12-05T09:00:00.0000000+00:00",
    sortKey,
    values,
    held: false,
  }
}

const databaseDto: DatabaseDto = {
  id: "d1",
  title: "Tasks",
  placement: "page",
  hostNoteId: "host",
  isLive: true,
  properties: [
    { id: "p1", name: "Notes", type: "text" },
    { id: "pe", name: "Last edited", type: "edited" },
  ],
  views: [{ id: "v1", name: "All", layout: "table", order: "a", sorts: [{ id: "s1", propertyId: "pe", direction: "desc" }] }],
  createdAt: "2026-12-05T08:00:00.0000000+00:00",
  updatedAt: "2026-12-05T08:00:00.0000000+00:00",
}

/** A host in memory. Each request is answered from the state at the time it arrives, but a held one is delivered later. */
function installHost(initial: DatabaseRowDto[]): FakeHost {
  const host: FakeHost = {
    rows: initial.map((row) => ({ ...row })),
    calls: [],
    hold: () => ({ release: () => undefined }),
    count: (label) => host.calls.filter((call) => call === label).length,
  }
  const holds: { match: string; fail: boolean; late: boolean; used: boolean; gate: Promise<void>; release: () => void }[] = []
  let clock = 0
  let created = 0

  host.hold = (match, options) => {
    let release = () => undefined as void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    holds.push({ match, fail: options?.fail ?? false, late: options?.late ?? false, used: false, gate, release })
    return { release }
  }

  const stamp = () => `2026-12-05T10:00:00.${String(++clock).padStart(7, "0")}+00:00`
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET"
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {}
      const cells = /\/rows\/([^/]+)\/cells$/.exec(url)
      const position = /\/rows\/([^/]+)\/position$/.exec(url)
      const single = /\/rows\/[^/]+$/.test(url)
      const duplicate = /\/rows\/([^/]+)\/duplicate$/.exec(url)
      const label = duplicate ? "POST duplicate" : /\/properties\/[^/]+$/.test(url) ? `${method} property` : cells ? "PUT cells" : position ? "PUT position" : /\/rows$/.test(url) ? `${method} rows` : single ? `${method} row` : `${method} other`
      host.calls.push(label)

      const taken = holds.find((candidate) => !candidate.used && label.includes(candidate.match))
      if (taken) taken.used = true

      const respond = (): Response => {
        let response: Response
        if (taken?.fail) {
          response = json(500, { error: "boom" })
        } else if (cells && method === "PUT") {
          const row = host.rows.find((candidate) => candidate.noteId === decodeURIComponent(cells[1]))!
          const set = (body.set ?? {}) as Record<string, unknown>
          row.values = { ...row.values, ...set }
          for (const propertyId of (body.clear ?? []) as string[]) delete row.values[propertyId]
          row.updatedAt = stamp()
          response = json(200, row)
        } else if (position && method === "PUT") {
          const row = host.rows.find((candidate) => candidate.noteId === decodeURIComponent(position[1]))!
          const previousKey = row.orders?.[body.viewId as string] ?? null
          row.orders = { ...row.orders, [body.viewId as string]: body.beforeRowId === "n2" ? "b" : body.beforeRowId ? "d" : "m" }
          response = json(200, { row, previousKey })
        } else if (duplicate && method === "POST") {
          const source = host.rows.find((candidate) => candidate.noteId === decodeURIComponent(duplicate[1]))!
          const row = { ...structuredClone(source), noteId: `copy${++created}`, sortKey: "b", updatedAt: stamp() }
          host.rows.push(row)
          response = json(200, row)
        } else if ((/\/views\/v1\/duplicate$/.test(url) || /\/views$/.test(url)) && method === "POST") {
          const from = url.endsWith("/duplicate") ? "v1" : (body.orderFromViewId as string | undefined)
          for (const row of host.rows) if (from && row.orders?.[from]) row.orders = { ...row.orders, v2: row.orders[from] }
          response = json(200, { ...databaseDto, views: [...databaseDto.views, { id: "v2", name: "All", layout: "table", order: "b" }], updatedAt: stamp() })
        } else if (/\/properties\/[^/]+$/.test(url) && method === "DELETE") {
          const propertyId = decodeURIComponent(url.split("/").at(-1)!)
          for (const row of host.rows) delete row.values[propertyId]
          response = json(200, { ...databaseDto, updatedAt: stamp() })
        } else if (/\/rows$/.test(url) && method === "POST") {
          const row = rowDto(`new${++created}`, "b")
          row.updatedAt = stamp()
          host.rows.push(row)
          response = json(200, row)
        } else if (/\/rows$/.test(url)) {
          const sorted = [...host.rows].sort((a, b) => (a.sortKey === b.sortKey ? (a.noteId < b.noteId ? -1 : 1) : a.sortKey < b.sortKey ? -1 : 1))
          response = json(200, structuredClone(sorted.filter((row) => !row.held)))
        } else if (/\/rows\/[^/]+$/.test(url)) {
          const row = host.rows.find((candidate) => candidate.noteId === decodeURIComponent(url.split("/").at(-1)!))
          response = row && !row.held ? json(200, structuredClone(row)) : json(404, { error: "unknown_row" })
        } else {
          response = json(200, databaseDto)
        }
        return response
      }

      if (taken?.late) {
        await taken.gate
        return respond()
      }
      const response = respond()
      if (taken) await taken.gate
      return response
    }),
  )
  return host
}

let root: Root | null = null
let client: QueryClient

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Probe<T>({ use, out }: { use: () => T; out: { current: T | undefined } }) {
  out.current = use()
  return null
}

function mount<T>(use: () => T): { current: T | undefined } {
  const out: { current: T | undefined } = { current: undefined }
  root = createRoot(document.createElement("div"))
  act(() =>
    root!.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <Probe use={use} out={out} />
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
  return out
}

const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

async function until(check: () => boolean): Promise<void> {
  const deadline = performance.now() + 5000
  while (performance.now() < deadline) {
    if (check()) return
    await tick()
  }
  throw new Error("The condition never held.")
}

/** The row the screen has open in a peek, if any. */
let peeked: string | undefined

function useAll() {
  return {
    row: useQuery(databaseRowQueryOptions("d1", peeked)),
    view: useDatabaseRows("d1"),
    set: useSetDatabaseCells(),
    create: useCreateDatabaseRow(),
    move: useMoveDatabaseRow(),
    removeProperty: useDeleteDatabaseProperty(),
    duplicate: useDuplicateDatabaseRow(),
  }
}

type Screen = { current: ReturnType<typeof useAll> | undefined }

const cell = (screen: Screen, noteId: string, propertyId = "p1") => {
  const value = screen.current?.view.rows?.find((row) => row.noteId === noteId)?.values[propertyId]
  return value && value.kind === "text" ? value.value : undefined
}
/** The rows in the order of view v1, which every move here is made in. */
const ids = (screen: Screen) =>
  screen.current?.view.rows && [...screen.current.view.rows].sort((a, b) => compareRowOrder(a, b, "v1")).map((row) => row.noteId)

async function mountLoaded(): Promise<Screen> {
  const screen = mount(useAll)
  await until(() => screen.current?.view.rows !== undefined)
  return screen
}

const edit = (screen: Screen, value: string, propertyId = "p1", noteId = "n1") =>
  act(() => {
    screen.current!.set.mutate({ databaseId: "d1", noteId, set: { [propertyId]: text(value) } })
  })

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } })
})

afterEach(async () => {
  // Let a follow-up fetch finish, so the module state below has nothing left to hold.
  await tick()
  await tick()
  act(() => root?.unmount())
  root = null
  client.clear()
  vi.unstubAllGlobals()
  peeked = undefined
  const left = { cache: rowsCacheEntriesForTests(), overlay: pendingEntriesForTests() }
  resetRowsCacheForTests()
  resetPendingForTests()
  expect(left).toEqual({ cache: 0, overlay: 0 })
})

const base = () => [
  rowDto("n1", "a", { p1: wireText("one"), p2: wireText("two") }),
  rowDto("n2", "c", { p1: wireText("second") }),
]

describe("optimistic cell writes", () => {
  it("shows the value at once and keeps the stored row after the answer", async () => {
    const host = installHost(base())
    const slow = host.hold("PUT cells")
    const screen = await mountLoaded()

    await edit(screen, "changed")
    await until(() => cell(screen, "n1") === "changed")
    expect(getPending("d1")).toHaveLength(1)

    slow.release()
    await until(() => getPending("d1").length === 0)
    expect(cell(screen, "n1")).toBe("changed")
    expect(host.count("GET rows")).toBe(1)
  })

  it("rolls back only the cell that failed", async () => {
    const host = installHost(base())
    const failing = host.hold("PUT cells", { fail: true })
    const gate = host.hold("PUT cells")
    const screen = await mountLoaded()

    await edit(screen, "bad", "p1")
    await edit(screen, "good", "p2")
    await until(() => cell(screen, "n1", "p2") === "good")
    failing.release()
    gate.release()
    await until(() => getPending("d1").length === 0 && host.count("GET rows") === 2)
    await until(() => cell(screen, "n1") === "one")
    expect(cell(screen, "n1", "p2")).toBe("good")
  })

  it("keeps the second of two edits to one cell when the first fails", async () => {
    const host = installHost(base())
    const first = host.hold("PUT cells", { fail: true })
    const second = host.hold("PUT cells")
    const screen = await mountLoaded()

    await edit(screen, "first")
    await edit(screen, "second")
    first.release()
    await until(() => getPending("d1").length === 1)
    expect(cell(screen, "n1")).toBe("second")

    second.release()
    await until(() => getPending("d1").length === 0)
    await until(() => host.count("GET rows") === 2)
    expect(cell(screen, "n1")).toBe("second")
  })

  it("does not let a late older answer overwrite a newer edit, and never shows the old value", async () => {
    const host = installHost(base())
    const first = host.hold("PUT cells")
    const second = host.hold("PUT cells")
    const screen = await mountLoaded()

    await edit(screen, "first")
    await edit(screen, "second")
    expect(cell(screen, "n1")).toBe("second")
    second.release()
    await until(() => getPending("d1").length === 0)
    expect(cell(screen, "n1")).toBe("second")

    first.release()
    await tick()
    await tick()
    expect(cell(screen, "n1")).toBe("second")
    expect(host.rows[0].updatedAt).toBe(screen.current!.view.rows![0].updatedAt)
  })

  it("keeps a pending value through a refetch that lands mid-edit, and the newer row after it", async () => {
    const host = installHost(base())
    const slowPut = host.hold("PUT cells")
    const screen = await mountLoaded()
    const before = screen.current!.view.rows![0].updatedAt

    await edit(screen, "changed")
    await until(() => host.count("PUT cells") === 1)
    const slowGet = host.hold("GET rows")
    // The refetch is answered from the host as it is after the edit, so make it older by holding a snapshot.
    const stale = structuredClone(host.rows)
    host.rows = stale.map((row) => (row.noteId === "n1" ? { ...row, values: { ...row.values, p1: wireText("one") }, updatedAt: before } : row))
    await act(async () => {
      void client.invalidateQueries({ queryKey: databasesKey })
    })
    await until(() => host.count("GET rows") === 2)

    slowGet.release()
    await tick()
    expect(cell(screen, "n1")).toBe("changed")

    slowPut.release()
    await until(() => getPending("d1").length === 0)
    expect(cell(screen, "n1")).toBe("changed")
    expect(screen.current!.view.rows![0].updatedAt).not.toBe(before)
  })

  it("removes a row whose answer says it is held", async () => {
    const host = installHost(base())
    const screen = await mountLoaded()
    host.rows[0].held = true

    await edit(screen, "x")
    await until(() => getPending("d1").length === 0)
    expect(ids(screen)).toEqual(["n2"])
    expect(host.count("GET rows")).toBe(1)
  })

  it("keeps a pending value when another window's notice refetches mid-edit", async () => {
    // The write reaches the host only on release, so the refetch reads the row as it was before the edit.
    const host = installHost(base())
    const slow = host.hold("PUT cells", { late: true })
    const screen = await mountLoaded()

    await edit(screen, "mine")
    await act(async () => {
      void client.invalidateQueries({ queryKey: databasesKey })
    })
    await until(() => host.count("GET rows") === 2)
    await until(() => client.getQueryState(databaseRowsKey("d1"))?.fetchStatus === "idle")
    expect(host.rows[0].values.p1).toEqual(wireText("one"))
    expect(cell(screen, "n1")).toBe("mine")

    slow.release()
    await until(() => getPending("d1").length === 0)
    expect(cell(screen, "n1")).toBe("mine")
  })

  it("sorts by Last edited after a cell edit, from the answer's updatedAt", async () => {
    installHost(base())
    const views = mount(() => ({ ...useAll(), result: useDatabaseView("d1", "v1", { search: "", hideEmptyDefault: false }) }))
    const order = () => views.current?.result.result?.groups[0].rows.map((row) => row.noteId)
    await until(() => order() !== undefined)
    expect(order()).toEqual(["n1", "n2"])

    await act(async () => {
      views.current!.set.mutate({ databaseId: "d1", noteId: "n2", set: { p1: text("again") } })
    })
    await until(() => getPending("d1").length === 0)
    await until(() => order()?.[0] === "n2")
  })
})

describe("create and move", () => {
  it("insert at the sort position with no list refetch", async () => {
    const host = installHost(base())
    const screen = await mountLoaded()

    await act(async () => {
      screen.current!.create.mutate({ databaseId: "d1" })
    })
    await until(() => ids(screen)?.length === 3)
    expect(ids(screen)).toEqual(["n1", "new1", "n2"])

    await act(async () => {
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v1" })
    })
    await until(() => ids(screen)?.[2] === "n1")
    expect(ids(screen)).toEqual(["new1", "n2", "n1"])
    expect(host.count("GET rows")).toBe(1)
  })

  it("orders rows with one sort key by note id", async () => {
    installHost([rowDto("n2", "b"), rowDto("n1", "a")])
    const screen = await mountLoaded()

    await act(async () => {
      screen.current!.create.mutate({ databaseId: "d1" })
    })
    await until(() => ids(screen)?.length === 3)
    expect(ids(screen)).toEqual(["n1", "n2", "new1"])
  })

  it("keeps a moved row in its new place when a refetch begun before the move lands after it", async () => {
    const host = installHost(base())
    const screen = await mountLoaded()
    const slowGet = host.hold("GET rows")
    await act(async () => {
      void client.invalidateQueries({ queryKey: databasesKey })
    })
    await until(() => host.count("GET rows") === 2)

    await act(async () => {
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v1" })
    })
    await until(() => ids(screen)?.[1] === "n1")
    expect(ids(screen)).toEqual(["n2", "n1"])

    slowGet.release()
    await tick()
    await tick()
    expect(ids(screen)).toEqual(["n2", "n1"])
  })

  it("keeps a row created while a list fetch was running", async () => {
    const host = installHost(base())
    const screen = await mountLoaded()
    const slowGet = host.hold("GET rows")
    await act(async () => {
      void client.invalidateQueries({ queryKey: databasesKey })
    })
    await until(() => host.count("GET rows") === 2)

    await act(async () => {
      screen.current!.create.mutate({ databaseId: "d1" })
    })
    await until(() => ids(screen)?.includes("new1") === true)
    slowGet.release()
    await until(() => host.count("GET rows") === 3)
    await until(() => client.getQueryState(databaseRowsKey("d1"))?.fetchStatus === "idle")
    expect(ids(screen)).toContain("new1")
  })

  it("keeps a row created while the first load was running", async () => {
    const host = installHost(base())
    const firstGet = host.hold("GET rows")
    const followUp = host.hold("GET rows")
    const screen = mount(useAll)
    await until(() => host.count("GET rows") === 1)

    await act(async () => {
      screen.current!.create.mutate({ databaseId: "d1" })
    })
    await until(() => host.rows.length === 3 && getPending("d1").length === 0 && screen.current!.create.isSuccess)
    firstGet.release()
    await until(() => ids(screen) !== undefined)
    expect(ids(screen)).toEqual(["n1", "new1", "n2"])

    await until(() => host.count("GET rows") === 2)
    followUp.release()
    await until(() => client.getQueryState(databaseRowsKey("d1"))?.fetchStatus === "idle")
    expect(ids(screen)).toEqual(["n1", "new1", "n2"])
  })

  it("reads the list again when a write outlived a fetch that left the row out", async () => {
    const host = installHost(base())
    const slowPut = host.hold("PUT cells")
    const screen = await mountLoaded()

    await edit(screen, "late")
    await until(() => host.count("PUT cells") === 1)
    host.rows = host.rows.filter((row) => row.noteId !== "n1")
    const trashRefetch = host.hold("GET rows")
    await act(async () => {
      void client.invalidateQueries({ queryKey: databasesKey })
    })
    await until(() => host.count("GET rows") === 2)

    slowPut.release()
    await until(() => getPending("d1").length === 0)
    trashRefetch.release()
    await until(() => host.count("GET rows") === 3)
    await until(() => ids(screen)?.includes("n1") === false)
    expect(ids(screen)).toEqual(["n2"])
  })

  it("drops a cached row the fetch leaves out when nothing wrote it here", async () => {
    const host = installHost(base())
    const screen = await mountLoaded()

    host.rows = host.rows.filter((row) => row.noteId !== "n2")
    await act(async () => {
      void client.invalidateQueries({ queryKey: databasesKey })
    })
    await until(() => ids(screen)?.length === 1)
    expect(ids(screen)).toEqual(["n1"])
    expect(host.count("GET rows")).toBe(2)
  })
})

describe("sort key ownership", () => {
  it("keeps the moved place when a cells answer with the same updatedAt lands after the move answer", async () => {
    const host = installHost(base())
    const slowPut = host.hold("PUT cells")
    const screen = await mountLoaded()

    await edit(screen, "changed")
    await until(() => host.count("PUT cells") === 1)
    await act(async () => {
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v1" })
    })
    await until(() => ids(screen)?.[1] === "n1")
    expect(screen.current!.view.rows!.find((row) => row.noteId === "n1")!.orders.v1).toBe("m")

    slowPut.release()
    await until(() => getPending("d1").length === 0)
    expect(ids(screen)).toEqual(["n2", "n1"])
    expect(cell(screen, "n1")).toBe("changed")
  })

  it("keeps the place in each view when moves of a row in two views are answered in reverse order", async () => {
    const host = installHost([rowDto("n1", "a"), rowDto("n2", "c")])
    const first = host.hold("PUT position")
    const second = host.hold("PUT position")
    const screen = await mountLoaded()

    await act(async () => {
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v1" })
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v2", beforeRowId: "n3" })
    })
    await until(() => host.count("PUT position") === 2)
    second.release()
    await tick()
    first.release()
    await until(() => screen.current!.view.rows!.find((row) => row.noteId === "n1")!.orders.v1 === "m")

    expect(screen.current!.view.rows!.find((row) => row.noteId === "n1")!.orders).toEqual({ v1: "m", v2: "d" })
    expect(rowsCacheEntriesForTests()).toBe(0)
  })

  it("ignores the answer of a move when a later move of the row was sent", async () => {
    const host = installHost([rowDto("n1", "a"), rowDto("n2", "c"), rowDto("n3", "e")])
    const firstMove = host.hold("PUT position")
    const secondMove = host.hold("PUT position")
    const screen = await mountLoaded()

    await act(async () => {
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v1" })
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v1", beforeRowId: "n3" })
    })
    await until(() => host.count("PUT position") === 2)
    secondMove.release()
    await until(() => ids(screen)?.[1] === "n1")
    expect(ids(screen)).toEqual(["n2", "n1", "n3"])

    firstMove.release()
    await tick()
    await tick()
    expect(ids(screen)).toEqual(["n2", "n1", "n3"])
  })

  it("ignores a stale move answer after later moves of the row have settled", async () => {
    const host = installHost([rowDto("n1", "a"), rowDto("n2", "c"), rowDto("n3", "e")])
    const moveA = host.hold("PUT position")
    const screen = await mountLoaded()

    await act(async () => {
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v1" })
    })
    await until(() => host.count("PUT position") === 1)
    await act(async () => {
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v1", beforeRowId: "n3" })
    })
    await until(() => ids(screen)?.[1] === "n1")
    const moveC = host.hold("PUT position")
    await act(async () => {
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v1", beforeRowId: "n2" })
    })
    await until(() => host.count("PUT position") === 3)

    moveA.release()
    await tick()
    await tick()
    expect(ids(screen)).toEqual(["n2", "n1", "n3"])
    moveC.release()
    await until(() => ids(screen)?.[0] === "n1")
    expect(ids(screen)).toEqual(["n1", "n2", "n3"])
  })

  it("does not read the list again when a write landed during a fetch that already carries it", async () => {
    const host = installHost(base())
    const screen = await mountLoaded()
    const lateGet = host.hold("GET rows", { late: true })
    await act(async () => {
      void client.invalidateQueries({ queryKey: databasesKey })
    })
    await until(() => host.count("GET rows") === 2)

    await edit(screen, "same")
    await until(() => getPending("d1").length === 0)
    lateGet.release()
    await until(() => client.getQueryState(databaseRowsKey("d1"))?.fetchStatus === "idle")
    await tick()
    await tick()
    expect(host.count("GET rows")).toBe(2)
    expect(cell(screen, "n1")).toBe("same")
  })

  it("reads the list again when a later fetched copy has the sort key from before a local move", async () => {
    const host = installHost(base())
    const screen = await mountLoaded()
    host.rows[0].updatedAt = "2026-12-05T11:00:00.0000000+00:00"
    const slowGet = host.hold("GET rows")
    await act(async () => {
      void client.invalidateQueries({ queryKey: databasesKey })
    })
    await until(() => host.count("GET rows") === 2)
    // The move is answered with the older stamp the row had before the other window edited it.
    host.rows[0].updatedAt = "2026-12-05T09:00:00.0000000+00:00"

    await act(async () => {
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v1" })
    })
    await until(() => ids(screen)?.[1] === "n1")
    host.rows[0].updatedAt = "2026-12-05T11:00:00.0000000+00:00"
    slowGet.release()
    await until(() => host.count("GET rows") === 3)
    await until(() => client.getQueryState(databaseRowsKey("d1"))?.fetchStatus === "idle")
    // The screen updates one timer after the cache.
    await until(() => ids(screen)?.[0] === "n2")
    expect(ids(screen)).toEqual(["n2", "n1"])
  })
})

describe("a new view", () => {
  const orderIn = (screen: { current: ReturnType<typeof useAll> | undefined }, viewId: string) =>
    [...screen.current!.view.rows!].sort((a, b) => compareRowOrder(a, b, viewId)).map((row) => row.noteId)

  async function mountMoved() {
    const host = installHost([rowDto("n1", "a"), rowDto("n2", "c")])
    client.setQueryData(databaseKey("d1"), databaseDto)
    const screen = mount(() => ({ ...useAll(), add: useAddDatabaseView(), duplicateView: useDuplicateDatabaseView("d1") }))
    await until(() => screen.current?.view.rows !== undefined)
    await act(async () => {
      screen.current!.move.mutate({ databaseId: "d1", noteId: "n1", viewId: "v1" })
    })
    await until(() => ids(screen)?.[1] === "n1")
    return { host, screen }
  }

  it("shows the order of the view it copies at once, and keeps it when a read from before the copy lands", async () => {
    const { host, screen } = await mountMoved()
    const stale = host.hold("GET rows")
    await act(async () => {
      void client.invalidateQueries({ queryKey: databaseRowsKey("d1"), exact: true })
    })
    await until(() => host.count("GET rows") === 2)
    const fresh = host.hold("GET rows", { late: true })

    await act(async () => {
      await screen.current!.duplicateView.mutateAsync({ databaseId: "d1", viewId: "v1" })
    })
    // The screen hears of a cache change one timer later. Both reads are still held here.
    await until(() => orderIn(screen, "v2")[0] === "n2")

    stale.release()
    fresh.release()
    await until(() => host.count("GET rows") === 3 && client.isFetching() === 0)
    await tick()
    expect(orderIn(screen, "v2")).toEqual(["n2", "n1"])
    expect(screen.current!.view.rows!.find((row) => row.noteId === "n1")!.orders).toEqual({ v1: "m", v2: "m" })
  })

  it("sends the open view and copies its order when a view is added", async () => {
    const { host, screen } = await mountMoved()
    const read = host.hold("GET rows")

    await act(async () => {
      await screen.current!.add.mutateAsync({ databaseId: "d1", name: "Table", layout: "table", orderFromViewId: "v1" })
    })

    await until(() => orderIn(screen, "v2")[0] === "n2")
    expect(orderIn(screen, "v2")).toEqual(["n2", "n1"])
    await until(() => host.count("GET rows") === 2)
    read.release()
    await until(() => client.isFetching() === 0)
  })
})

describe("the single row", () => {
  const openPeek = async () => {
    peeked = "n1"
    const screen = await mountLoaded()
    await until(() => screen.current?.row.data !== undefined)
    return screen
  }
  const peekedValue = (screen: Screen) => {
    const value = screen.current?.row.data?.values.p1
    return value && value.kind === "text" ? value.value : undefined
  }

  it("keeps the newer value when a refetch begun before the answer lands after it", async () => {
    const host = installHost(base())
    const screen = await openPeek()
    const olderGet = host.hold("GET row")
    await act(async () => {
      void client.invalidateQueries({ queryKey: databaseRowKey("d1", "n1") })
    })
    await until(() => host.count("GET row") === 2)

    await edit(screen, "changed")
    await until(() => getPending("d1").length === 0)
    expect(peekedValue(screen)).toBe("changed")

    olderGet.release()
    await until(() => host.count("GET row") === 3)
    await until(() => client.getQueryState(databaseRowKey("d1", "n1"))?.fetchStatus === "idle")
    expect(peekedValue(screen)).toBe("changed")
  })

  it("is not read again when a write landed during a fetch that already carries it", async () => {
    const host = installHost(base())
    const screen = await openPeek()
    const lateGet = host.hold("GET row", { late: true })
    await act(async () => {
      void client.invalidateQueries({ queryKey: databaseRowKey("d1", "n1") })
    })
    await until(() => host.count("GET row") === 2)

    await edit(screen, "same")
    await until(() => getPending("d1").length === 0)
    lateGet.release()
    await until(() => client.getQueryState(databaseRowKey("d1", "n1"))?.fetchStatus === "idle")
    await tick()
    await tick()
    expect(host.count("GET row")).toBe(2)
    expect(peekedValue(screen)).toBe("same")
  })

  it("stays and is marked when an answer says the row is held", async () => {
    const host = installHost(base())
    const screen = await openPeek()
    host.rows[0].held = true

    await edit(screen, "x")
    await until(() => getPending("d1").length === 0)
    expect(client.getQueryData<DatabaseRowDto>(databaseRowKey("d1", "n1"))?.held).toBe(true)
  })

  it("is read again with the list when a write fails", async () => {
    const host = installHost(base())
    const failing = host.hold("PUT cells", { fail: true })
    const screen = await openPeek()

    await edit(screen, "bad")
    await until(() => host.count("PUT cells") === 1)
    failing.release()
    await until(() => host.count("GET row") === 2 && host.count("GET rows") === 2)
    await until(() => getPending("d1").length === 0)
    expect(peekedValue(screen)).toBe("one")
  })
})

describe("useDatabaseView", () => {
  it("runs the engine with the viewer's zone and the UI locale", async () => {
    installHost(base())
    useI18nStore.setState({ language: "nb" })
    const views = mount(() => useDatabaseView("d1", "v1", { search: "q", hideEmptyDefault: true }))
    await until(() => views.current?.result !== undefined)

    const call = vi.mocked(runView).mock.calls.at(-1)![0]
    expect(call.zone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
    expect(call.locale).toBe("nb-NO")
    expect(call.search).toBe("q")
    expect(views.current?.status).toBe("success")

    // Then every read fails.
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })))
    await act(() => client.invalidateQueries({ queryKey: databaseKey("d1") }))
    await until(() => client.getQueryState(databaseRowsKey("d1"))?.status === "error" && client.getQueryState(databaseKey("d1"))?.status === "error")
    await tick()
    expect(views.current?.status).toBe("success")
    expect(views.current?.result).toBeDefined()
    useI18nStore.setState({ language: "en" })
  })
})

describe("removing a property for good", () => {
  it("reads the rows again so they lose the key, and writes the database", async () => {
    const host = installHost(base())
    const screen = await mountLoaded()
    expect(cell(screen, "n1", "p2")).toBe("two")

    await act(async () => {
      screen.current!.removeProperty.mutate({ databaseId: "d1", propertyId: "p2" })
    })
    await until(() => cell(screen, "n1", "p2") === undefined)

    expect(host.rows[0].values).toEqual({ p1: wireText("one") })
    expect(host.count("DELETE property")).toBe(1)
    expect(client.getQueryData<DatabaseDto>(databaseKey("d1"))?.updatedAt).toMatch(/^2026-12-05T10:/)
  })
})

describe("duplicating a row", () => {
  it("puts the copy into the cached rows at once, in its place and with the same cells", async () => {
    const host = installHost(base())
    const screen = await mountLoaded()

    await act(async () => {
      screen.current!.duplicate.mutate({ databaseId: "d1", noteId: "n1" })
    })
    await until(() => ids(screen)?.includes("copy1") === true)

    expect(ids(screen)).toEqual(["n1", "copy1", "n2"])
    expect(cell(screen, "copy1")).toBe("one")
    expect(cell(screen, "copy1", "p2")).toBe("two")
    expect(host.count("POST duplicate")).toBe(1)
    expect(host.count("GET rows")).toBe(1)
  })
})
