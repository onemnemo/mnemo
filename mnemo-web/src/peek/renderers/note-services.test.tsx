// @vitest-environment jsdom

import { QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { apiFetch, apiFetchResponse } from "@/api/client"
import { queryClient } from "@/app/query-client"
import { useI18nStore } from "@/i18n/store"
import { block, span } from "@/notes/editor/mapper/fixtures"
import { ReadOnlyEditor } from "@/notes/page/ReadOnlyEditor"
import { buildNoteReadState } from "@/notes/read/build-state"

import { peekNoteServices } from "./note-services"

// The database reads go through the real query options, so the network edge is what stands in.
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  apiFetch: vi.fn(),
  apiFetchResponse: vi.fn(),
}))

const databaseDto = {
  id: "db-1",
  title: "Reading list",
  placement: "inline",
  hostNoteId: "n",
  isLive: true,
  properties: [{ id: "title", name: "Name", type: "title" }],
  views: [{ id: "v", layout: "table" }],
  createdAt: "",
  updatedAt: "",
}

const rowDto = { noteId: "r1", title: "Dune", emoji: null, createdAt: null, modifiedAt: null, updatedAt: "2026-01-01T00:00:00+00:00", sortKey: "a", values: {}, held: false }

let root: Root | null = null

beforeEach(() => {
  queryClient.clear()
  vi.mocked(apiFetch)
    .mockReset()
    .mockImplementation((path: string) => Promise.resolve(path.endsWith("/rows") ? [rowDto] : databaseDto) as never)
  vi.mocked(apiFetchResponse)
    .mockReset()
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify([rowDto]), { headers: { "X-Total-Count": "1" } })))
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: { DatabaseNameColumn: "Name", DatabaseRowUntitled: "Untitled" } } })
})

afterEach(() => {
  if (root) act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
  useI18nStore.setState({ bundle: {} })
})

describe("the peek's note services", () => {
  it("can read a database and cannot create one", () => {
    expect(peekNoteServices.databases).toBeDefined()
    expect(peekNoteServices.databaseCreation).toBeUndefined()
    expect(peekNoteServices.uploadAsset).toBeUndefined()
  })

  it("draws a database block with its rows in a read-only note", async () => {
    const built = buildNoteReadState([block("Database", [span("")], { kind: "database", databaseId: "db-1" })])
    if (!built.ok) throw new Error("fixture did not build")

    const host = document.createElement("div")
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () =>
      root!.render(
        <StrictMode>
          <QueryClientProvider client={queryClient}>
            <ReadOnlyEditor noteId="n" state={built.state} registry={built.registry} services={peekNoteServices} />
          </QueryClientProvider>
        </StrictMode>,
      ),
    )
    for (let i = 0; i < 20 && !host.querySelector("[data-row-id]"); i += 1) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10))
      })
    }

    const island = host.querySelector(".notes-database-block")
    expect(island?.querySelector("[role='columnheader']")?.textContent).toBe("Name")
    expect(island?.querySelector("[data-row-id='r1']")?.textContent).toContain("Dune")
  })
})
