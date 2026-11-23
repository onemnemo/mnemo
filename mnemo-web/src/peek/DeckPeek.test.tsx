// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CardPageDto, CardViewDto, DeckSummaryDto } from "@/api/types"
import { DeckPeek } from "./renderers/DeckPeek"
import { useCardEditor } from "@/flashcards/editor/store"
import { useSession } from "@/flashcards/session/store"
import { navigate } from "@/app/router"

import { useDeckStudy } from "./renderers/deck-study"
import { usePeekStore } from "./store"

vi.mock("@/app/router", () => ({ navigate: vi.fn() }))

vi.mock("@/flashcards/session/SessionPage", () => ({
  SessionPage: ({ embedded }: { embedded?: { onExit: () => void } }) => (
    <button data-testid="session" onClick={embedded?.onExit} />
  ),
}))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string | number>) =>
    params?.count !== undefined ? `${key} ${String(params.count)}` : key,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DECK = {
  id: "d1",
  name: "Organic Macromolecules",
  icon: null,
  totalCards: 3,
  dueCounts: { new: 0, learning: 0, due: 2, total: 2 },
} as unknown as DeckSummaryDto

function view(id: string, front: string, back: string, type = "classic"): CardViewDto {
  return {
    card: { id, deckId: "d1", type, front, back, tags: [], attachments: [], state: "review", isFlagged: false },
    schedule: { lapses: 0 },
  } as unknown as CardViewDto
}

const CARDS: CardPageDto = {
  items: [view("c1", "What is ATP?", "The energy currency"), view("c2", "[…] are sugars.", "Carbohydrates are sugars.", "cloze")],
  totalCount: 2,
  offset: 0,
  limit: 50,
}

let container: HTMLElement
let root: Root
let fetchSpy: ReturnType<typeof vi.fn>

function answer(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }))
}

async function mount(): Promise<void> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => {
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <DeckPeek deckId="d1" />
        </QueryClientProvider>
      </StrictMode>,
    )
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
}

beforeEach(() => {
  fetchSpy = vi.fn((url: string) => (String(url).includes("/cards") ? answer(CARDS) : answer(DECK)))
  vi.stubGlobal("fetch", fetchSpy)
  usePeekStore.setState({ item: { kind: "deck", id: "d1" } })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  usePeekStore.setState({ item: null })
  useCardEditor.getState().close()
  useDeckStudy.setState({ deckId: null })
  useSession.setState({ status: "idle" })
})

describe("DeckPeek", () => {
  it("shows the deck name, its counts and each card's question and answer", async () => {
    await mount()

    expect(container.querySelector("h1")?.textContent).toBe("Organic Macromolecules")
    expect(container.textContent).toContain("DeckCardCountMany 3")
    expect(container.textContent).toContain("DeckStatDueFormat")
    const rows = container.querySelectorAll("[data-card-id]")
    expect(rows).toHaveLength(2)
    expect(rows[0]?.textContent).toContain("What is ATP?")
    expect(rows[0]?.textContent).toContain("The energy currency")
  })

  it("draws a cloze gap as a chip rather than as bracketed text", async () => {
    await mount()

    const second = container.querySelector('[data-card-id="c2"]')
    expect(second?.textContent).not.toContain("[")
    expect(second?.querySelector("span.rounded-md")?.textContent).toBe("…")
  })

  it("asks for cards in pages of fifty", async () => {
    await mount()

    const url = String(fetchSpy.mock.calls.find((call) => String(call[0]).includes("/cards"))?.[0])
    expect(url).toContain("limit=50")
    expect(url).toContain("offset=0")
  })

  it("closes the peek when the deck is gone", async () => {
    fetchSpy.mockImplementation((url: string) =>
      String(url).includes("/cards") ? answer(CARDS) : answer({ title: "gone" }, 404),
    )
    await mount()

    expect(usePeekStore.getState().item).toBeNull()
  })
})

describe("editing from the deck peek", () => {
  it("opens the card editor on double click", async () => {
    await mount()

    const row = container.querySelector('[data-card-id="c1"]') as HTMLElement
    act(() => {
      row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
    })

    expect(useCardEditor.getState().target).toEqual({ kind: "edit", deckId: "d1", cardId: "c1" })
  })

  it("opens the card editor from the pencil on a card", async () => {
    await mount()

    const pencil = container.querySelector('[data-card-id="c2"] button') as HTMLButtonElement
    act(() => pencil.click())

    expect(useCardEditor.getState().target).toEqual({ kind: "edit", deckId: "d1", cardId: "c2" })
  })

  it("opens the editor in add mode for this deck", async () => {
    await mount()

    const add = [...container.querySelectorAll("button")].find((button) => button.textContent === "AddCard")
    act(() => add?.click())

    expect(useCardEditor.getState().target).toEqual({ kind: "add", deckId: "d1" })
  })

  it("lists a card the editor just saved, because the cards sit under the deck's own key", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    await act(async () => {
      root.render(
        <StrictMode>
          <QueryClientProvider client={client}>
            <DeckPeek deckId="d1" />
          </QueryClientProvider>
        </StrictMode>,
      )
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(container.querySelectorAll("[data-card-id]")).toHaveLength(2)

    const grown: CardPageDto = { ...CARDS, items: [...CARDS.items, view("c3", "New question", "New answer")], totalCount: 3 }
    fetchSpy.mockImplementation((url: string) => (String(url).includes("/cards") ? answer(grown) : answer(DECK)))
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["flashcards", "deck", "d1"] })
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(container.querySelectorAll("[data-card-id]")).toHaveLength(3)
  })
})

describe("studying in the deck peek", () => {
  const study = () => [...container.querySelectorAll("button")].find((button) => button.textContent === "Study")

  it("swaps the deck for the session and back when the session exits", async () => {
    await mount()

    await act(async () => {
      study()?.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(useDeckStudy.getState().deckId).toBe("d1")
    expect(container.querySelector('[data-testid="session"]')).not.toBeNull()
    expect(container.querySelector("h1")).toBeNull()

    act(() => (container.querySelector('[data-testid="session"]') as HTMLElement).click())
    expect(useDeckStudy.getState().deckId).toBeNull()
    expect(container.querySelector("h1")?.textContent).toBe("Organic Macromolecules")
  })

  it("reads the deck again after a session so the counts match the grades", async () => {
    await mount()
    await act(async () => {
      study()?.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    const before = fetchSpy.mock.calls.length

    await act(async () => {
      ;(container.querySelector('[data-testid="session"]') as HTMLElement).click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(fetchSpy.mock.calls.length).toBeGreaterThan(before)
  })

  it("claims no study once the peek is gone", async () => {
    await mount()
    await act(async () => {
      study()?.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    act(() => root.unmount())

    expect(useDeckStudy.getState().deckId).toBeNull()
    root = createRoot(container)
  })
  it("does not start a second session over one the study page holds, and opens the deck in full", async () => {
    useSession.setState({ status: "ready" })
    await mount()

    await act(async () => {
      study()?.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(useDeckStudy.getState().deckId).toBeNull()
    expect(vi.mocked(navigate)).toHaveBeenCalledWith("flashcard-deck", "d1")
  })

  it("disables Study for a deck that was studied and owes nothing", async () => {
    fetchSpy.mockImplementation((url: string) =>
      String(url).includes("/cards")
        ? answer(CARDS)
        : answer({ ...DECK, dueCounts: { total: 0 }, lastStudied: "2026-11-01T00:00:00Z" }),
    )
    await mount()

    expect(study()?.disabled).toBe(true)
  })

  it("keeps Study on for a deck that was never studied", async () => {
    fetchSpy.mockImplementation((url: string) =>
      String(url).includes("/cards") ? answer(CARDS) : answer({ ...DECK, dueCounts: { total: 0 }, lastStudied: null }),
    )
    await mount()

    expect(study()?.disabled).toBe(false)
  })
})

