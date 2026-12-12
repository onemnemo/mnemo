// @vitest-environment jsdom

/** `useSetRowTitle`: the title shows in the cached row at once, no rows are read again, a failure puts it back. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DatabaseRowDto } from "@/api/types"

import { databaseRowKey, databaseRowsKey, rowFromDto, useSetRowTitle, type DatabaseRow } from "./api"
import { fetchRowsMerged, resetRowsCacheForTests } from "./rows-cache"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const dto = (id: string): DatabaseRowDto => ({
  noteId: id,
  title: `Title ${id}`,
  emoji: null,
  createdAt: STAMP,
  modifiedAt: null,
  updatedAt: STAMP,
  sortKey: id,
  values: {},
  held: false,
})

let client: QueryClient
let root: Root | null = null
let host: HTMLElement
let fetchMock: ReturnType<typeof vi.fn>
let setTitle: ReturnType<typeof useSetRowTitle>

function Probe() {
  setTitle = useSetRowTitle()
  return null
}

function mount(children: ReactNode = <Probe />) {
  root = createRoot(host)
  act(() => root!.render(<StrictMode><QueryClientProvider client={client}>{children}</QueryClientProvider></StrictMode>))
}

const titles = () => client.getQueryData<DatabaseRow[]>(databaseRowsKey("db"))?.map((row) => row.title)
const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  client.setQueryData(databaseRowsKey("db"), [dto("a"), dto("b")].map(rowFromDto))
  client.setQueryData(databaseRowKey("db", "a"), rowFromDto(dto("a")))
  host = document.createElement("div")
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  host.remove()
  client.clear()
  resetRowsCacheForTests()
  vi.unstubAllGlobals()
})

describe("useSetRowTitle", () => {
  it("shows the title in the cached row before the host answers, and keeps updatedAt", async () => {
    let answer: (response: Response) => void = () => undefined
    fetchMock = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)))
    vi.stubGlobal("fetch", fetchMock)
    mount()

    act(() => setTitle.mutate({ databaseId: "db", noteId: "a", title: "New" }))
    expect(titles()).toEqual(["New", "Title b"])
    expect(client.getQueryData<DatabaseRow>(databaseRowKey("db", "a"))?.title).toBe("New")
    expect(client.getQueryData<DatabaseRow[]>(databaseRowsKey("db"))?.[0].updatedAt).toBe(STAMP)

    answer(new Response(null, { status: 204 }))
    await tick()
    expect(titles()).toEqual(["New", "Title b"])
  })

  it("does not read the rows again", async () => {
    fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })))
    vi.stubGlobal("fetch", fetchMock)
    mount()
    const refetch = vi.spyOn(client, "refetchQueries")

    act(() => setTitle.mutate({ databaseId: "db", noteId: "a", title: "New" }))
    await tick()
    await tick()

    const urls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(urls).toHaveLength(2)
    expect(urls[1]).toMatch(/\/notes\/a$/)
    expect(urls[0]).toMatch(/\/notes\/a\/title$/)
    expect(urls.some((url) => url.includes("/databases/"))).toBe(false)
    // invalidateQueries refetches through refetchQueries, so only the list of rows is checked: the
    // block's short page is read again on purpose.
    const rowsKey = databaseRowsKey("db")
    const listRefetches = refetch.mock.calls.filter(([filters]) => {
      const key = filters?.queryKey
      return key !== undefined && key.length === rowsKey.length && key.every((part, i) => part === rowsKey[i])
    })
    expect(listRefetches).toHaveLength(0)
    expect(client.getQueryState(databaseRowsKey("db"))?.isInvalidated).toBeFalsy()
  })

  it("puts the old title back when the write fails", async () => {
    fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: "nope" }), { status: 500, headers: { "Content-Type": "application/json" } })))
    vi.stubGlobal("fetch", fetchMock)
    mount()

    act(() => setTitle.mutate({ databaseId: "db", noteId: "a", title: "New" }))
    await tick()
    await tick()
    expect(titles()).toEqual(["Title a", "Title b"])
    expect(client.getQueryData<DatabaseRow>(databaseRowKey("db", "a"))?.title).toBe("Title a")
  })

  it("leaves a newer title alone when an older write fails", async () => {
    fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: "nope" }), { status: 500, headers: { "Content-Type": "application/json" } })))
    vi.stubGlobal("fetch", fetchMock)
    mount()

    act(() => setTitle.mutate({ databaseId: "db", noteId: "a", title: "First" }))
    client.setQueryData<DatabaseRow[]>(databaseRowsKey("db"), (rows) => rows?.map((row) => (row.noteId === "a" ? { ...row, title: "Second" } : row)))
    await tick()
    await tick()
    expect(titles()?.[0]).toBe("Second")
  })

  it("keeps the new title against a list fetch that began before the write, and yields to a later fetch", async () => {
    fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })))
    vi.stubGlobal("fetch", fetchMock)
    mount()
    let answer: (rows: DatabaseRow[]) => void = () => undefined
    const early = fetchRowsMerged(client, "db", databaseRowsKey("db"), () => new Promise<DatabaseRow[]>((resolve) => (answer = resolve)))

    act(() => setTitle.mutate({ databaseId: "db", noteId: "a", title: "New" }))
    answer([dto("a"), dto("b")].map(rowFromDto))
    expect((await early).map((row) => row.title)).toEqual(["New", "Title b"])
    await tick()

    const later = await fetchRowsMerged(client, "db", databaseRowsKey("db"), () =>
      Promise.resolve([{ ...dto("a"), title: "From host" }, dto("b")].map(rowFromDto)),
    )
    expect(later.map((row) => row.title)).toEqual(["From host", "Title b"])
  })
})
