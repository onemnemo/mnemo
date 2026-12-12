// @vitest-environment jsdom

/** Trashing a row and taking the undo toast, through the real undo path: the table reads its rows again. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"
import { useToastStore } from "@/stores/toast"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { getSnapshot, resetHistoryForTests } from "../history"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const dto: DatabaseDto = {
  id: "db",
  title: "Reading list",
  placement: "inline",
  hostNoteId: "host",
  isLive: true,
  properties: [{ id: "title", name: "Name", type: "title" }],
  views: [{ id: "v1", name: "All", layout: "table", order: "a" }],
  createdAt: STAMP,
  updatedAt: STAMP,
}
const row: DatabaseRowDto = { noteId: "r1", title: "Row 1", emoji: null, createdAt: STAMP, modifiedAt: null, updatedAt: STAMP, sortKey: "000001", values: {}, held: false }
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })

let root: Root | null = null
let client: QueryClient
let host: HTMLElement

beforeEach(() => {
  useI18nStore.setState({
    language: "en",
    bundle: {
      NotesEditor: { DatabaseRowDrag: "Drag", DatabaseRowTrash: "Move to Trash", DatabaseRowOpen: "Open", DatabaseRowOpenAsPage: "Open as page", DatabaseRowDuplicate: "Duplicate" },
      Trash: { Undo: "Undo", DeletedOneFormat: "Deleted {0}", KeptForDays_other: "Kept for {count} days" },
    },
  })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  document.body.appendChild(host)
  useToastStore.setState({ toasts: [] })
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  host.remove()
  client.clear()
  resetRowsCacheForTests()
  resetHistoryForTests()
  vi.unstubAllGlobals()
  useI18nStore.setState({ bundle: {} })
  useToastStore.setState({ toasts: [] })
})

const settle = async () => {
  for (let round = 0; round < 4; round++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

/** Shows the table and takes "Move to Trash" from the row's menu. */
async function trashRow() {
  client.setQueryData(databaseKey("db"), dto)
  client.setQueryData(databaseRowsKey("db"), [rowFromDto(row)])
  root = createRoot(host)
  act(() =>
    root!.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <DatabaseView databaseId="db" editable />
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
  act(() => host.querySelector<HTMLButtonElement>('[data-row-gutter="r1"] button[aria-label="Drag"]')!.click())
  const trash = [...document.querySelectorAll<HTMLElement>("[role^='menuitem']")].find((el) => el.textContent?.trim() === "Move to Trash")!
  act(() => trash.click())
  await settle()
}

it("leaves nothing to undo when the row was in the trash already", async () => {
  vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(json(/\/rows\/trash$/.test(String(url)) ? { action: { batchId: "", entries: [], skippedCount: 0 }, skipped: ["r1"] } : /\/databases\/db$/.test(String(url)) ? dto : []))))
  await trashRow()
  expect(getSnapshot("db").canUndo).toBe(false)
  expect(useToastStore.getState().toasts).toHaveLength(0)
})

it("reads the rows again after the undo restores them", async () => {
  const entry = { id: "e1", kind: "note", itemId: "r1", title: "Row 1", origin: null, containedCount: 0, batchId: "b1", deletedAt: STAMP, expiresAt: "2027-01-05T08:00:00.0000000+00:00", sourceAvailable: true }
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const target = String(url)
    const method = init?.method ?? "GET"
    if (method === "GET") return Promise.resolve(json(/\/databases\/db$/.test(target) ? dto : /\/rows$/.test(target) ? [row] : {}))
    if (/\/rows\/trash$/.test(target)) return Promise.resolve(json({ action: { batchId: "b1", entries: [entry], skippedCount: 0 }, skipped: [] }))
    if (/\/trash\/batches\/b1\/restore$/.test(target)) return Promise.resolve(json({ restored: 1, pendingCount: 0 }))
    return Promise.resolve(json({}))
  })
  vi.stubGlobal("fetch", fetchMock)
  await trashRow()

  const toast = useToastStore.getState().toasts[0]
  expect(toast?.primary?.label).toBe("Undo")
  const rowReads = () => fetchMock.mock.calls.filter(([url, init]) => /\/databases\/db\/rows$/.test(String(url)) && (init?.method ?? "GET") === "GET").length
  const before = rowReads()
  act(() => toast.primary!.onClick())
  await settle()

  expect(fetchMock.mock.calls.some(([url]) => /\/trash\/batches\/b1\/restore$/.test(String(url)))).toBe(true)
  expect(rowReads()).toBeGreaterThan(before)
})
