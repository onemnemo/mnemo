// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import type { DatabaseRowDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"
import { useToastStore } from "@/stores/toast"

import { databaseRowsKey, rowFromDto } from "../api"
import { entriesForTests, resetHistoryForTests } from "../history"
import { useDatabaseRows } from "../hooks"
import { resetPendingForTests } from "../rows-overlay"
import type { Plan } from "./range-plan"
import { type CellWrites, useCellWrites } from "./use-cell-writes"

const text = (value: string) => ({ t: "text", v: value })
const row = (value: string, updatedAt: string): DatabaseRowDto => ({
  noteId: "n1",
  title: "Row",
  emoji: null,
  createdAt: null,
  modifiedAt: null,
  updatedAt,
  sortKey: "a",
  values: { p1: text(value) },
  held: false,
})
const plan: Plan = {
  writes: [{ noteId: "n1", set: { p1: { kind: "text", tag: "text", value: "new" } } }],
  newRows: [],
  afterRowId: undefined,
  counts: { written: 1, misfit: 0, columnsDropped: 0, readOnly: 0, tooManyRows: false },
}

let client: QueryClient
let root: Root
let writes: CellWrites
let readFails: boolean

function Probe() {
  const { rows } = useDatabaseRows("db")
  writes = useCellWrites("db", rows)
  return null
}

const toasts = () => useToastStore.getState().toasts

beforeEach(() => {
  readFails = false
  useToastStore.setState({ toasts: [] })
  useI18nStore.setState({
    language: "en",
    bundle: { NotesEditor: { DatabasePasted_one: "Pasted {count} cell", DatabaseUndoUnavailable: "Saved without undo." }, Common: { Undo: "Undo" } },
  })
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, staleTime: Infinity } } })
  client.setQueryData(databaseRowsKey("db"), [rowFromDto(row("old", "2026-12-05T08:00:00.0000000+00:00"))])
  // The response to a write of more than 1,000 rows leaves out the rows. This one does too.
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/cells/batch")) {
        return Response.json({ rows: [], created: [], previous: [{ noteId: "n1", propertyId: "p1", value: text("old") }], skipped: [], refetch: true })
      }
      return readFails ? Response.json({}, { status: 500 }) : Response.json([row("new", "2026-12-05T09:00:00.0000000+00:00")])
    }),
  )
  root = createRoot(document.createElement("div"))
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  resetHistoryForTests()
  resetPendingForTests()
  useI18nStore.setState({ bundle: {} })
  useToastStore.setState({ toasts: [] })
  vi.unstubAllGlobals()
})

it("records a large paste from the rows that are read after it", async () => {
  await act(() => writes.applyPlan(plan, "paste"))

  expect(entriesForTests("db").undo[0].parts).toMatchObject([{ kind: "cells", cells: [{ before: { value: "old" }, after: { value: "new" } }] }])
  expect(toasts()).toMatchObject([{ title: "Pasted 1 cell", primary: { label: "Undo" } }])
})

it("says that a large paste cannot be undone when the rows could not be read after it", async () => {
  readFails = true

  const result = await act(() => writes.applyPlan(plan, "paste"))

  expect(result).toEqual({ created: [] })
  expect(entriesForTests("db").undo).toHaveLength(0)
  expect(toasts()).toHaveLength(1)
  expect(toasts()[0]).toMatchObject({ title: "Pasted 1 cell. Saved without undo." })
  expect(toasts()[0].primary).toBeUndefined()
})
