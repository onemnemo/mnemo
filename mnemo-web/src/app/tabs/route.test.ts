import { describe, expect, it } from "vitest"

import {
  canonicalRoute,
  isEmptyHash,
  isTransientRoute,
  itemOfRoute,
  migrateRoute,
  moduleRouteOf,
  routeHash,
  settingsLinkRoute,
  settledRoute,
} from "./route"

describe("settingsLinkRoute", () => {
  it("names a page only for the trash", () => {
    expect(settingsLinkRoute("trash")).toBe("trash")
    expect(settingsLinkRoute("Trash")).toBe("trash")
    expect(settingsLinkRoute("keyboard")).toBeNull()
    expect(settingsLinkRoute(null)).toBeNull()
  })
})

describe("canonicalRoute", () => {
  it("drops the hash and the leading slash", () => {
    expect(canonicalRoute("#/notes/abc")).toBe("notes/abc")
    expect(canonicalRoute("notes/abc")).toBe("notes/abc")
  })

  it("reads an empty or unknown route as the default page", () => {
    expect(canonicalRoute("")).toBe("overview")
    expect(canonicalRoute("#/")).toBe("overview")
    expect(canonicalRoute("#/soma/x")).toBe("overview")
  })

  it("reads a settings link as Home and keeps the case of other routes", () => {
    expect(canonicalRoute("#/settings/Keyboard")).toBe("overview")
    expect(canonicalRoute("#/notes/AbC")).toBe("notes/AbC")
  })

  it("maps a route saved from settings to the trash or Home", () => {
    expect(migrateRoute("settings/trash")).toBe("trash")
    expect(migrateRoute("settings/keyboard")).toBe("overview")
    expect(migrateRoute("settings")).toBe("overview")
    expect(migrateRoute("notes/a")).toBe("notes/a")
  })

  it("keeps every parameter of a route", () => {
    expect(canonicalRoute("#/flashcard-session/d1/review/due")).toBe("flashcard-session/d1/review/due")
  })
})

describe("route helpers", () => {
  it("round trips a route through its hash", () => {
    expect(routeHash("notes/a")).toBe("#/notes/a")
  })

  it("knows an empty hash", () => {
    expect(isEmptyHash("")).toBe(true)
    expect(isEmptyHash("#")).toBe(true)
    expect(isEmptyHash("#/")).toBe(true)
    expect(isEmptyHash("#/notes")).toBe(false)
  })

  it("calls study and test sessions transient and settles them to the deck", () => {
    expect(isTransientRoute("flashcard-session/d1/review/due")).toBe(true)
    expect(isTransientRoute("flashcard-test/d1")).toBe(true)
    expect(isTransientRoute("flashcard-deck/d1")).toBe(false)
    expect(settledRoute("flashcard-session/d1/review/due")).toBe("flashcard-deck/d1")
    expect(settledRoute("flashcard-test/d1")).toBe("flashcard-deck/d1")
    expect(settledRoute("flashcard-test")).toBe("flashcards")
    expect(settledRoute("notes/a")).toBe("notes/a")
  })

  it("finds the library item a route opens", () => {
    expect(itemOfRoute("notes/a")).toEqual({ kind: "note", id: "a" })
    expect(itemOfRoute("flashcard-deck/d")).toEqual({ kind: "deck", id: "d" })
    expect(itemOfRoute("mindmap/m")).toEqual({ kind: "map", id: "m" })
    expect(itemOfRoute("notes")).toBeNull()
    expect(itemOfRoute("trash")).toBeNull()
  })

  it("names the page a missing item falls back to", () => {
    expect(moduleRouteOf("notes/a")).toBe("notes")
    expect(moduleRouteOf("flashcard-deck/d")).toBe("flashcards")
    expect(moduleRouteOf("mindmap/m")).toBe("mindmap")
  })
})
