// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"

import { runShutdown } from "@/app/shutdown"

import { beginEntry, resetHistoryForTests, setHistoryApi, undo, type HistoryApi } from "./history"
import { useRowTitle } from "./use-row-title"

afterEach(() => {
  resetHistoryForTests()
  vi.unstubAllGlobals()
})

it("undoes a renamed row when no view of the database is open", async () => {
  const fetchMock = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(Response.json({ rows: [], created: [], previous: [], skipped: [] })))
  vi.stubGlobal("fetch", fetchMock)
  let rename!: ReturnType<typeof useRowTitle>
  function Probe() {
    rename = useRowTitle("db")
    return null
  }
  const client = new QueryClient()
  const root = createRoot(document.createElement("div"))
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  )

  await act(async () => {
    rename("n1", "Old", "New")
    expect(await undo("db")).toBe(true)
  })

  const batch = fetchMock.mock.calls.find(([url]) => url.endsWith("/cells/batch"))
  expect(JSON.parse(String(batch?.[1]?.body))).toMatchObject({ writes: [{ noteId: "n1", title: "Old", expect: { title: "New" } }] })
  act(() => root.unmount())
  client.clear()
})

it("finishes a running undo before the window closes", async () => {
  let answer!: (row: unknown) => void
  const restoreBatch = vi.fn(() => new Promise((resolve) => (answer = resolve)))
  setHistoryApi({ restoreBatch, say: vi.fn(), dismiss: vi.fn() } as unknown as HistoryApi)
  const recorder = beginEntry("db", "Rows")
  recorder.add({ kind: "rows-trashed", noteIds: ["n1"], batchIds: ["b1"] })
  recorder.finish()

  void undo("db")
  await vi.waitFor(() => expect(restoreBatch).toHaveBeenCalled())
  let closed = false
  const closing = runShutdown().then(() => (closed = true))
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(closed).toBe(false)

  answer({ pendingCount: 0, results: [{ itemId: "n1", outcome: "restored" }] })
  await closing
})
