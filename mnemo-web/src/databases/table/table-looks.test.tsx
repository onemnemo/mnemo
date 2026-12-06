// @vitest-environment jsdom

/** How cells draw: number alignment, the active ring, the page icon and the rule under the rows. */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "./DatabaseView"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const databaseDto: DatabaseDto = {
  id: "db",
  title: "Reading list",
  placement: "inline",
  hostNoteId: "host",
  isLive: true,
  properties: [
    { id: "title", name: "Name", type: "title" },
    { id: "qty", name: "Pages", type: "number" },
  ],
  views: [{ id: "v1", name: "All", layout: "table", order: "a" }],
  createdAt: STAMP,
  updatedAt: STAMP,
}
const rowDto: DatabaseRowDto = {
  noteId: "r1",
  title: "Row 1",
  emoji: null,
  createdAt: STAMP,
  modifiedAt: null,
  updatedAt: STAMP,
  sortKey: "000001",
  values: { qty: { t: "number", v: 12 } },
  held: false,
}

let root: Root | null = null
let client: QueryClient
let host: HTMLElement

beforeEach(() => {
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: {} } })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  document.body.appendChild(host)
  client.setQueryData(databaseKey("db"), databaseDto)
  client.setQueryData(databaseRowsKey("db"), [rowFromDto(rowDto), rowFromDto({ ...rowDto, noteId: "r2", title: "Row 2", emoji: "📚" })])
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
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  host.remove()
  client.clear()
  resetRowsCacheForTests()
  useI18nStore.setState({ bundle: {} })
})

const cell = (rowId: string, columnId: string) => host.querySelector<HTMLElement>(`[data-row-id="${rowId}"] [data-column-id="${columnId}"]`)!

describe("cells", () => {
  it("align a number to the right and leave text on the left", () => {
    expect(cell("r1", "qty").className).toContain("justify-end")
    expect(cell("r1", "title").className).not.toContain("justify-end")
  })

  it("draw the ring in the accent colour with no class that overrides it", () => {
    act(() => cell("r1", "qty").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })))
    expect(cell("r1", "qty").className).toContain("outline-accent")
    expect(cell("r1", "qty").className).not.toContain("outline-solid")
  })

  it("show the row's emoji, or a page icon when it has none", () => {
    expect(cell("r2", "title").textContent).toContain("📚")
    expect(cell("r2", "title").firstElementChild?.tagName).toBe("SPAN")
    expect(cell("r1", "title").firstElementChild?.tagName.toLowerCase()).toBe("svg")
  })

  it("end each row with a rule that runs through the add column", () => {
    const row = host.querySelector<HTMLElement>('[data-row-id="r1"]')!
    expect(row.lastElementChild?.className).toContain("border-b")
    expect(row.lastElementChild?.getAttribute("aria-hidden")).toBe("true")
  })
})
