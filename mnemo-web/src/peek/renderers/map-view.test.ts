// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest"

import { MAP_PEEK_VIEW_KEY, readMapPeekView } from "./map-view"

afterEach(() => localStorage.clear())

describe("readMapPeekView", () => {
  it("opens on the map when nothing is stored", () => {
    expect(readMapPeekView()).toBe("map")
  })

  it("reads the outline back", () => {
    localStorage.setItem(MAP_PEEK_VIEW_KEY, "outline")
    expect(readMapPeekView()).toBe("outline")
  })

  it("falls back to the map for a value it does not know", () => {
    localStorage.setItem(MAP_PEEK_VIEW_KEY, "grid")
    expect(readMapPeekView()).toBe("map")
  })
})
