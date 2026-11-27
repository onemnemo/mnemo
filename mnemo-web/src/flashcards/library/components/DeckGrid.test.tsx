// @vitest-environment jsdom

/** The deck tile: what it says for every state and how Study behaves. */

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DeckSummaryDto, ForecastDayDto } from "@/api/types"
import { deckMenuItems } from "./deck-row-menu-items"
import { DeckGrid } from "./DeckGrid"

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  peek: vi.fn(),
  forecasts: [] as { deckId: string; days: ForecastDayDto[] }[],
}))

vi.mock("@/app/router", () => ({ navigate: mocks.navigate }))
vi.mock("@/peek/store", () => ({ openDeckInPeek: mocks.peek }))
vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string | number>) =>
    params ? `${key}:${Object.values(params).join("|")}` : key,
}))
vi.mock("@/i18n/store", () => ({
  useI18nStore: Object.assign((select: (state: { language: string }) => unknown) => select({ language: "en" }), {
    getState: () => ({ language: "en" }),
  }),
}))
vi.mock("../../api", () => ({ useDeckForecastsQuery: () => ({ data: mocks.forecasts }) }))
vi.mock("./useDeckMenuEntries", () => ({
  useDeckMenuEntries: (deck: DeckSummaryDto, upToDate: boolean) =>
    deckMenuItems({
      deck,
      upToDate,
      t: (_ns, key) => key,
      on: {
        open: vi.fn(),
        peek: vi.fn(),
        review: vi.fn(),
        cramDue: vi.fn(),
        cramAll: vi.fn(),
        test: vi.fn(),
        rename: vi.fn(),
        reviewSettings: vi.fn(),
        export: vi.fn(),
        remove: vi.fn(),
      },
    }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const deck = (id: string, over: Partial<DeckSummaryDto> & { counts?: [number, number, number] } = {}): DeckSummaryDto => {
  const [fresh, learning, due] = over.counts ?? [0, 0, 0]
  return {
    id,
    folderId: "f1",
    name: id,
    icon: null,
    totalCards: 40,
    lastStudied: "2026-11-20T10:00:00Z",
    dueCounts: { new: fresh, learning, due, total: fresh + learning + due },
    ...over,
  } as unknown as DeckSummaryDto
}

const DECKS = [
  deck("due", { counts: [6, 14, 35] }),
  deck("fresh", { counts: [20, 0, 0] }),
  deck("done", {}),
  deck("never", { counts: [3, 0, 0], lastStudied: null }),
]

const week = (dues: number[]): ForecastDayDto[] =>
  dues.map((due, i) => ({ day: `2026-11-${String(23 + i).padStart(2, "0")}`, due, new: 0 }))

let container: HTMLElement
let root: Root
const onOpenDeck = vi.fn<(id: string) => void>()

function render(decks: DeckSummaryDto[] = DECKS, strict = false) {
  const grid = <DeckGrid decks={decks} folderNames={new Map([["f1", "Unit 1"]])} onOpenDeck={onOpenDeck} />
  act(() => root.render(strict ? <StrictMode>{grid}</StrictMode> : grid))
}

function tile(name: string): HTMLElement {
  return container.querySelector<HTMLElement>(`button[aria-label^="${name},"]`)!.parentElement!
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mocks.forecasts = [{ deckId: "done", days: week([0, 0, 0, 12, 3, 0, 5]) }]
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("the stats and the week", () => {
  it("writes today's figure and charts seven days", () => {
    render()

    expect(tile("due").textContent).toContain("49")
    expect(tile("due").textContent).toContain("TileDueTodayWithNewFormat:6")
    expect(tile("fresh").textContent).toContain("TileNewToday")
    expect(tile("never").textContent).toContain("TileNewNotStarted")
    expect(tile("done").textContent).toContain("TileNextReviews")
    const chart = tile("done").querySelector('[role="img"]')!
    expect(chart.getAttribute("aria-label")).toContain("Thu 12")
    expect(chart.querySelectorAll("em")).toHaveLength(7)
    expect(chart.querySelectorAll("i")).toHaveLength(7)
  })

  it("keeps a flat line for a deck with nothing scheduled", () => {
    render([deck("flat", { counts: [3, 0, 0], lastStudied: null })])

    const bars = [...tile("flat").querySelectorAll<HTMLElement>('[role="img"] i')]
    expect(bars).toHaveLength(7)
    expect(bars.every((bar) => bar.className.includes("h-0.5"))).toBe(true)
  })

  it("colours only today's bar", () => {
    mocks.forecasts = [{ deckId: "due", days: week([49, 5, 0, 8, 0, 0, 2]) }]
    render()

    const bars = [...tile("due").querySelectorAll<HTMLElement>('[role="img"] i')]
    expect(bars[0].className).toContain("bg-due")
    expect(bars.slice(1).some((bar) => bar.className.includes("bg-due"))).toBe(false)
  })
})

describe("the tile", () => {
  it("keeps Study out of reach until hovered or focused and starts a session from it", () => {
    render()

    const study = [...tile("due").querySelectorAll("button")].find((b) => b.textContent === "Study")!
    const reveal = study.parentElement!.className
    expect(reveal).toContain("pointer-events-none")
    expect(reveal).toContain("opacity-0")
    expect(reveal).toContain("group-hover/deck:pointer-events-auto")
    expect(reveal).toContain("group-focus-within/deck:pointer-events-auto")
    expect(reveal).toContain("[@media(hover:none)]:pointer-events-auto")

    act(() => study.click())
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "due", "review", "due")
    expect(onOpenDeck).not.toHaveBeenCalled()
  })

  it("names the tile with its status and nests no button in a button", () => {
    render()

    expect(tile("due").querySelector("button.inset-0")!.getAttribute("aria-label")).toContain("TileSummaryDue:49")
    expect(container.querySelector("button button, [role=button] button")).toBeNull()
  })

  it("disables Study on a deck with nothing to study", () => {
    render()

    const study = [...tile("done").querySelectorAll("button")].find((b) => b.textContent === "Study")!
    expect(study.disabled).toBe(true)
  })

  it("opens the deck on click and peeks on alt click", () => {
    render()
    const open = (name: string) => container.querySelector<HTMLButtonElement>(`button[aria-label^="${name},"]`)!

    act(() => open("fresh").click())
    expect(onOpenDeck).toHaveBeenLastCalledWith("fresh")

    act(() => {
      open("due").dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }))
    })
    expect(mocks.peek).toHaveBeenCalledWith("due")
  })

  it("has no middle dot between its facts", () => {
    render()

    expect(container.textContent).not.toContain("·")
  })

  it("renders under StrictMode", () => {
    render(DECKS, true)

    expect(container.querySelectorAll("button.inset-0").length).toBe(DECKS.length)
  })
})
