// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"
import { recentCardCount, recentFrameless } from "./layout"
import type { RecentRow } from "./rows"

const state = vi.hoisted(() => ({ data: null as unknown, limit: 0 }))

vi.mock("./useRecent", () => ({
  useRecent: (limit: number) => {
    state.limit = limit
    return state.data
  },
}))

const rows: RecentRow[] = Array.from({ length: 6 }, (_, index) => ({
  kind: index % 2 === 0 ? "note" : "deck",
  id: `r${index}`,
  title: `Row ${index}`,
  icon: index === 0 ? "🍋" : null,
  touchedAt: Date.now() - index * 3_600_000,
  href: `#/notes/r${index}`,
}))

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, rows_: number, data: unknown = { state: "ready", rows, retry: () => {} }) {
  state.data = data
  mounted = mountWidget("mnemo.recent", { columns, rows: rows_ })
  return mounted.container
}

describe("RecentWidget", () => {
  it("is frameless only when it is one row tall and wide", () => {
    expect(recentFrameless({ rows: 1 }, 4)).toBe(true)
    expect(recentFrameless({ rows: 1 }, 2)).toBe(true)
    expect(recentFrameless({ rows: 2 }, 2)).toBe(false)
    expect(recentFrameless({ rows: 1 }, 1)).toBe(false)
    expect(recentCardCount(4)).toBe(5)
    expect(recentCardCount(2)).toBe(3)
  })

  it("draws three cards at 2x1 and asks for no more", () => {
    const view = show(2, 1, { state: "ready", rows: rows.slice(0, 3), retry: () => {} })
    expect(view.querySelectorAll("button[title]").length).toBe(3)
    expect(state.limit).toBe(3)
    expect(view.textContent).toContain("🍋")
  })

  it("draws five cards at 4x1", () => {
    const view = show(4, 1, { state: "ready", rows: rows.slice(0, 5), retry: () => {} })
    expect(view.querySelectorAll("button[title]").length).toBe(5)
    expect(state.limit).toBe(5)
  })

  it.each([
    [2, 2],
    [1, 2],
  ])("draws a list of six at %ix%i", (columns, tall) => {
    const view = show(columns, tall)
    expect(view.querySelectorAll("button[title]").length).toBe(6)
    expect(state.limit).toBe(6)
  })

  it("says so when there is nothing to pick up, in cards and in a list", () => {
    expect(show(4, 1, { state: "empty", rows: [], retry: () => {} }).textContent).toContain("EmptyState")
    mounted?.unmount()
    expect(show(2, 2, { state: "empty", rows: [], retry: () => {} }).textContent).toContain("EmptyState")
  })

  it("paints skeletons while loading", () => {
    expect(show(4, 1, { state: "loading", rows: [], retry: () => {} }).querySelectorAll("[data-slot=skeleton]").length).toBe(5)
    mounted?.unmount()
    expect(show(2, 2, { state: "loading", rows: [], retry: () => {} }).querySelector("[data-slot=skeleton]")).not.toBeNull()
  })

  it("offers a retry on an error", () => {
    expect(show(4, 1, { state: "error", rows: [], retry: () => {} }).textContent).toContain("Retry")
  })
})
