// @vitest-environment jsdom

/** The header strip and the body scroll sideways as one, whichever of them the browser scrolled. */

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
  values: {},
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
  client.setQueryData(databaseRowsKey("db"), [rowFromDto(rowDto)])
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

const header = () => host.querySelector<HTMLElement>('[role="grid"] > div > [role="rowgroup"]')!
const body = () => host.querySelector<HTMLElement>("[data-database-body]")!.parentElement!

function scrollTo(element: HTMLElement, left: number) {
  act(() => {
    element.scrollLeft = left
    element.dispatchEvent(new Event("scroll"))
  })
}

describe("sideways scroll", () => {
  it("moves the body when the browser scrolls the header on its own", () => {
    scrollTo(header(), 196)
    expect(body().scrollLeft).toBe(196)
  })

  it("moves the header when the body scrolls", () => {
    scrollTo(body(), 120)
    expect(header().scrollLeft).toBe(120)
  })
})

describe("sideways scrollbar", () => {
  // The cache tells the view of a change on the next tick.
  const setData = (key: readonly unknown[], data: unknown) =>
    act(async () => {
      client.setQueryData(key, data)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

  it("stays in a table that has no rows yet", async () => {
    await setData(databaseRowsKey("db"), [])
    expect(host.textContent).not.toContain("Row 1")
    expect(body().classList.contains("db-scroll")).toBe(true)
  })

  it("is hidden while the text for no matches is under the column names", async () => {
    const filters = [{ id: "f1", propertyId: "qty", condition: "gt", value: 4 }]
    await setData(databaseKey("db"), { ...databaseDto, views: [{ id: "v1", name: "All", layout: "table", order: "a", filters }] })
    expect(host.textContent).not.toContain("Row 1")
    expect(body().classList.contains("db-scroll")).toBe(false)
  })
})
