import { describe, expect, it } from "vitest"

import type { DatabaseListItemDto } from "@/api/types"

import { buildPlaces } from "./places"

const database = (id: string, over: Partial<DatabaseListItemDto> = {}): DatabaseListItemDto => ({
  id,
  title: id,
  placement: "inline",
  hostNoteId: "host",
  isLive: true,
  updatedAt: "2026-11-01T00:00:00Z",
  ...over,
})

describe("buildPlaces", () => {
  it("names a row's database and takes a page database's title from its note", () => {
    const places = buildPlaces(
      [database("books"), database("films", { placement: "page", title: "Old name" }), database("blank", { title: " " })],
      [{ id: "host", title: "Films" }],
      "Untitled database",
    )
    expect(places.nameFor({ databaseId: "books" })).toBe("books")
    expect(places.nameFor({ databaseId: "films" })).toBe("Films")
    expect(places.nameFor({ databaseId: "blank" })).toBe("Untitled database")
    expect(places.nameFor({ databaseId: null })).toBeUndefined()
  })

  it("hides the rows of a database that is not live or whose host note is gone", () => {
    const places = buildPlaces(
      [database("live"), database("off", { isLive: false }), database("gone", { hostNoteId: "trashed" })],
      [{ id: "host", title: "Home" }],
      "",
    )
    expect(["live", "off", "gone"].map((databaseId) => places.hides({ databaseId }))).toEqual([false, true, true])
  })

  it("keeps a row whose database it does not know", () => {
    const places = buildPlaces([], [], "")
    expect(places.hides({ databaseId: "new" })).toBe(false)
    expect(places.nameFor({ databaseId: "new" })).toBeUndefined()
  })
})
