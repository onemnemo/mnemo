// @vitest-environment jsdom

import { QueryClient } from "@tanstack/react-query"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { writeOpenView } from "../table/open-view"
import { databaseIdsOf, pdfDatabaseViews } from "./pdf-views"

const STAMP = "2026-12-05T08:00:00.0000000+00:00"

const row = (index: number, qty?: number): DatabaseRowDto => ({
  noteId: `r${String(index)}`,
  title: `Row ${String(index)}`,
  emoji: null,
  createdAt: STAMP,
  modifiedAt: null,
  updatedAt: STAMP,
  sortKey: String(index).padStart(6, "0"),
  values: qty === undefined ? {} : { qty: { t: "number", v: qty } },
  held: false,
})

const dto: DatabaseDto = {
  id: "db",
  title: "Books",
  placement: "inline",
  hostNoteId: "host",
  isLive: true,
  properties: [
    { id: "title", name: "Name", type: "title" },
    { id: "qty", name: "Pages", type: "number" },
    { id: "note", name: "Note", type: "text" },
  ],
  views: [
    { id: "v1", name: "All", layout: "table", order: "a" },
    {
      id: "v2",
      name: "Long",
      layout: "table",
      order: "b",
      visible: ["qty"],
      sorts: [{ id: "s1", propertyId: "qty", direction: "desc" }],
      filters: [{ id: "f1", propertyId: "qty", condition: "gt", value: 4 }],
    },
  ],
  createdAt: STAMP,
  updatedAt: STAMP,
}

function client(): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(databaseKey("db"), dto)
  client.setQueryData(databaseRowsKey("db"), [row(1, 4), row(2, 9), row(3, 12), row(4)].map(rowFromDto))
  return client
}

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe("the views a PDF prints", () => {
  it("finds every database block, nested ones included, each once", () => {
    const blocks = [
      { type: "Paragraph", payload: null },
      { type: "Database", payload: { kind: "database", databaseId: "a" } },
      { type: "Columns", children: [{ type: "Database", payload: { kind: "database", databaseId: "b" } }] },
      { type: "Database", payload: { kind: "database", databaseId: "a" } },
      { type: "Database", payload: { kind: "database", databaseId: "" } },
    ]

    expect(databaseIdsOf(blocks)).toEqual(["a", "b"])
    expect(databaseIdsOf(null)).toEqual([])
  })

  it("takes the rows and columns of the view open last, filtered and sorted", async () => {
    writeOpenView("db", "v2")

    const views = await pdfDatabaseViews(client(), ["db"], "en")

    expect(views.db).toEqual({ rowIds: ["r3", "r2"], propertyIds: ["title", "qty"] })
  })

  it("takes the first view when none was opened, and leaves out a database it cannot read", async () => {
    const missing = () => new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: { "Content-Type": "application/json" } })
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(missing())))

    const views = await pdfDatabaseViews(client(), ["db", "gone"], "en")

    expect(views.db).toEqual({ rowIds: ["r1", "r2", "r3", "r4"], propertyIds: ["title", "qty", "note"] })
    expect(views).not.toHaveProperty("gone")
  })
})
