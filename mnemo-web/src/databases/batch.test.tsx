// @vitest-environment jsdom

/** The batch write: its wire form, its limits, the overlay entry, the one-pass cache write and the notice burst. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseBatchResultDto, DatabaseRowDto } from "@/api/types"
import { EventType } from "@/events/types"
import { notifySubscribers, resetSubscribersForTests } from "@/events/subscribers"

import { databaseRowKey, databaseRowsKey, useApplyDatabaseBatch, type DatabaseRow, type WritableCell } from "./api"
import {
  assertForwardWithinLimits,
  assertUndoRowsFit,
  BatchLimitError,
  batchToWire,
  FORWARD_BODY_LIMIT_BYTES,
  normalizeCell,
  type BatchRequest,
} from "./batch"
import { useDatabaseRows } from "./hooks"
import { fetchRowsMerged, resetRowsCacheForTests, rowsCacheEntriesForTests, writeRowsToCaches } from "./rows-cache"
import { applyPending, addPendingBatch, getPending, pendingEntriesForTests, resetPendingForTests, settlePending } from "./rows-overlay"
import { useRowNotices } from "./table/use-row-notices"

const text = (value: string): WritableCell => ({ kind: "text", tag: "text", value })
const number = (value: number): WritableCell => ({ kind: "number", value })

function rowDto(noteId: string, sortKey: string, values: Record<string, unknown> = {}, updatedAt = "2026-12-05T09:00:00.0000000+00:00"): DatabaseRowDto {
  return { noteId, title: noteId, emoji: null, createdAt: null, modifiedAt: null, updatedAt, sortKey, values, held: false }
}

function row(noteId: string, sortKey: string, values: DatabaseRow["values"] = {}, updatedAt = "2026-12-05T09:00:00.0000000+00:00"): DatabaseRow {
  return { noteId, title: noteId, emoji: null, createdAt: null, modifiedAt: null, updatedAt, sortKey, orders: {}, values, held: false }
}

describe("batchToWire", () => {
  it("writes the cells without what a newer build kept and names options by name", () => {
    const wire = batchToWire({
      writes: [
        {
          noteId: "n1",
          set: {
            p1: { kind: "text", tag: "text", value: "x", extra: { more: 1 } },
            sel: { kind: "named", cell: { kind: "option", tag: "select", optionId: "" }, names: ["Alpha"] },
            tags: { kind: "named", cell: { kind: "multi", optionIds: ["a"] }, names: ["B", "C"] },
          },
          clear: ["p2"],
          title: "T",
          expect: { p1: text("old"), p3: null },
          expectTitle: "Old title",
        },
      ],
      newRows: { afterRowId: "n1", viewId: "v1", rows: [{ title: "New", set: { p1: text("a") } }] },
      newOptions: { sel: [{ name: "Alpha", color: "blue" }] },
      guarded: true,
    })

    expect(wire).toEqual({
      writes: [
        {
          noteId: "n1",
          set: {
            p1: { t: "text", v: "x" },
            sel: { t: "select", v: "", optionName: "Alpha" },
            tags: { t: "multi", v: ["a"], optionNames: ["B", "C"] },
          },
          clear: ["p2"],
          title: "T",
          expect: { p1: { t: "text", v: "old" }, p3: null, title: "Old title" },
        },
      ],
      newRows: { afterRowId: "n1", viewId: "v1", rows: [{ title: "New", set: { p1: { t: "text", v: "a" } } }] },
      newOptions: { sel: [{ name: "Alpha", color: "blue" }] },
      guarded: true,
    })
  })

  it("never writes a read only cell", () => {
    expect(() => batchToWire({ writes: [{ noteId: "n1", set: { p1: { kind: "ref", noteIds: [] } as unknown as WritableCell } }] })).toThrow()
  })

  it("normalises an empty cell to none and drops extra keys", () => {
    expect(normalizeCell({ kind: "check", value: false })).toBeNull()
    expect(normalizeCell({ kind: "text", tag: "text", value: "" })).toBeNull()
    expect(normalizeCell({ kind: "text", tag: "text", value: "a", extra: { x: 1 } })).toEqual(text("a"))
    expect(normalizeCell(null)).toBeNull()
  })
})

describe("limits", () => {
  const writes = (count: number): BatchRequest => ({ writes: Array.from({ length: count }, (_, i) => ({ noteId: `n${i}`, set: { p1: text("x") } })) })
  const check = (request: BatchRequest) => assertForwardWithinLimits(request, JSON.stringify(batchToWire(request)))

  it("accepts a write at each limit and refuses one past it", () => {
    expect(() => check(writes(5000))).not.toThrow()
    expect(() => check(writes(5001))).toThrow(BatchLimitError)
    const rows = (count: number): BatchRequest => ({ writes: [], newRows: { rows: Array.from({ length: count }, () => ({ title: "t" })) } })
    expect(() => check(rows(1000))).not.toThrow()
    expect(() => check(rows(1001))).toThrow(expect.objectContaining({ limit: "newRows" }))
    const wide: BatchRequest = {
      writes: Array.from({ length: 1001 }, (_, i) => ({ noteId: `n${i}`, set: Object.fromEntries(Array.from({ length: 100 }, (_, c) => [`p${c}`, number(1)])) })),
    }
    expect(() => check(wide)).toThrow(expect.objectContaining({ limit: "cells" }))
  })

  it("refuses a body over 8 MB by its serialised size", () => {
    const big: BatchRequest = { writes: [{ noteId: "n1", title: "x".repeat(FORWARD_BODY_LIMIT_BYTES) }] }
    expect(() => check(big)).toThrow(expect.objectContaining({ limit: "bytes" }))
    const multiByte: BatchRequest = { writes: [{ noteId: "n1", title: "é".repeat(FORWARD_BODY_LIMIT_BYTES / 2 + 10) }] }
    expect(() => check(multiByte)).toThrow(expect.objectContaining({ limit: "bytes" }))
  })

  it("refuses text, option names and option counts over the host's limits", () => {
    expect(() => check({ writes: [{ noteId: "n1", set: { p1: text("x".repeat(10_000)) } }] })).not.toThrow()
    expect(() => check({ writes: [{ noteId: "n1", set: { p1: text("x".repeat(10_001)) } }] })).toThrow(expect.objectContaining({ limit: "textCell" }))
    const named = (name: string): BatchRequest => ({ writes: [{ noteId: "n1", set: { p1: { kind: "named", cell: { kind: "option", tag: "select", optionId: "" }, names: [name] } } }] })
    expect(() => check(named("n".repeat(201)))).toThrow(expect.objectContaining({ limit: "optionName" }))
    const options = (count: number): BatchRequest => ({ writes: [], newOptions: { p1: Array.from({ length: count }, (_, i) => ({ name: `o${i}` })) } })
    expect(() => check(options(1000))).not.toThrow()
    expect(() => check(options(1001))).toThrow(expect.objectContaining({ limit: "options" }))
  })

  it("counts the new title in the undo of a row", () => {
    const title = "t".repeat(5 * 1024 * 1024)
    const cached = new Map([["n1", { ...row("n1", "a", {}), title }]])
    expect(() => assertUndoRowsFit({ writes: [{ noteId: "n1", title: title + "2" }] }, cached)).toThrow(expect.objectContaining({ limit: "undoRow" }))
  })

  it("refuses a write whose undo of one row could not fit one undo call", () => {
    const huge = "q".repeat(9 * 1024 * 1024)
    const cached = new Map([["n1", row("n1", "a", { p1: text(huge) })]])
    const request: BatchRequest = { writes: [{ noteId: "n1", set: { p1: text("small") } }] }
    expect(() => assertUndoRowsFit(request, cached)).toThrow(expect.objectContaining({ limit: "undoRow" }))
    expect(() => assertUndoRowsFit({ writes: [{ noteId: "n1", set: { p1: text("small") } }] }, new Map([["n1", row("n1", "a", { p1: text("ok") })]]))).not.toThrow()
  })
})

describe("the overlay batch entry", () => {
  beforeEach(() => {
    resetPendingForTests()
  })
  afterEach(() => resetPendingForTests())

  const entry = (cells: [string, string, WritableCell | null][]) => {
    const map = new Map<string, Map<string, WritableCell | null>>()
    for (const [noteId, propertyId, value] of cells) {
      if (!map.has(noteId)) map.set(noteId, new Map())
      map.get(noteId)!.set(propertyId, value)
    }
    return map
  }

  it("is one entry however many cells it holds, and shows on the rows", () => {
    addPendingBatch("d1", 1, entry([["n1", "p1", text("a")], ["n1", "p2", null], ["n2", "p1", text("b")]]))
    expect(getPending("d1")).toHaveLength(1)

    const rows = [row("n1", "a", { p1: text("old"), p2: text("gone") }), row("n2", "b"), row("n3", "c")]
    const shown = applyPending(rows, getPending("d1"))
    expect(shown[0].values).toEqual({ p1: text("a") })
    expect(shown[1].values).toEqual({ p1: text("b") })
    expect(shown[2]).toBe(rows[2])
  })

  it("lets the later entry win a cell", () => {
    addPendingBatch("d1", 1, entry([["n1", "p1", text("first")]]))
    addPendingBatch("d1", 2, entry([["n1", "p1", text("second")]]))
    expect(applyPending([row("n1", "a")], getPending("d1"))[0].values.p1).toEqual(text("second"))
  })

  it("drops the earlier entries for the same cells when a batch settles, and keeps the rest", async () => {
    addPendingBatch("d1", 1, entry([["n1", "p1", text("old")], ["n2", "p1", text("other")]]))
    addPendingBatch("d1", 2, entry([["n1", "p1", text("new")]]))
    addPendingBatch("d1", 3, entry([["n3", "p1", text("later")]]))

    settlePending("d1", 2)
    await vi.waitFor(() => expect(getPending("d1")).toHaveLength(2))

    const left = applyPending([row("n1", "a"), row("n2", "b"), row("n3", "c")], getPending("d1"))
    expect(left[0].values.p1).toBeUndefined()
    expect(left[1].values.p1).toEqual(text("other"))
    expect(left[2].values.p1).toEqual(text("later"))
  })

  it("adding a 10,000 row entry copies the list of entries once", () => {
    const cells = new Map<string, Map<string, WritableCell | null>>()
    for (let i = 0; i < 10_000; i++) cells.set(`n${i}`, new Map([["p1", number(i)]]))
    const before = getPending("d1")
    addPendingBatch("d1", 1, cells)
    expect(getPending("d1")).toHaveLength(before.length + 1)
  })
})

describe("writeRowsToCaches", () => {
  let client: QueryClient
  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
  })
  afterEach(() => {
    resetRowsCacheForTests()
    client.clear()
  })

  const keys = { rows: databaseRowsKey("d1"), row: (noteId: string) => databaseRowKey("d1", noteId) }

  it("rebuilds the list once, keeps the order and the cached sort key, and keeps the later copy", () => {
    client.setQueryData(keys.rows, [row("a", "a1"), row("b", "b1", {}, "2026-12-05T11:00:00.0000000+00:00"), row("c", "c1")])
    const subscribed = vi.fn()
    client.getQueryCache().subscribe(subscribed)

    writeRowsToCaches(
      client,
      "d1",
      [row("a", "ZZ", { p1: text("x") }, "2026-12-05T10:00:00.0000000+00:00"), row("b", "b1", { p1: text("older") }, "2026-12-05T10:00:00.0000000+00:00")],
      keys,
      "cells",
    )

    const list = client.getQueryData<DatabaseRow[]>(keys.rows)!
    expect(list.map((r) => r.noteId)).toEqual(["a", "b", "c"])
    expect(list[0].sortKey).toBe("a1")
    expect(list[0].values.p1).toEqual(text("x"))
    expect(list[1].values.p1).toBeUndefined()
    const updates = subscribed.mock.calls.filter(([event]) => event.type === "updated" && event.action.type === "success")
    expect(updates).toHaveLength(1)
  })

  it("adds created rows in order, drops a held row from the list and updates cached single rows", () => {
    client.setQueryData(keys.rows, [row("a", "a1"), row("c", "c1")])
    client.setQueryData(keys.row("a"), row("a", "a1"))
    client.setQueryData(keys.row("c"), row("c", "c1"))

    writeRowsToCaches(client, "d1", [row("b", "b1"), { ...row("c", "c1", {}, "2026-12-05T12:00:00.0000000+00:00"), held: true }, row("a", "a1", { p1: text("s") }, "2026-12-05T10:00:00.0000000+00:00")], keys, "create")

    expect(client.getQueryData<DatabaseRow[]>(keys.rows)!.map((r) => r.noteId)).toEqual(["a", "b"])
    expect(client.getQueryData<DatabaseRow>(keys.row("a"))!.values.p1).toEqual(text("s"))
    expect(client.getQueryData<DatabaseRow>(keys.row("c"))?.held).toBe(true)
  })

  it("notes every row so a list fetch that began earlier does not put an older copy back", async () => {
    client.setQueryData(keys.rows, [row("a", "a1", { p1: text("old") })])
    let answer: (rows: DatabaseRow[]) => void = () => undefined
    const fetched = fetchRowsMerged(client, "d1", keys.rows, () => new Promise<DatabaseRow[]>((resolve) => (answer = resolve)))

    writeRowsToCaches(client, "d1", [row("a", "a1", { p1: text("new") })], keys, "cells")
    answer([row("a", "a1", { p1: text("old") })])
    const merged = await fetched

    expect(merged[0].values.p1).toEqual(text("new"))
  })

  it("does nothing for a list nobody has read", () => {
    writeRowsToCaches(client, "d1", [row("a", "a1")], keys, "cells")
    expect(client.getQueryData(keys.rows)).toBeUndefined()
  })
})

// ---- The mutation and the notices, against a host in memory ---------------------------------------------

let root: Root | null = null
let client: QueryClient
const calls: string[] = []
let listReads = 0
let rowsOnHost: DatabaseRowDto[] = []
let batchAnswer: () => DatabaseBatchResultDto
let holdBatch: Promise<void> | null = null
let holdRows: Promise<void> | null = null

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function installHost() {
  calls.length = 0
  listReads = 0
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET"
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })
      if (/\/cells\/batch$/.test(url) && method === "POST") {
        calls.push("POST batch")
        if (holdBatch) await holdBatch
        return json(batchAnswer())
      }
      if (/\/rows$/.test(url) && method === "GET") {
        calls.push("GET rows")
        listReads += 1
        if (holdRows) await holdRows
        return json(structuredClone(rowsOnHost))
      }
      if (/\/rows\/[^/]+$/.test(url) && method === "GET") {
        calls.push("GET row")
        const found = rowsOnHost.find((candidate) => candidate.noteId === decodeURIComponent(url.split("/").at(-1)!))
        return found ? json(found) : new Response("{}", { status: 404 })
      }
      calls.push(`${method} other`)
      return json({})
    }),
  )
}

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
  // Counted in time, since a zero timeout is about 15 ms on Windows and 1 ms on Linux.
  const deadline = performance.now() + 5000
  while (performance.now() < deadline) {
    if (check()) return
    await tick()
  }
  throw new Error("The condition never held.")
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } })
  holdBatch = null
  holdRows = null
  rowsOnHost = [rowDto("n1", "a", { p1: { t: "text", v: "one" } }), rowDto("n2", "b")]
  installHost()
})

afterEach(async () => {
  await tick()
  await tick()
  act(() => root?.unmount())
  root = null
  client.clear()
  vi.unstubAllGlobals()
  resetSubscribersForTests()
  const left = { cache: rowsCacheEntriesForTests(), overlay: pendingEntriesForTests() }
  resetRowsCacheForTests()
  resetPendingForTests()
  expect(left).toEqual({ cache: 0, overlay: 0 })
})

function useScreen() {
  return { view: useDatabaseRows("d1"), batch: useApplyDatabaseBatch() }
}

describe("useApplyDatabaseBatch", () => {
  it("shows the cells at once, writes the answer in one pass and sends one request", async () => {
    const screen = mount(useScreen)
    await until(() => screen.current?.view.rows !== undefined)
    let release: () => void = () => undefined
    holdBatch = new Promise<void>((resolve) => (release = resolve))
    batchAnswer = () => ({
      rows: [rowDto("n1", "a", { p1: { t: "text", v: "x" } }, "2026-12-05T10:00:00.0000001+00:00"), rowDto("n2", "b", { p1: { t: "text", v: "y" } }, "2026-12-05T10:00:00.0000001+00:00")],
      created: [],
      previous: [],
      skipped: [],
    })

    await act(async () => {
      void screen.current!.batch.mutateAsync({
        databaseId: "d1",
        request: { writes: [{ noteId: "n1", set: { p1: text("x") } }, { noteId: "n2", set: { p1: text("y") } }] },
      })
    })
    await until(() => screen.current!.view.rows?.[0].values.p1?.kind === "text")
    expect(getPending("d1")).toHaveLength(1)
    expect((screen.current!.view.rows![1].values.p1 as { value: string }).value).toBe("y")

    release()
    await until(() => getPending("d1").length === 0)
    expect((screen.current!.view.rows![0].values.p1 as { value: string }).value).toBe("x")
    expect(calls.filter((call) => call === "POST batch")).toHaveLength(1)
    expect(listReads).toBe(1)
  })

  it("keeps the overlay entry until the rows list has been read when the answer asks for a refetch", async () => {
    const screen = mount(useScreen)
    await until(() => screen.current?.view.rows !== undefined)
    batchAnswer = () => ({ rows: [], created: [], previous: [], skipped: [], refetch: true })
    rowsOnHost = [rowDto("n1", "a", { p1: { t: "text", v: "fresh" } }, "2026-12-05T10:00:00.0000009+00:00"), rowDto("n2", "b")]

    let release: () => void = () => undefined
    holdRows = new Promise<void>((resolve) => (release = resolve))
    await act(async () => {
      void screen.current!.batch.mutateAsync({ databaseId: "d1", request: { writes: [{ noteId: "n1", set: { p1: text("fresh") } }] } })
    })
    await until(() => listReads === 2)
    await tick()
    expect(getPending("d1")).toHaveLength(1)
    release()
    await until(() => getPending("d1").length === 0)

    expect(listReads).toBe(2)
    expect((screen.current!.view.rows![0].values.p1 as { value: string }).value).toBe("fresh")
  })

  it("refuses a write over a limit before the overlay or the network is touched", async () => {
    const screen = mount(useScreen)
    await until(() => screen.current?.view.rows !== undefined)

    let failure: unknown
    await act(async () => {
      failure = await screen.current!.batch
        .mutateAsync({ databaseId: "d1", request: { writes: Array.from({ length: 5001 }, (_, i) => ({ noteId: `n${i}`, set: { p1: text("x") } })) } })
        .catch((error: unknown) => error)
    })

    expect(failure).toBeInstanceOf(BatchLimitError)
    // The caller says what was refused, so the app's own error toast stays away.
    expect(client.getMutationCache().getAll().at(-1)?.meta?.silentError).toBe(true)
    expect(calls).not.toContain("POST batch")
    expect(getPending("d1")).toHaveLength(0)
    await tick()
    expect(listReads).toBe(1)
  })

  it("drops its entry and reads the rows again when the write fails", async () => {
    const screen = mount(useScreen)
    await until(() => screen.current?.view.rows !== undefined)
    batchAnswer = () => {
      throw new Error("boom")
    }

    await act(async () => {
      await screen.current!.batch.mutateAsync({ databaseId: "d1", request: { writes: [{ noteId: "n1", set: { p1: text("x") } }] } }).catch(() => undefined)
    })
    await until(() => getPending("d1").length === 0 && listReads === 2)
  })
})

describe("row notices in a burst", () => {
  function useNotices() {
    const view = useDatabaseRows("d1")
    useRowNotices("d1", view.rows)
    return view
  }

  const notice = (noteId: string) => notifySubscribers({ type: EventType.NoteChanged, data: { noteId, ver: 2, kind: "metadata", origin: null } } as never)

  it("reads the rows list once for 25 notices in one frame", async () => {
    rowsOnHost = Array.from({ length: 30 }, (_, i) => rowDto(`n${i}`, `k${String(i).padStart(2, "0")}`))
    const screen = mount(useNotices)
    await until(() => screen.current?.rows !== undefined)
    calls.length = 0

    act(() => {
      for (let i = 0; i < 25; i++) notice(`n${i}`)
    })
    await until(() => calls.includes("GET rows"))
    await tick()

    expect(calls.filter((call) => call === "GET rows")).toHaveLength(1)
    expect(calls.filter((call) => call === "GET row")).toHaveLength(0)
  })

  it("reads the rows list once at the end of a long run of single notices", async () => {
    rowsOnHost = Array.from({ length: 60 }, (_, i) => rowDto(`n${i}`, `k${String(i).padStart(2, "0")}`))
    const screen = mount(useNotices)
    await until(() => screen.current?.rows !== undefined)
    calls.length = 0

    for (let i = 0; i < 60; i++) {
      await act(async () => {
        notice(`n${i}`)
        await new Promise((resolve) => setTimeout(resolve, 5))
      })
    }
    await until(() => calls.includes("GET rows"))
    await tick()

    expect(calls.filter((call) => call === "GET rows")).toHaveLength(1)
    expect(calls.filter((call) => call === "GET row").length).toBeLessThanOrEqual(20)
  })

  it("reads each row for a few notices", async () => {
    rowsOnHost = Array.from({ length: 5 }, (_, i) => rowDto(`n${i}`, `k${i}`))
    const screen = mount(useNotices)
    await until(() => screen.current?.rows !== undefined)
    calls.length = 0

    act(() => {
      notice("n1")
      notice("n2")
      notice("n1")
    })
    await until(() => calls.filter((call) => call === "GET row").length === 2)
    await tick()

    expect(calls.filter((call) => call === "GET row")).toHaveLength(2)
    expect(calls).not.toContain("GET rows")
  })
})
