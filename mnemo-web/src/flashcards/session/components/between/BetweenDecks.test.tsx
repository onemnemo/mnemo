// @vitest-environment jsdom

/** The screen between decks, mid set and after the last deck, renders the figures the run kept. */

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { aroundCount } from "@/flashcards/count-label"

import { advance, betweenModel, runSet, startRun, type DeckResult, type RunDeck } from "../../run"
import { BetweenDecks } from "./BetweenDecks"
import { BetweenFooter } from "./BetweenFooter"
import { Em } from "./Em"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string | number>) =>
    params ? `${key}:${Object.values(params).join("|")}` : key,
}))
vi.mock("@/i18n/store", () => ({
  useI18nStore: Object.assign((select: (state: { language: string }) => unknown) => select({ language: "en" }), {
    getState: () => ({ language: "en" }),
  }),
}))
vi.mock("@/components/icon/AppIcon", () => ({ AppIcon: ({ name }: { name: string }) => <span data-icon={name} /> }))

const deck = (id: string, name: string, due: number) => ({
  id,
  name,
  folderId: null,
  icon: null,
  lastStudied: null,
  dueCounts: { new: 0, learning: 0, due, total: due },
})
const order = runSet([deck("a", "Anatomy", 30), deck("b", "Biology", 20), deck("c", "Chemistry", 10)] as never)

function finish(d: RunDeck, cards: number): DeckResult {
  return {
    deck: d,
    cards,
    completed: cards,
    planned: cards,
    seconds: cards * 6,
    firstTry: cards - 2,
    grades: { again: 2, hard: 1, good: cards - 3, easy: 0 },
  }
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const props = (model: ReturnType<typeof betweenModel>) => ({ model, tomorrow: 12 })
const mid = () => betweenModel(startRun(order), finish(order[0], 30))
const end = () =>
  betweenModel(advance(advance(startRun(order), finish(order[0], 30)), finish(order[1], 20)), finish(order[2], 10))

describe("the screen between decks", () => {
  it("names the deck just finished and the deck up next with its size", () => {
    act(() => root.render(<StrictMode><BetweenDecks {...props(mid())} /></StrictMode>))
    const text = host.querySelector("[data-between]")?.textContent ?? ""
    expect(text).toContain("BetweenDeckDoneFormat:Anatomy")
    expect(text).toContain("Biology")
    expect(host.querySelector("[data-figure=next-due]")?.textContent).toBe("20")
    expect(text).toContain("BetweenUpNext")
  })

  it("shows the finished deck's own cards, not the run so far", () => {
    const run = advance(startRun(order), finish(order[0], 30))
    act(() => root.render(<BetweenDecks {...props(betweenModel(run, finish(order[1], 20)))} />))
    const card = host.querySelector("section")?.textContent ?? ""
    expect(card).toContain("BetweenDeckDoneFormat:Biology")
    expect(card).toContain("20")
    expect(card).not.toContain("50")
    expect(host.querySelector("[data-figure=next-due]")?.textContent).toBe("10")
  })

  it("breaks the finished deck's answers into the four grades", () => {
    act(() => root.render(<BetweenDecks {...props(mid())} />))
    const card = host.querySelector("section")
    expect(card?.textContent).toContain("GradeAgain")
    expect(card?.textContent).toContain("GradeEasy")
    expect(card?.querySelectorAll("i[style]").length).toBe(3)
  })

  it("draws one bar per deck, told apart by state", () => {
    act(() => root.render(<BetweenDecks {...props(mid())} />))
    const bars = [...host.querySelectorAll<HTMLElement>("[title] > i")].map((bar) => bar.className)
    expect(bars).toHaveLength(3)
    expect(new Set(bars.map((c) => c.match(/bg-[\w-]+/)?.[0])).size).toBe(3)
  })

  it("totals the day after the last deck", () => {
    act(() => root.render(<StrictMode><BetweenDecks {...props(end())} /></StrictMode>))
    const text = host.querySelector("[data-between]")?.textContent ?? ""
    expect(text).toContain("BetweenSetDone")
    expect(text).toContain("60")
    expect(text).not.toContain("BetweenUpNext")
  })
})

describe("a figure inside a translated sentence", () => {
  it("sets the figure the language placed, not the first matching digits", () => {
    const around = aroundCount((m) => `13個中${m}個のデッキが完了`)
    act(() => root.render(<Em around={around} value={3} />))
    expect(host.querySelector("b")?.textContent).toBe("3")
    expect(host.textContent).toBe("13個中3個のデッキが完了")
  })
})

describe("the bar under the screen", () => {
  it("names the next deck with Space, and the keys for skipping and stopping", () => {
    act(() => root.render(<BetweenFooter model={mid()} onContinue={vi.fn()} onBack={vi.fn()} />))
    expect(host.textContent).toContain("BetweenContinueWith:Biology")
    expect(host.textContent).toContain("StudyKeySpace")
    expect(host.textContent).toContain("BetweenSkipHint:Biology")
  })

  it("goes back to Flashcards with Enter after the last deck", () => {
    act(() => root.render(<BetweenFooter model={end()} onContinue={vi.fn()} onBack={vi.fn()} />))
    expect(host.textContent).toContain("BetweenBackToFlashcards")
    expect(host.textContent).toContain("StudyKeyEnter")
  })
})
