// @vitest-environment jsdom

/** The three tile looks: what each says for every state, how Study behaves, and the switch between them. */

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DeckSummaryDto, ForecastDayDto } from "@/api/types"
import { deckMenuItems } from "./deck-row-menu-items"
import { TILE_LOOK_EVENT, TILE_LOOK_KEY, type TileLook } from "../tile-look"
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
    cover: { type: "classic", front: `Front of ${id}` },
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

function render(look: TileLook, decks: DeckSummaryDto[] = DECKS, strict = false) {
  localStorage.setItem(TILE_LOOK_KEY, look)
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

describe("A, card covers", () => {
  it("shows the first card as the picture and one status per tile", () => {
    render("cover")

    expect(tile("due").textContent).toContain("Front of due")
    expect(tile("due").textContent).toContain("49")
    expect(tile("due").textContent).toContain("TileLabelDue")
    expect(tile("fresh").textContent).toContain("TileLabelNew")
    expect(tile("never").textContent).toContain("SummaryNewFormat:3")
    expect(tile("never").textContent).toContain("TileLabelNotStarted")
    expect(tile("done").textContent).toContain("Thu")
    expect(tile("done").textContent).toContain("TileLabelNextDue")
  })

  it("draws a cloze deletion as a blank rather than as its marker", () => {
    render("cover", [deck("cloze", { cover: { type: "cloze", front: "Anatomy studies the […] of the body", } })])

    expect(tile("cloze").textContent).toContain("Anatomy studies the")
    expect(tile("cloze").textContent).toContain("of the body")
    expect(tile("cloze").textContent).not.toContain("[…]")
  })

  it("covers an occlusion deck with its text front and never a bare image", () => {
    render("cover", [deck("occ", { cover: { type: "occlusion", front: "Label the cell" } })])

    expect(tile("occ").textContent).toContain("Label the cell")
    expect(tile("occ").querySelector("img")).toBeNull()
  })

  it("keeps formatting whole around a cloze blank", () => {
    render("cover", [deck("cloze", { cover: { type: "cloze", front: "Say **the […] of** it" } })])

    const strong = tile("cloze").querySelector("strong")!
    expect(strong.textContent).toBe("the  of")
    expect(strong.querySelector("span")).not.toBeNull()
    expect(tile("cloze").textContent).not.toContain("**")
  })

  it("leaves a literal marker alone on a card that is not cloze", () => {
    render("cover", [deck("plain", { cover: { type: "classic", front: "Type […] to skip" } })])

    expect(tile("plain").textContent).toContain("[…]")
  })

  it("copes with a deck that has no first card", () => {
    render("cover", [deck("empty", { totalCards: 0, cover: null })])

    expect(tile("empty").textContent).toContain("DeckEmptyTitle")
    expect(tile("empty").querySelector("img")).toBeNull()
  })
})

describe("B, week ahead", () => {
  it("writes today's figure and charts seven days", () => {
    render("week")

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
    render("week", [deck("flat", { counts: [3, 0, 0], lastStudied: null })])

    const bars = [...tile("flat").querySelectorAll<HTMLElement>('[role="img"] i')]
    expect(bars).toHaveLength(7)
    expect(bars.every((bar) => bar.className.includes("h-0.5"))).toBe(true)
  })

  it("colours only today's bar", () => {
    mocks.forecasts = [{ deckId: "due", days: week([49, 5, 0, 8, 0, 0, 2]) }]
    render("week")

    const bars = [...tile("due").querySelectorAll<HTMLElement>('[role="img"] i')]
    expect(bars[0].className).toContain("bg-due")
    expect(bars.slice(1).some((bar) => bar.className.includes("bg-due"))).toBe(false)
  })
})

describe("C, quiet cards", () => {
  it("writes the work out with labels and drops the zeros", () => {
    render("quiet")

    const text = tile("due").textContent!
    expect(text).toContain("TileLabelDue")
    expect(text).toContain("TileLabelLearning")
    expect(text).toContain("TileLabelNew")
    const fresh = tile("fresh").textContent!
    expect(fresh).toContain("TileLabelNew")
    expect(fresh).not.toContain("TileLabelDue")
    expect(fresh).not.toContain("TileLabelLearning")
    expect(tile("never").textContent).toContain("DeckNotStarted")
    expect(tile("done").textContent).toContain("TileNextReviewsFormat:Thu")
  })

  it("colours the due count and nothing else", () => {
    render("quiet")

    const coloured = [...tile("due").querySelectorAll("b")].filter((b) => b.className.includes("text-due"))
    expect(coloured.map((b) => b.textContent)).toEqual(["35"])
  })

  it("lets the name run to two lines", () => {
    render("quiet")

    expect(tile("due").innerHTML).toContain("line-clamp-2")
  })
})

describe("every look", () => {
  const looks: TileLook[] = ["cover", "week", "quiet"]

  it.each(looks)("keeps Study out of reach until hovered or focused and starts a session from it (%s)", (look) => {
    render(look)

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

  it.each(looks)("names the tile with its status and nests no button in a button (%s)", (look) => {
    render(look)

    expect(tile("due").querySelector("button.inset-0")!.getAttribute("aria-label")).toContain("49 TileLabelDue")
    expect(container.querySelector("button button, [role=button] button")).toBeNull()
  })

  it.each(looks)("disables Study on a deck with nothing to study (%s)", (look) => {
    render(look)

    const study = [...tile("done").querySelectorAll("button")].find((b) => b.textContent === "Study")!
    expect(study.disabled).toBe(true)
  })

  it.each(looks)("opens the deck on click and peeks on alt click (%s)", (look) => {
    render(look)
    const open = (name: string) => container.querySelector<HTMLButtonElement>(`button[aria-label^="${name},"]`)!

    act(() => open("fresh").click())
    expect(onOpenDeck).toHaveBeenLastCalledWith("fresh")

    act(() => {
      open("due").dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }))
    })
    expect(mocks.peek).toHaveBeenCalledWith("due")
  })

  it.each(looks)("has no middle dot between its facts (%s)", (look) => {
    render(look)

    expect(container.textContent).not.toContain("·")
  })

  it.each(looks)("renders under StrictMode (%s)", (look) => {
    render(look, DECKS, true)

    expect(container.querySelectorAll("button.inset-0").length).toBe(DECKS.length)
  })
})

describe("the look switch", () => {
  it("starts on the cover look when nothing is stored", () => {
    act(() => root.render(<DeckGrid decks={DECKS} folderNames={new Map()} onOpenDeck={onOpenDeck} />))

    expect(container.querySelector(".h-\\[194px\\]")).not.toBeNull()
  })

  it("falls back to the cover look for a value it does not know", () => {
    localStorage.setItem(TILE_LOOK_KEY, "wide")
    act(() => root.render(<DeckGrid decks={DECKS} folderNames={new Map()} onOpenDeck={onOpenDeck} />))

    expect(container.querySelector(".h-\\[194px\\]")).not.toBeNull()
  })

  it("follows the stored look when the switch fires", () => {
    render("cover")
    expect(container.querySelector(".h-\\[194px\\]")).not.toBeNull()

    act(() => {
      localStorage.setItem(TILE_LOOK_KEY, "week")
      window.dispatchEvent(new Event(TILE_LOOK_EVENT))
    })
    expect(container.querySelector(".h-\\[148px\\]")).not.toBeNull()
    expect(container.querySelector(".h-\\[194px\\]")).toBeNull()

    act(() => {
      localStorage.setItem(TILE_LOOK_KEY, "quiet")
      window.dispatchEvent(new Event(TILE_LOOK_EVENT))
    })
    expect(container.querySelector(".h-\\[156px\\]")).not.toBeNull()
  })
})
