// @vitest-environment jsdom

/** All three looks, mid set and after the last deck, render the figures the run kept. */

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { BETWEEN_LOOK_EVENT, BETWEEN_LOOK_KEY } from "../../between-look"
import { advance, betweenModel, runSet, startRun, type DeckResult, type RunDeck } from "../../run"
import { BetweenDecks, BetweenFooter } from "./BetweenDecks"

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
  localStorage.clear()
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  localStorage.clear()
})

const props = (model: ReturnType<typeof betweenModel>) => ({ model, folderNames: new Map<string, string>(), tomorrow: 12 })
const mid = () => betweenModel(startRun(order), finish(order[0], 30))
const end = () =>
  betweenModel(advance(advance(startRun(order), finish(order[0], 30)), finish(order[1], 20)), finish(order[2], 10))

describe.each(["scorecard", "set", "ledger"] as const)("the %s look", (look) => {
  beforeEach(() => {
    localStorage.setItem(BETWEEN_LOOK_KEY, look)
  })

  it("names the next deck in the middle of the set", () => {
    act(() => root.render(<StrictMode><BetweenDecks {...props(mid())} /></StrictMode>))
    const screen = host.querySelector("[data-between]")
    expect(screen?.getAttribute("data-between")).toBe(look)
    expect(screen?.textContent).toContain("Biology")
  })

  it("totals the day after the last deck", () => {
    act(() => root.render(<StrictMode><BetweenDecks {...props(end())} /></StrictMode>))
    expect(host.querySelector("[data-between]")?.textContent).toContain("60")
  })

  it("switches to another look when the stored one changes", () => {
    act(() => root.render(<BetweenDecks {...props(mid())} />))
    act(() => {
      localStorage.setItem(BETWEEN_LOOK_KEY, look === "ledger" ? "set" : "ledger")
      window.dispatchEvent(new Event(BETWEEN_LOOK_EVENT))
    })
    expect(host.querySelector("[data-between]")?.getAttribute("data-between")).not.toBe(look)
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
