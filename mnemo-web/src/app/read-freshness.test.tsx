// @vitest-environment jsdom

import { QueryClientProvider, useQuery, type QueryClient } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const api = vi.hoisted(() => ({ apiFetch: vi.fn(), apiSend: vi.fn(), apiFetchExpecting: vi.fn() }))
vi.mock("@/api/client", async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }))

const { apiFetchExpecting } = await vi.importActual<typeof import("@/api/client")>("@/api/client")
const { queryClient } = await import("@/app/query-client")
const { noteKey, noteListKey, noteQueryOptions, useNoteChangeCommitter, useNoteContentCommitter } = await import("@/notes/api")
const { useLibraryData } = await import("@/library/api")
const { invalidateLibrary } = await import("@/library/keys")
const { deckQueryOptions } = await import("@/flashcards/deck/api")
const { mindmapQueryOptions } = await import("@/mindmap/api")
const { useOverviewBoard, layoutKey } = await import("@/overview/api")
const { gradeCard, endSession } = await import("@/flashcards/session/api")

let calls: string[]

const useNoteRead = () => useQuery(noteQueryOptions("n1"))
const useDeckRead = () => useQuery(deckQueryOptions("d1"))
const useMapRead = () => useQuery(mindmapQueryOptions("m1"))

beforeEach(() => {
  queryClient.clear()
  calls = []
  api.apiFetch.mockImplementation((path: string) => {
    calls.push(path)
    if (path.startsWith("/notes/")) return Promise.resolve({ id: "n1", ver: 3, blocks: [] })
    if (path.startsWith("/mindmaps/")) return Promise.resolve({ id: "m1", revision: 2 })
    if (path.startsWith("/library/")) return Promise.resolve([])
    if (path === "/overview/layout") return Promise.resolve(null)
    return Promise.resolve({ id: "d1" })
  })
  api.apiSend.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

// Mounts a reader as a page would. Waits for its reads and unmounts it again.
async function visit(read: () => unknown, client: QueryClient = queryClient): Promise<void> {
  function Reader() {
    read()
    return null
  }
  const root = createRoot(document.createElement("div"))
  await act(async () => {
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <Reader />
        </QueryClientProvider>
      </StrictMode>,
    )
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  act(() => root.unmount())
}

const readers: Array<[string, () => unknown, string, () => void]> = [
  ["a note", useNoteRead, "/notes/n1", () => void queryClient.invalidateQueries({ queryKey: ["notes"] })],
  ["a deck summary", useDeckRead, "/decks/d1", () => void queryClient.invalidateQueries({ queryKey: ["flashcards"] })],
  ["a map", useMapRead, "/mindmaps/m1", () => void queryClient.invalidateQueries({ queryKey: ["mindmap"] })],
  ["the library", useLibraryData, "/library/items", () => invalidateLibrary(queryClient)],
  ["the Overview board", useOverviewBoard, "/overview/layout", () => void queryClient.invalidateQueries({ queryKey: layoutKey })],
]

describe("coming back to a page", () => {
  it.each(readers)("reads %s once while it is fresh", async (_name, read, path) => {
    await visit(read)
    await visit(read)

    expect(calls.filter((call) => call === path)).toHaveLength(1)
  })

  it.each(readers)("reads %s again after its writers invalidate it", async (_name, read, path, invalidate) => {
    await visit(read)
    invalidate()
    await visit(read)

    expect(calls.filter((call) => call === path)).toHaveLength(2)
  })
})

describe("writes that the page cache does not see", () => {
  it("a graded card makes the deck read again on the next visit", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ sessionId: "s" }), { status: 200 }))))
    const read = useDeckRead
    await visit(read)

    api.apiFetchExpecting.mockImplementationOnce(apiFetchExpecting)
    await gradeCard("s", { cardId: "c", grade: "good", revision: 0 })
    await visit(read)

    expect(calls.filter((call) => call === "/decks/d1")).toHaveLength(2)
  })

  it("a failed grade still makes the deck read again, since the host may have saved it", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("", { status: 500 }))))
    const read = useDeckRead
    await visit(read)

    api.apiFetchExpecting.mockImplementationOnce(apiFetchExpecting)
    await gradeCard("s", { cardId: "c", grade: "good", revision: 0 }).catch(() => undefined)
    await visit(read)

    expect(calls.filter((call) => call === "/decks/d1")).toHaveLength(2)
  })

  it("ending a session makes the deck read again", async () => {
    const read = useDeckRead
    await visit(read)

    await endSession("s")
    await visit(read)

    expect(calls.filter((call) => call === "/decks/d1")).toHaveLength(2)
  })

  it.each(["Stale", "NotFound"] as const)("a %s autosave makes the note read again on the next open", async (outcome) => {
    api.apiFetchExpecting.mockResolvedValue({ status: 409, data: { outcome, ver: 9 } })
    const read = useNoteRead
    await visit(read)

    let commit: ReturnType<typeof useNoteContentCommitter> | undefined
    await visit(function useCapture() {
      commit = useNoteContentCommitter()
    })
    await commit!("n1", { baseVer: 3, requestId: "r", blocks: [] })
    await visit(read)

    expect(calls.filter((call) => call === "/notes/n1")).toHaveLength(2)
  })

  it("a failed autosave makes the note read again on the next open", async () => {
    api.apiFetchExpecting.mockRejectedValue(new Error("offline"))
    const read = useNoteRead
    await visit(read)

    let commit: ReturnType<typeof useNoteContentCommitter> | undefined
    await visit(function useCapture() {
      commit = useNoteContentCommitter()
    })
    await expect(commit!("n1", { baseVer: 3, requestId: "r", blocks: [] })).rejects.toThrow("offline")
    await visit(read)

    expect(calls.filter((call) => call === "/notes/n1")).toHaveLength(2)
  })

  it("an applied autosave keeps the note fresh and holds the saved blocks", async () => {
    api.apiFetchExpecting.mockResolvedValue({ status: 200, data: { outcome: "Applied", ver: 4 } })
    const read = useNoteRead
    await visit(read)

    let commit: ReturnType<typeof useNoteContentCommitter> | undefined
    await visit(function useCapture() {
      commit = useNoteContentCommitter()
    })
    await commit!("n1", { baseVer: 3, requestId: "r", blocks: [{ id: "b" }] })
    await visit(read)

    expect(calls.filter((call) => call === "/notes/n1")).toHaveLength(1)
    expect(queryClient.getQueryData(noteKey("n1"))).toMatchObject({ ver: 4, blocks: [{ id: "b" }] })
  })
})

describe("an autosave of only the changed blocks", () => {
  const change = { baseVer: 3, requestId: "r", from: 1, removed: 1, count: 4, sidHash: 0, blocks: [{ id: "x" }, { id: "y" }] }
  const stored = (ver: number) => ({ id: "n1", ver, blocks: [{ id: "a" }, { id: "b" }, { id: "c" }] })

  async function saveChange(cachedVer: number, answer: object) {
    api.apiFetchExpecting.mockResolvedValue({ status: 200, data: answer })
    queryClient.setQueryData(noteKey("n1"), stored(cachedVer))
    let commit: ReturnType<typeof useNoteChangeCommitter> | undefined
    await visit(function useCapture() {
      commit = useNoteChangeCommitter()
    })
    await commit!("n1", change)
    return queryClient.getQueryState(noteKey("n1"))
  }

  it("puts them in their place in the cached note", async () => {
    const state = await saveChange(3, { outcome: "Applied", ver: 4 })
    expect(state).toMatchObject({ isInvalidated: false, data: { ver: 4, blocks: [{ id: "a" }, { id: "x" }, { id: "y" }, { id: "c" }] } })
  })

  it("reads the note list again when the note gained or lost a database, and not otherwise", async () => {
    const database = { type: "Database", payload: { kind: "database", databaseId: "db" } }
    const list = () => queryClient.getQueryState(noteListKey)?.isInvalidated
    const saveOver = async (second: object, saved: object[]) => {
      api.apiFetchExpecting.mockResolvedValue({ status: 200, data: { outcome: "Applied", ver: 4 } })
      queryClient.setQueryData(noteListKey, [])
      queryClient.setQueryData(noteKey("n1"), { id: "n1", ver: 3, blocks: [{ id: "a" }, second, { id: "c" }] })
      let commit: ReturnType<typeof useNoteChangeCommitter> | undefined
      await visit(function useCapture() {
        commit = useNoteChangeCommitter()
      })
      await commit!("n1", { ...change, count: 2 + saved.length, blocks: saved })
    }

    await saveOver(database, [{ id: "x" }])
    expect(list()).toBe(true)
    await saveOver({ id: "b" }, [{ id: "column", children: [database] }])
    expect(list()).toBe(true)
    await saveOver(database, [database, { id: "x" }])
    expect(list()).toBe(false)
  })

  it.each([
    ["the cache holds another version", 2, { outcome: "Applied", ver: 4 }],
    ["the change did not fit", 3, { outcome: "Mismatch", ver: 3 }],
  ])("leaves the cached note alone and out of date when %s", async (_name, cachedVer, answer) => {
    expect(await saveChange(cachedVer, answer)).toMatchObject({ isInvalidated: true, data: stored(cachedVer) })
  })
})

describe("a read already on its way when a write lands", () => {
  function deferredRead(path: string): (value: unknown) => void {
    let finish: (value: unknown) => void = () => {}
    api.apiFetch.mockImplementationOnce((called: string) => {
      calls.push(called)
      expect(called).toBe(path)
      return new Promise((resolve) => (finish = resolve))
    })
    return (value) => finish(value)
  }

  it.each([
    ["a note", useNoteRead, "/notes/n1", (): void => void queryClient.prefetchQuery(noteQueryOptions("n1")), ["notes"]],
    ["a deck", useDeckRead, "/decks/d1", (): void => void queryClient.prefetchQuery(deckQueryOptions("d1")), ["flashcards"]],
    ["a map", useMapRead, "/mindmaps/m1", (): void => void queryClient.prefetchQuery(mindmapQueryOptions("m1")), ["mindmap"]],
  ] as const)("is not kept as fresh for %s, so the next visit reads again", async (_name, read, path, warm, prefix) => {
    const finish = deferredRead(path)
    warm()

    await queryClient.invalidateQueries({ queryKey: prefix })
    finish({ id: "old" })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await visit(read)

    expect(calls.filter((call) => call === path)).toHaveLength(2)
  })

  it("an autosave drops a read of the same note that left before it", async () => {
    api.apiFetchExpecting.mockResolvedValue({ status: 200, data: { outcome: "Applied", ver: 4 } })
    queryClient.setQueryData(noteKey("n1"), { id: "n1", ver: 3, blocks: [] })
    const finish = deferredRead("/notes/n1")
    void queryClient.prefetchQuery({ ...noteQueryOptions("n1"), staleTime: 0 })

    let commit: ReturnType<typeof useNoteContentCommitter> | undefined
    await visit(function useCapture() {
      commit = useNoteContentCommitter()
    })
    await commit!("n1", { baseVer: 3, requestId: "r", blocks: [{ id: "new" }] })
    finish({ id: "n1", ver: 3, blocks: [] })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(queryClient.getQueryData(noteKey("n1"))).toMatchObject({ ver: 4, blocks: [{ id: "new" }] })
  })
})

describe("an autosave after another write asked for a fresh read", () => {
  it("keeps the note marked, so a move or rename elsewhere is not hidden by the save", async () => {
    api.apiFetchExpecting.mockResolvedValue({ status: 200, data: { outcome: "Applied", ver: 4 } })
    await visit(useNoteRead)
    void queryClient.invalidateQueries({ queryKey: ["notes"] })

    let commit: ReturnType<typeof useNoteContentCommitter> | undefined
    await visit(function useCapture() {
      commit = useNoteContentCommitter()
    })
    await commit!("n1", { baseVer: 3, requestId: "r", blocks: [{ id: "b" }] })
    await visit(useNoteRead)

    expect(calls.filter((call) => call === "/notes/n1")).toHaveLength(2)
  })

  it("a failed save on the open note is not unmarked by a read that was on its way", async () => {
    api.apiFetchExpecting.mockRejectedValue(new Error("offline"))
    queryClient.setQueryData(noteKey("n1"), { id: "n1", ver: 3, blocks: [] })
    let finish: (value: unknown) => void = () => {}
    api.apiFetch.mockImplementationOnce((path: string) => {
      calls.push(path)
      return new Promise((resolve) => (finish = resolve))
    })
    void queryClient.prefetchQuery({ ...noteQueryOptions("n1"), staleTime: 0 })
    let commit: ReturnType<typeof useNoteContentCommitter> | undefined
    function OpenNote() {
      useNoteRead()
      commit = useNoteContentCommitter()
      return null
    }
    const root = createRoot(document.createElement("div"))
    act(() => root.render(<QueryClientProvider client={queryClient}><OpenNote /></QueryClientProvider>))

    await commit!("n1", { baseVer: 3, requestId: "r", blocks: [] }).catch(() => undefined)
    await act(async () => {
      finish({ id: "n1", ver: 3, blocks: [] })
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(queryClient.getQueryState(noteKey("n1"))?.isInvalidated).toBe(true)
    act(() => root.unmount())
  })
})

