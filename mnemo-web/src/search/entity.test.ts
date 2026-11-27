import { describe, expect, it } from "vitest"

import { entityHit, stamp } from "./entity"

describe("entityHit", () => {
  it("names a note, deck or map by its kind and gives it a page", () => {
    expect(entityHit("note", "n1", "Cells")).toEqual({
      id: "note:n1",
      kind: "note",
      entityId: "n1",
      title: "Cells",
      icon: "common/file-text",
      href: "#/notes/n1",
    })
    expect(entityHit("deck", "d1", "Bio").href).toBe("#/flashcard-deck/d1")
    expect(entityHit("map", "m1", "Map").href).toBe("#/mindmap/m1")
  })

  it("gives a card no page of its own", () => {
    expect(entityHit("card", "c1", "Front").href).toBeUndefined()
  })
})

describe("stamp", () => {
  it("reads an ISO date and ignores a missing or broken one", () => {
    expect(stamp("2026-01-02T03:04:05Z")).toBe(Date.parse("2026-01-02T03:04:05Z"))
    expect(stamp(null)).toBeUndefined()
    expect(stamp("not a date")).toBeUndefined()
  })
})
