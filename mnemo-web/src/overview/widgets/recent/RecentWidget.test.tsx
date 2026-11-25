// @vitest-environment jsdom

import { act } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"
import { RECENT_CARDS, recentFrameless } from "./layout"
import type { RecentRow } from "./rows"

const state = vi.hoisted(() => ({ data: null as unknown, limit: 0, run: vi.fn(), openImport: vi.fn() }))

vi.mock("@/components/shell/palette/useCommandRunner", () => ({
  useCommandRunner: () => ({ run: state.run, due: 0, choices: () => [] }),
}))
vi.mock("@/library/transfer", () => ({ openImport: state.openImport }))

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
  it("is frameless only when it is one row tall and four wide", () => {
    expect(recentFrameless({ rows: 1 }, 4)).toBe(true)
    expect(recentFrameless({ rows: 1 }, 2)).toBe(false)
    expect(recentFrameless({ rows: 2 }, 4)).toBe(false)
    expect(recentFrameless({ rows: 1 }, 1)).toBe(false)
    expect(RECENT_CARDS).toBe(5)
  })

  it("draws a list of four at 2x1 and asks for no more", () => {
    const view = show(2, 1, { state: "ready", rows: rows.slice(0, 4), retry: () => {} })
    expect(view.querySelectorAll("button[title]").length).toBe(4)
    expect(state.limit).toBe(4)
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

  const empty = { state: "empty", rows: [], retry: () => {} }
  const titles = ["StartNote", "NewDeck", "StartMap", "Import"]

  it("draws four tiles with their hints at 4x1", () => {
    const view = show(4, 1, empty)
    const buttons = [...view.querySelectorAll("button")]
    expect(buttons.map((button) => button.textContent)).toEqual([
      "StartNoteStartNoteHint",
      "NewDeckStartDeckHint",
      "StartMapStartMapHint",
      "ImportStartImportHint",
    ])
    expect(view.querySelector<HTMLElement>("div.grid")?.style.gridTemplateColumns).toContain("repeat(4")
    expect(view.textContent).not.toContain("EmptyState")
  })

  it("names each tile by its title and describes it by its hint", () => {
    const view = show(4, 1, empty)
    for (const button of view.querySelectorAll("button")) {
      const hint = document.getElementById(button.getAttribute("aria-describedby") ?? "")
      expect(hint?.textContent).toMatch(/Hint$/)
      expect(button.textContent?.startsWith(hint?.previousElementSibling?.textContent ?? "?")).toBe(true)
    }
  })

  it("draws two columns of tiles on a sunken tone at 2x2", () => {
    const view = show(2, 2, empty)
    expect(view.querySelector<HTMLElement>("div.grid")?.style.gridTemplateColumns).toContain("repeat(2")
    expect(view.textContent).toContain("StartNoteHint")
    expect(view.querySelector("button")?.className).toContain("bg-canvas-sunken")
  })

  it.each([
    [2, 1, 2],
    [1, 2, 1],
  ])("draws compact rows with no hint at %ix%i", (columns, rows, count) => {
    const view = show(columns, rows, empty)
    expect([...view.querySelectorAll("button")].map((button) => button.textContent)).toEqual(titles)
    expect(view.textContent).not.toContain("Hint")
    expect(view.querySelector<HTMLElement>("div.grid")?.style.gridTemplateColumns).toContain(`repeat(${count}`)
    expect(view.querySelector("button")?.className).toContain("bg-canvas-sunken")
  })

  it("wires each start tile to the create and import actions", () => {
    state.run.mockClear()
    state.openImport.mockClear()
    const view = show(4, 1, { state: "empty", rows: [], retry: () => {} })
    const buttons = [...view.querySelectorAll("button")]
    act(() => buttons.forEach((button) => button.click()))
    expect(state.run.mock.calls.map((call) => call[0])).toEqual(["new-page", "new-deck", "new-map"])
    expect(state.openImport).toHaveBeenCalledWith("home")
  })

  it("shows no start tiles once there is something to pick up", () => {
    expect(show(4, 1).textContent).not.toContain("StartNote")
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
