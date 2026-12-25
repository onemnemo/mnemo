// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"

import { useApplyDatabaseBatch } from "../api"
import { beginEntry, resetHistoryForTests } from "../history"
import { getPending, resetPendingForTests } from "../rows-overlay"
import { useDatabaseHistory } from "../use-history"
import { useRow } from "./use-row"

const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const LATER = "2026-12-05T09:00:00.0000000+00:00"

const dto: DatabaseDto = {
  id: "db",
  title: "",
  placement: "inline",
  hostNoteId: "host",
  isLive: true,
  properties: [{ id: "title", name: "Name", type: "title" }, { id: "p1", name: "Text", type: "text" }],
  views: [{ id: "v1", name: "Table", layout: "table" }],
  createdAt: STAMP,
  updatedAt: STAMP,
}

const row = (value: string, updatedAt: string): DatabaseRowDto => ({
  noteId: "n1",
  title: "Row",
  emoji: null,
  createdAt: STAMP,
  modifiedAt: null,
  updatedAt,
  sortKey: "a",
  values: { p1: { t: "text", v: value } },
  held: false,
})

let stored: DatabaseRowDto
let client: QueryClient
let root: Root

function useScreen() {
  return { state: useRow("db", "n1"), batch: useApplyDatabaseBatch().mutateAsync, history: useDatabaseHistory("db") }
}

let screen: ReturnType<typeof useScreen>

function Probe() {
  screen = useScreen()
  return null
}

const shown = () => (screen.state.status === "ready" ? screen.state.row.values.p1 : undefined)

function answer(url: string): unknown {
  if (url.endsWith("/cells/batch")) {
    stored = row("new", LATER)
    return { rows: [], created: [], previous: [], skipped: [], refetch: true }
  }
  if (url.endsWith("/schema/restore")) {
    stored = row("new", LATER)
    return { database: { ...dto, updatedAt: LATER }, applied: [0], skipped: [] }
  }
  if (url.endsWith("/rows")) return [stored]
  return url.endsWith("/rows/n1") ? stored : dto
}

beforeEach(async () => {
  stored = row("old", STAMP)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(Response.json(answer(url)))))
  root = createRoot(document.createElement("div"))
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  )
  await vi.waitFor(() => expect(shown()).toMatchObject({ value: "old" }))
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  resetHistoryForTests()
  resetPendingForTests()
  vi.unstubAllGlobals()
})

it("shows the new value after a batch whose answer leaves out the rows", async () => {
  await act(() => screen.batch({ databaseId: "db", request: { writes: [{ noteId: "n1", set: { p1: { kind: "text", tag: "text", value: "new" } } }] } }))
  await vi.waitFor(() => expect(getPending("db")).toHaveLength(0))

  await vi.waitFor(() => expect(shown()).toMatchObject({ value: "new" }))
})

it("shows the restored value after a type change is undone", async () => {
  const recorder = beginEntry("db", "Property")
  recorder.add({
    kind: "schema",
    steps: [
      {
        undo: { kind: "property", propertyId: "p1", expect: { type: "select" }, set: { type: "text" } },
        redo: { kind: "property", propertyId: "p1", expect: { type: "text" }, set: { type: "select" } },
      },
    ],
  })
  recorder.finish()

  await act(() => screen.history.undo())

  await vi.waitFor(() => expect(shown()).toMatchObject({ value: "new" }))
})
