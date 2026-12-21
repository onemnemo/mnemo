// @vitest-environment jsdom

/** The pure parts of the database client, and the requests it makes, against a stubbed fetch. */

import { QueryClient } from "@tanstack/react-query"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/api/client"
import type { DatabaseDto, DatabaseRowDto } from "@/api/types"

import {
  addDatabaseOption,
  addDatabaseProperty,
  addDatabaseView,
  addViewFilter,
  addViewSort,
  cellsToWire,
  createDatabase,
  createDatabaseRow,
  databaseKey,
  databaseListKey,
  databaseQueryOptions,
  databaseRowKey,
  databaseRowsKey,
  deleteDatabaseProperty,
  deleteDatabaseView,
  deleteViewFilter,
  deleteViewSort,
  duplicateDatabaseRow,
  duplicateDatabaseView,
  editDatabaseOption,
  editDatabaseProperty,
  editDatabaseView,
  editViewFilter,
  editViewSort,
  fetchDatabase,
  fetchDatabases,
  fetchDatabaseRow,
  fetchDatabaseRows,
  fetchDatabaseRowsPage,
  moveDatabaseOption,
  moveDatabaseRow,
  restoreRowPlace,
  moveViewSort,
  renameDatabase,
  rowFromDto,
  setDatabaseCellsWithPrevious,
  setNoteTitle,
  restoreDatabaseSchema,
  trashDatabaseRows,
  writeDatabaseIfNewer,
  type WritableCell,
} from "./api"

function rowDto(overrides: Partial<DatabaseRowDto> = {}): DatabaseRowDto {
  return {
    noteId: "n1",
    title: "",
    emoji: null,
    createdAt: "2026-12-02T08:00:00+00:00",
    modifiedAt: null,
    updatedAt: "2026-12-02T09:00:00+00:00",
    sortKey: "hzz8m",
    values: {},
    held: false,
    ...overrides,
  }
}

function respondWith(status: number, body: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(status === 204 ? null : JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    ),
  )
}

function lastRequest(): { url: string; init: RequestInit; body: unknown } {
  const mock = globalThis.fetch as unknown as { mock: { calls: [string, RequestInit][] } }
  const [url, init] = mock.mock.calls[mock.mock.calls.length - 1]
  return { url, init, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined }
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete window.__MNEMO_TOKEN__
})

describe("keys", () => {
  it("nest the rows and each row under the database", () => {
    expect(databaseRowsKey("d1").slice(0, databaseKey("d1").length)).toEqual(databaseKey("d1"))
    expect(databaseRowKey("d1", "n1").slice(0, databaseKey("d1").length)).toEqual(databaseKey("d1"))
    expect(databaseKey("d1")).not.toEqual(databaseKey("d2"))
  })
})

describe("a failed read", () => {
  it("is tried three more times, and not at all when the database is gone", () => {
    const retry = databaseQueryOptions("db").retry as (count: number, error: ApiError) => boolean
    expect(retry(2, new ApiError("x", 500))).toBe(true)
    expect(retry(3, new ApiError("x", 500))).toBe(false)
    expect(retry(0, new ApiError("x", 404))).toBe(false)
  })
})

describe("rowFromDto", () => {
  it("decodes each cell and keeps the note fields", () => {
    const row = rowFromDto(
      rowDto({
        title: "First",
        emoji: "x",
        held: true,
        values: {
          a: { t: "text", v: "hi" },
          b: { t: "number", v: 2.5 },
          c: { t: "multi", v: ["o1", "o2"] },
          d: { t: "check", v: true },
        },
      }),
    )

    expect(row).toMatchObject({ noteId: "n1", title: "First", emoji: "x", held: true, sortKey: "hzz8m", updatedAt: "2026-12-02T09:00:00+00:00" })
    expect(row.values.a).toEqual({ kind: "text", tag: "text", value: "hi" })
    expect(row.values.b).toEqual({ kind: "number", value: 2.5 })
    expect(row.values.c).toEqual({ kind: "multi", optionIds: ["o1", "o2"] })
    expect(row.values.d).toEqual({ kind: "check", value: true })
  })

  it("keeps a cell it cannot read as raw and a ref as a ref", () => {
    const row = rowFromDto(rowDto({ values: { a: { t: "mystery", v: 1 }, b: { t: "ref", v: ["n2"] }, c: "junk" } }))

    expect(row.values.a).toEqual({ kind: "raw", json: { t: "mystery", v: 1 } })
    expect(row.values.b).toEqual({ kind: "ref", noteIds: ["n2"] })
    expect(row.values.c).toEqual({ kind: "raw", json: "junk" })
  })

  it("reads a row with no values", () => {
    expect(rowFromDto(rowDto({ values: undefined as unknown as Record<string, unknown> })).values).toEqual({})
  })
})

describe("cellsToWire", () => {
  it("writes each cell as t and v", () => {
    expect(
      cellsToWire({
        a: { kind: "text", tag: "text", value: "hi" },
        b: { kind: "option", tag: "status", optionId: "o1" },
        c: { kind: "number", value: 3 },
      }),
    ).toEqual({ a: { t: "text", v: "hi" }, b: { t: "status", v: "o1" }, c: { t: "number", v: 3 } })
  })

  it("refuses a raw or ref cell that got past the types", () => {
    expect(() => cellsToWire({ a: { kind: "raw", json: {} } as unknown as WritableCell })).toThrow(/read only/)
    expect(() => cellsToWire({ a: { kind: "ref", noteIds: [] } as unknown as WritableCell })).toThrow(/read only/)
  })
})

describe("requests", () => {
  it("reads a database from its own path", async () => {
    respondWith(200, { id: "d 1", title: "T" })

    await fetchDatabase("d 1")

    expect(lastRequest().url).toBe("/api/databases/d%201")
  })

  it("reads the rows decoded and in the order the host sends them", async () => {
    respondWith(200, [rowDto({ noteId: "a", values: { p: { t: "check", v: true } } }), rowDto({ noteId: "b" })])

    const rows = await fetchDatabaseRows("d1")

    expect(lastRequest().url).toBe("/api/databases/d1/rows")
    expect(rows.map((row) => row.noteId)).toEqual(["a", "b"])
    expect(rows[0].values.p).toEqual({ kind: "check", value: true })
  })

  it("reads a limited page of rows with the total from the header", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify([rowDto({ noteId: "a" })]), {
            status: 200,
            headers: { "Content-Type": "application/json", "X-Total-Count": "7" },
          }),
        ),
      ),
    )

    const page = await fetchDatabaseRowsPage("d1", 50)

    expect(lastRequest().url).toBe("/api/databases/d1/rows?limit=50")
    expect(page.rows.map((row) => row.noteId)).toEqual(["a"])
    expect(page.total).toBe(7)
  })

  it("rejects a page whose total header is missing or not a number", async () => {
    respondWith(200, [rowDto({ noteId: "a" })])
    await expect(fetchDatabaseRowsPage("d1", 50)).rejects.toThrow("X-Total-Count")

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("[]", { status: 200, headers: { "X-Total-Count": "many" } }))),
    )
    await expect(fetchDatabaseRowsPage("d1", 50)).rejects.toThrow("X-Total-Count")
  })

  it("reports a bad limit as an api error with the host's code", async () => {
    respondWith(400, { error: "invalid_limit", message: "The limit must be a whole number from 1 to 1000." })

    await expect(fetchDatabaseRowsPage("d1", 0)).rejects.toMatchObject({ status: 400, code: "invalid_limit" })
  })

  it("reads one row", async () => {
    respondWith(200, rowDto({ noteId: "a", held: true }))

    const row = await fetchDatabaseRow("d1", "a")

    expect(lastRequest().url).toBe("/api/databases/d1/rows/a")
    expect(row.held).toBe(true)
  })

  it("creates a page database with the note's title and folder", async () => {
    respondWith(200, { database: { id: "d9" }, hostNoteId: "h9", rows: [rowDto({ noteId: "r9" })] })

    const created = await createDatabase({ placement: "page", title: "Projects", folderId: "f1" })

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases")
    expect(init.method).toBe("POST")
    expect(body).toEqual({ placement: "page", hostNoteId: null, folderId: "f1", title: "Projects" })
    expect(created.hostNoteId).toBe("h9")
    expect(created.rows[0].noteId).toBe("r9")
  })

  it("creates an inline database in a host note", async () => {
    respondWith(200, { database: { id: "d9" }, hostNoteId: "h1", rows: [] })

    await createDatabase({ placement: "inline", hostNoteId: "h1" })

    expect(lastRequest().body).toEqual({ placement: "inline", hostNoteId: "h1", folderId: null, title: null })
  })

  it("creates a page database under a parent note", async () => {
    respondWith(200, { database: { id: "d9" }, hostNoteId: "h9", rows: [] })

    await createDatabase({ placement: "page", parentNoteId: "p1" })

    expect(lastRequest().body).toEqual({ placement: "page", hostNoteId: null, folderId: null, title: null, parentNoteId: "p1" })
  })

  it("reports the closed gate as an api error", async () => {
    respondWith(403, { error: "databases_sync_on", message: "Databases cannot be created while sync is on." })

    await expect(createDatabase({ placement: "page" })).rejects.toMatchObject({ status: 403 })
  })

  it("creates a row with a place and encoded cells", async () => {
    respondWith(200, rowDto({ noteId: "new" }))

    const row = await createDatabaseRow("d1", { afterRowId: "a", cells: { p: { kind: "text", tag: "text", value: "x" } } })

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases/d1/rows")
    expect(init.method).toBe("POST")
    expect(body).toEqual({ afterRowId: "a", beforeRowId: null, cells: { p: { t: "text", v: "x" } } })
    expect(row.noteId).toBe("new")
  })

  it("creates a row at the end with neither neighbour", async () => {
    respondWith(200, rowDto())

    await createDatabaseRow("d1")

    expect(lastRequest().body).toEqual({ afterRowId: null, beforeRowId: null })
  })

  it("creates a row with a place in one view", async () => {
    respondWith(200, rowDto())

    await createDatabaseRow("d1", { afterRowId: "a", viewId: "v1" })

    expect(lastRequest().body).toEqual({ afterRowId: "a", beforeRowId: null, viewId: "v1" })
  })

  it("duplicates a row with a POST and no body", async () => {
    respondWith(200, rowDto({ noteId: "copy", values: { p: { t: "number", v: 4 } } }))

    const row = await duplicateDatabaseRow("d 1", "n/1")

    const { url, init } = lastRequest()
    expect(url).toBe("/api/databases/d%201/rows/n%2F1/duplicate")
    expect(init.method).toBe("POST")
    expect(init.body).toBeUndefined()
    expect(row.noteId).toBe("copy")
    expect(row.values.p).toEqual({ kind: "number", value: 4 })
  })

  it("sends only the cells it sets and clears", async () => {
    respondWith(200, rowDto({ values: { p: { t: "number", v: 4 } } }))

    const { row } = await setDatabaseCellsWithPrevious("d1", "n1", { set: { p: { kind: "number", value: 4 } }, clear: ["q"] })

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases/d1/rows/n1/cells")
    expect(init.method).toBe("PUT")
    expect(body).toEqual({ set: { p: { t: "number", v: 4 } }, clear: ["q"] })
    expect(row.values.p).toEqual({ kind: "number", value: 4 })
  })

  it("moves a row", async () => {
    respondWith(200, { row: rowDto({ orders: { v1: "k" } }), previousKey: "j" })

    const placed = await moveDatabaseRow("d1", "n1", "v1", { beforeRowId: "n0" })

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases/d1/rows/n1/position")
    expect(init.method).toBe("PUT")
    expect(body).toEqual({ afterRowId: null, beforeRowId: "n0", viewId: "v1" })
    expect(placed.row.orders).toEqual({ v1: "k" })
    expect(placed.previousKey).toBe("j")
  })

  it("puts a row's place in a view back", async () => {
    respondWith(200, { row: rowDto(), previousKey: "k" })

    const placed = await restoreRowPlace("d1", "n1", "v1", "k", null)

    const { url, body } = lastRequest()
    expect(url).toBe("/api/databases/d1/rows/n1/position/restore")
    expect(body).toEqual({ viewId: "v1", expect: "k", set: null })
    expect(placed.row.orders).toEqual({})
  })

  it("renames a database and a note", async () => {
    respondWith(200, { id: "d1", title: "New" })
    await renameDatabase("d1", "New")
    expect(lastRequest().url).toBe("/api/databases/d1/title")
    expect(lastRequest().body).toEqual({ title: "New" })

    respondWith(204, null)
    await setNoteTitle("n1", "")
    expect(lastRequest().url).toBe("/api/notes/n1/title")
    expect(lastRequest().init.method).toBe("PUT")
    expect(lastRequest().body).toEqual({ title: "" })
  })

  it("surfaces the host's error code", async () => {
    respondWith(400, { error: "database_cell_readonly", message: "No." })

    const failure = await setDatabaseCellsWithPrevious("d1", "n1", { clear: ["title"] }).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(ApiError)
    expect((failure as ApiError).code).toBe("database_cell_readonly")
    expect((failure as ApiError).status).toBe(400)
  })
})

function databaseDto(overrides: Partial<DatabaseDto> = {}): DatabaseDto {
  return {
    id: "d1",
    title: "T",
    placement: "page",
    hostNoteId: "h1",
    isLive: true,
    properties: [],
    views: [],
    createdAt: "2026-12-02T08:00:00+00:00",
    updatedAt: "2026-12-02T09:00:00+00:00",
    ...overrides,
  }
}

describe("property and option requests", () => {
  it("adds a property with its place, view and options", async () => {
    respondWith(200, databaseDto())

    await addDatabaseProperty("d 1", {
      name: "Stage",
      type: "status",
      viewId: "v1",
      afterPropertyId: "p1",
      options: [{ name: "Start", group: "todo" }],
    })

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases/d%201/properties")
    expect(init.method).toBe("POST")
    expect(body).toEqual({
      name: "Stage",
      type: "status",
      viewId: "v1",
      afterPropertyId: "p1",
      options: [{ name: "Start", group: "todo" }],
    })
  })

  it("adds a property at the end with no view", async () => {
    respondWith(200, databaseDto())

    await addDatabaseProperty("d1", { name: "", type: "text" })

    expect(lastRequest().body).toEqual({ name: "", type: "text", viewId: null, afterPropertyId: null })
  })

  it("adds a property at the start of a view", async () => {
    respondWith(200, databaseDto())

    await addDatabaseProperty("d1", { name: "Due", type: "date", viewId: "v1", atStart: true })

    expect(lastRequest().body).toEqual({ name: "Due", type: "date", viewId: "v1", afterPropertyId: null, atStart: true })
  })

  it("deletes a property for good with a DELETE and no body", async () => {
    respondWith(200, databaseDto())

    const database = await deleteDatabaseProperty("d 1", "p/1")

    const { url, init } = lastRequest()
    expect(url).toBe("/api/databases/d%201/properties/p%2F1")
    expect(init.method).toBe("DELETE")
    expect(init.body).toBeUndefined()
    expect(database.id).toBe("d1")
  })

  it("edits a property with a set body and no other keys", async () => {
    respondWith(200, databaseDto())

    await editDatabaseProperty("d1", "p 1", { set: { name: "New", deleted: true } })

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases/d1/properties/p%201")
    expect(init.method).toBe("PUT")
    expect(body).toEqual({ set: { name: "New", deleted: true } })
  })

  it("adds an option after another", async () => {
    respondWith(200, databaseDto())

    await addDatabaseOption("d1", "p1", { name: "Four", color: "teal", afterOptionId: "o1" })

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases/d1/properties/p1/options")
    expect(init.method).toBe("POST")
    expect(body).toEqual({ name: "Four", color: "teal", group: null, afterOptionId: "o1" })
  })

  it("edits an option with set and clear", async () => {
    respondWith(200, databaseDto())

    await editDatabaseOption("d1", "p1", "o 1", { set: { name: "Uno" }, clear: ["color"] })

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases/d1/properties/p1/options/o%201")
    expect(init.method).toBe("PUT")
    expect(body).toEqual({ set: { name: "Uno" }, clear: ["color"] })
  })

  it("moves an option after another, or to the start with none", async () => {
    respondWith(200, databaseDto())

    await moveDatabaseOption("d1", "p1", "o1", { afterOptionId: "o2" })
    expect(lastRequest().url).toBe("/api/databases/d1/properties/p1/options/o1/position")
    expect(lastRequest().init.method).toBe("PUT")
    expect(lastRequest().body).toEqual({ afterOptionId: "o2" })

    await moveDatabaseOption("d1", "p1", "o1")
    expect(lastRequest().body).toEqual({ afterOptionId: null })
  })

  it("passes a refusal on as an api error", async () => {
    respondWith(400, { error: "database_property_reserved", message: "No." })

    await expect(editDatabaseProperty("d1", "title", { set: { type: "text" } })).rejects.toMatchObject({ status: 400 })
  })
})

describe("view, filter and sort requests", () => {
  it("adds a view", async () => {
    respondWith(200, databaseDto())

    await addDatabaseView("d 1", { name: "Board", layout: "board" })

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases/d%201/views")
    expect(init.method).toBe("POST")
    expect(body).toEqual({ name: "Board", layout: "board" })
  })

  it("adds a view that starts with the order of another", async () => {
    respondWith(200, databaseDto())

    await addDatabaseView("d1", { name: "Table", layout: "table", orderFromViewId: "v1" })

    expect(lastRequest().body).toEqual({ name: "Table", layout: "table", orderFromViewId: "v1" })
  })

  it("edits a view with set and clear", async () => {
    respondWith(200, databaseDto())

    await editDatabaseView("d1", "v 1", {
      set: { name: "All", widths: { p1: 120 }, group: { propertyId: "p2", hideEmpty: true } },
      clear: ["visible"],
    })

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases/d1/views/v%201")
    expect(init.method).toBe("PUT")
    expect(body).toEqual({
      set: { name: "All", widths: { p1: 120 }, group: { propertyId: "p2", hideEmpty: true } },
      clear: ["visible"],
    })
  })

  it("deletes and duplicates a view", async () => {
    respondWith(200, databaseDto())

    await deleteDatabaseView("d1", "v1")
    expect(lastRequest().url).toBe("/api/databases/d1/views/v1")
    expect(lastRequest().init.method).toBe("DELETE")
    expect(lastRequest().init.body).toBeUndefined()

    await duplicateDatabaseView("d1", "v1")
    expect(lastRequest().url).toBe("/api/databases/d1/views/v1/duplicate")
    expect(lastRequest().init.method).toBe("POST")
  })

  it("adds a filter with a value and one without", async () => {
    respondWith(200, databaseDto())

    await addViewFilter("d1", "v1", { propertyId: "p1", condition: "contains", value: "a" })
    expect(lastRequest().url).toBe("/api/databases/d1/views/v1/filters")
    expect(lastRequest().init.method).toBe("POST")
    expect(lastRequest().body).toEqual({ propertyId: "p1", condition: "contains", value: "a" })

    await addViewFilter("d1", "v1", { propertyId: "p1", condition: "is_empty" })
    expect(lastRequest().body).toEqual({ propertyId: "p1", condition: "is_empty" })
  })

  it("edits and deletes a filter", async () => {
    respondWith(200, databaseDto())

    await editViewFilter("d1", "v1", "f 1", { set: { condition: "equals" }, clear: ["value"] })
    expect(lastRequest().url).toBe("/api/databases/d1/views/v1/filters/f%201")
    expect(lastRequest().init.method).toBe("PUT")
    expect(lastRequest().body).toEqual({ set: { condition: "equals" }, clear: ["value"] })

    await deleteViewFilter("d1", "v1", "f1")
    expect(lastRequest().url).toBe("/api/databases/d1/views/v1/filters/f1")
    expect(lastRequest().init.method).toBe("DELETE")
  })

  it("adds, edits, moves and deletes a sort", async () => {
    respondWith(200, databaseDto())

    await addViewSort("d1", "v1", { propertyId: "p1", direction: "desc" })
    expect(lastRequest().url).toBe("/api/databases/d1/views/v1/sorts")
    expect(lastRequest().init.method).toBe("POST")
    expect(lastRequest().body).toEqual({ propertyId: "p1", direction: "desc" })

    await editViewSort("d1", "v1", "s 1", { set: { direction: "asc" } })
    expect(lastRequest().url).toBe("/api/databases/d1/views/v1/sorts/s%201")
    expect(lastRequest().init.method).toBe("PUT")
    expect(lastRequest().body).toEqual({ set: { direction: "asc" } })

    await moveViewSort("d1", "v1", "s1", { afterSortId: "s2" })
    expect(lastRequest().url).toBe("/api/databases/d1/views/v1/sorts/s1/position")
    expect(lastRequest().init.method).toBe("PUT")
    expect(lastRequest().body).toEqual({ afterSortId: "s2" })

    await moveViewSort("d1", "v1", "s1")
    expect(lastRequest().body).toEqual({ afterSortId: null })

    await deleteViewSort("d1", "v1", "s1")
    expect(lastRequest().url).toBe("/api/databases/d1/views/v1/sorts/s1")
    expect(lastRequest().init.method).toBe("DELETE")
  })

  it("passes a last view refusal on as an api error", async () => {
    respondWith(409, { error: "database_last_view", message: "No." })

    await expect(deleteDatabaseView("d1", "v1")).rejects.toMatchObject({ status: 409 })
  })
})

describe("writeDatabaseIfNewer", () => {
  it("fills an empty cache", () => {
    const client = new QueryClient()

    expect(writeDatabaseIfNewer(client, databaseDto())).toBe(true)
    expect(client.getQueryData(databaseKey("d1"))).toEqual(databaseDto())
  })

  it("replaces an older copy and one with the same stamp", () => {
    const client = new QueryClient()
    client.setQueryData(databaseKey("d1"), databaseDto({ title: "old", updatedAt: "2026-12-02T08:59:00+00:00" }))

    expect(writeDatabaseIfNewer(client, databaseDto({ title: "new" }))).toBe(true)
    expect(writeDatabaseIfNewer(client, databaseDto({ title: "same stamp" }))).toBe(true)
    expect(client.getQueryData<DatabaseDto>(databaseKey("d1"))?.title).toBe("same stamp")
  })

  it("tells apart two stamps inside the same millisecond", () => {
    const client = new QueryClient()
    const newer = databaseDto({ title: "newer", updatedAt: "2026-12-02T09:00:00.1234568+00:00" })
    client.setQueryData(databaseKey("d1"), newer)

    expect(writeDatabaseIfNewer(client, databaseDto({ title: "late", updatedAt: "2026-12-02T09:00:00.1234561+00:00" }))).toBe(false)
    expect(client.getQueryData(databaseKey("d1"))).toEqual(newer)
    expect(writeDatabaseIfNewer(client, databaseDto({ title: "later", updatedAt: "2026-12-02T09:00:00.1234569+00:00" }))).toBe(true)
  })

  it("keeps a newer copy when a late response arrives out of order", () => {
    const client = new QueryClient()
    const newer = databaseDto({ title: "newer", updatedAt: "2026-12-02T09:00:05+00:00" })
    client.setQueryData(databaseKey("d1"), newer)

    expect(writeDatabaseIfNewer(client, databaseDto({ title: "late", updatedAt: "2026-12-02T09:00:01+00:00" }))).toBe(false)
    expect(client.getQueryData(databaseKey("d1"))).toEqual(newer)
  })

  it("leaves the rows cached", () => {
    const client = new QueryClient()
    client.setQueryData(databaseRowsKey("d1"), ["row"])

    writeDatabaseIfNewer(client, databaseDto())

    expect(client.getQueryData(databaseRowsKey("d1"))).toEqual(["row"])
  })
})

describe("the database list and batch row trash", () => {
  it("keeps the list key under the prefix and apart from every database", () => {
    expect(databaseListKey).toEqual(["databases", "list"])
    expect(databaseKey("list")).not.toEqual(databaseListKey)
    expect(databaseKey("d1").slice(0, 2)).not.toEqual(databaseListKey)
  })

  it("reads the list with a plain GET", async () => {
    const item = { id: "d1", title: "Tasks", placement: "page", hostNoteId: "h", isLive: true, updatedAt: "2026-12-02T08:00:00+00:00" }
    respondWith(200, [item])

    const list = await fetchDatabases()

    const { url, init } = lastRequest()
    expect(url).toBe("/api/databases")
    expect(init.method ?? "GET").toBe("GET")
    expect(list).toEqual([item])
  })

  it("posts the row ids to the database's trash route and returns the action and skipped rows", async () => {
    const result = { action: { batchId: "b1", entries: [], skippedCount: 0 }, skipped: ["n2"] }
    respondWith(200, result)

    const answer = await trashDatabaseRows("d 1", ["n1", "n2"])

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases/d%201/rows/trash")
    expect(init.method).toBe("POST")
    expect(body).toEqual({ noteIds: ["n1", "n2"] })
    expect(answer).toEqual(result)
  })

  it("sends the expected updated time and title and returns the rows it left alone", async () => {
    const result = { action: { batchId: "b1", entries: [], skippedCount: 0, failedCount: 2 }, skipped: [], changed: ["n2"] }
    respondWith(200, result)

    const answer = await trashDatabaseRows("d1", ["n1", "n2"], { n1: { values: { p1: { t: "text", v: "a" } }, title: "A" } })

    expect(lastRequest().body).toEqual({ noteIds: ["n1", "n2"], expect: { n1: { values: { p1: { t: "text", v: "a" } }, title: "A" } } })
    expect(answer.changed).toEqual(["n2"])
    expect(answer.action.failedCount).toBe(2)
  })

  it("surfaces a server failure as an ApiError", async () => {
    respondWith(500, { error: "failed", message: "x" })

    await expect(trashDatabaseRows("d1", ["x"])).rejects.toMatchObject({ status: 500 })
  })

  it("posts schema restore changes and returns what applied and what was skipped", async () => {
    const result = { database: { id: "d1" }, applied: [0], skipped: [{ index: 1, reason: "changed" }] }
    respondWith(200, result)

    const answer = await restoreDatabaseSchema("d 1", [{ kind: "title", expect: "B", set: "A" }])

    const { url, init, body } = lastRequest()
    expect(url).toBe("/api/databases/d%201/schema/restore")
    expect(init.method).toBe("POST")
    expect(body).toEqual({ changes: [{ kind: "title", expect: "B", set: "A" }] })
    expect(answer).toEqual(result)
  })
})
