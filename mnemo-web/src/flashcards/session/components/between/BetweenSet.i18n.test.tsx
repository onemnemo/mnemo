// @vitest-environment jsdom

/** The between decks counts read once each against the real English strings. */

import { readFileSync } from "node:fs"
import path from "node:path"

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useI18nStore } from "@/i18n/store"

import { advance, betweenModel, runSet, startRun, type DeckResult } from "../../run"
import { BetweenSet } from "./BetweenSet"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/components/icon/AppIcon", () => ({ AppIcon: () => <span /> }))

const deck = (id: string, due: number) => ({
  id,
  name: id,
  folderId: null,
  icon: null,
  lastStudied: null,
  dueCounts: { new: 0, learning: 0, due, total: due },
})
const order = runSet([deck("a", 30), deck("b", 20), deck("c", 12)] as never)
const finish = (i: number, cards: number): DeckResult => ({
  deck: order[i],
  cards,
  completed: cards,
  planned: cards,
  seconds: cards * 6,
  firstTry: cards,
  grades: { again: 0, hard: 0, good: cards, easy: 0 },
})

const english = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, "../../../../../../Mnemo.Infrastructure/Modules/Flashcards/Translations/en.json"), "utf8"),
) as Record<string, Record<string, string>>

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  useI18nStore.setState({ bundle: english, language: "en", ready: true })
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe("the counts above the bars", () => {
  it("shows the cards left once, with only the figure in bold", () => {
    const model = betweenModel(advance(startRun(order), finish(0, 30)), finish(1, 20))
    act(() => root.render(<BetweenSet model={model} tomorrow={0} />))
    expect(host.textContent).toContain("12 cards left")
    expect(host.textContent).not.toContain("12 cards left12")
    expect([...host.querySelectorAll("b")].map((b) => b.textContent)).toContain("12")
  })

  it("shows the cards due tomorrow once after the last deck", () => {
    const run = advance(advance(startRun(order), finish(0, 30)), finish(1, 20))
    act(() => root.render(<BetweenSet model={betweenModel(run, finish(2, 12))} tomorrow={5} />))
    expect(host.textContent).toContain("5 cards due tomorrow")
    expect(host.textContent).not.toContain("tomorrow5")
  })
})
