// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"
import { recentNotesFrameless } from "./layout"

const state = vi.hoisted(() => ({ data: null as unknown }))

vi.mock("./useRecentNotes", () => ({ useRecentNotes: () => state.data }))

const rows = Array.from({ length: 10 }, (_, index) => ({
  noteId: `n${index}`,
  title: `Note ${index}`,
  meta: `Biology / Cells · ${index}d`,
  date: `${index}d`,
  emoji: index === 0 ? "🍋" : null,
}))

const ready = { state: "ready", rows, retry: () => {} }

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, rowSpan: number, data: unknown = ready) {
  state.data = data
  mounted = mountWidget("mnemo.recent-notes", { columns, rows: rowSpan })
  return mounted.container
}

describe("RecentNotesWidget", () => {
  it("is frameless only at four wide and one row", () => {
    expect(recentNotesFrameless({ rows: 1 }, 4)).toBe(true)
    expect(recentNotesFrameless({ rows: 1 }, 2)).toBe(false)
    expect(recentNotesFrameless({ rows: 2 }, 4)).toBe(false)
  })

  it("draws four rows with the date alone at 2x1", () => {
    const view = show(2, 1)
    expect(view.querySelectorAll("button[title]").length).toBe(4)
    expect(view.textContent).not.toContain("Biology")
    expect(view.textContent).toContain("🍋")
  })

  it("draws every row with the folder at 2x2", () => {
    const view = show(2, 2)
    expect(view.querySelectorAll("button[title]").length).toBe(10)
    expect(view.textContent).toContain("Biology / Cells")
  })

  it("draws the date alone in a list at 1x2", () => {
    const view = show(1, 2)
    expect(view.querySelectorAll("button[title]").length).toBe(10)
    expect(view.textContent).not.toContain("Biology")
  })

  it("draws five cards at 4x1", () => {
    expect(show(4, 1).querySelectorAll("button[title]").length).toBe(5)
  })

  it("shows a faint dash and no sentence when the window holds no notes", () => {
    const empty = { state: "empty", rows: [], retry: () => {} }
    for (const [columns, rows] of [[4, 1], [2, 2]]) {
      const view = show(columns, rows, empty)
      expect(view.textContent).toBe("Title")
      expect(view.querySelector(".text-ink-4")).not.toBeNull()
      expect(view.querySelector(".text-ink-4 [aria-hidden]")).not.toBeNull()
      mounted?.unmount()
    }
  })

  it("paints a loading state and an error with a retry", () => {
    expect(show(4, 1, { ...ready, state: "loading" }).querySelectorAll("[data-slot=skeleton]").length).toBe(5)
    mounted?.unmount()
    expect(show(2, 2, { ...ready, state: "error" }).textContent).toContain("Retry")
  })
})
