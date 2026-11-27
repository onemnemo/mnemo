import { describe, expect, it } from "vitest"

import type { DeckSummaryDto } from "@/api/types"

import {
  advance,
  betweenModel,
  finishedResult,
  firstTryPercent,
  minutesFor,
  minutesOf,
  minutesUnit,
  remaining,
  resultOf,
  runSet,
  skipNext,
  startRun,
  studyDueRoute,
  studyNowRoute,
  tallyLog,
  trackerOf,
  type DeckResult,
  type RunDeck,
} from "./run"

function deck(id: string, due: number, name = id): DeckSummaryDto {
  return {
    id,
    folderId: null,
    name,
    description: null,
    tags: [],
    presetId: "p",
    sortOrder: 0,
    totalCards: 100,
    activeCards: 100,
    suspendedCards: 0,
    dueCounts: { new: 0, learning: 0, due, total: due },
    retentionPercent: 0,
    retentionSampleSize: 0,
    lastStudied: null,
    icon: null,
    createdAt: "",
    updatedAt: "",
  }
}

const progress = (completed: number, total: number) => ({ progress: { new: 0, learning: 0, due: 0, completed, total } })

function finish(d: RunDeck, cards: number): DeckResult {
  return {
    deck: d,
    cards,
    completed: cards,
    planned: cards,
    seconds: cards * 6,
    firstTry: cards - 1,
    grades: { again: 1, hard: 0, good: cards - 1, easy: 0 },
  }
}

describe("runSet", () => {
  it("keeps the decks with work, the one with most due first, and ties by name", () => {
    const set = runSet([deck("c", 5, "C"), deck("idle", 0), deck("a", 5, "A"), deck("big", 30)])
    expect(set.map((d) => d.id)).toEqual(["big", "a", "c"])
  })

  it("carries each deck's due count so the tracker can size decks not yet started", () => {
    expect(runSet([deck("a", 7)])[0].due).toBe(7)
  })
})

describe("studyDueRoute", () => {
  it("is null when nothing is due", () => {
    expect(studyDueRoute([deck("a", 0)])).toBeNull()
  })

  it("opens the one deck itself when only one has work", () => {
    expect(studyDueRoute([deck("a", 3), deck("b", 0)])).toEqual(["a", "review", "due"])
  })

  it("starts the run when several decks have work", () => {
    expect(studyDueRoute([deck("a", 3), deck("b", 2)])).toEqual(["all", "review", "due"])
  })
})

describe("studyNowRoute", () => {
  it("studies what is due", () => {
    expect(studyNowRoute([deck("a", 3), deck("b", 2)])).toEqual(["all", "review", "due"])
  })

  it("reviews the deck with the most work when nothing is due", () => {
    expect(studyNowRoute([deck("a", 0)])).toEqual(["a", "review", "all"])
  })

  it("is null with no decks", () => {
    expect(studyNowRoute([])).toBeNull()
  })
})

describe("the run", () => {
  const order = runSet([deck("a", 30), deck("b", 20), deck("c", 10)])

  it("moves deck by deck in order", () => {
    let run = startRun(order)
    expect(remaining(run).map((d) => d.id)).toEqual(["b", "c"])
    run = advance(run, finish(order[0], 30))
    expect(run.current).toBe(1)
    expect(run.results).toHaveLength(1)
    run = advance(run, finish(order[1], 20))
    expect(run.current).toBe(2)
    run = advance(run, finish(order[2], 10))
    expect(run.current).toBe(order.length)
  })

  it("leaves the skipped deck out and carries on with the one after", () => {
    let run = skipNext(startRun(order))
    expect(remaining(run).map((d) => d.id)).toEqual(["c"])
    run = advance(run, finish(order[0], 30))
    expect(run.order[run.current].id).toBe("c")
  })

  it("passes over a deck that had nothing without recording it", () => {
    const run = advance(startRun(order), null)
    expect(run.results).toHaveLength(0)
    expect(run.current).toBe(1)
  })

  it("does nothing when asked to skip with no deck left", () => {
    const last = advance(advance(advance(startRun(order), null), null), null)
    expect(skipNext(last)).toBe(last)
  })
})

describe("trackerOf", () => {
  const order = runSet([deck("a", 30), deck("b", 20), deck("c", 10)])

  it("sizes the whole set from the library before anything has started", () => {
    expect(trackerOf(startRun(order), null)).toEqual({ done: 0, total: 60 })
  })

  it("counts the live session against its own queue and the rest by what was due", () => {
    expect(trackerOf(startRun(order), progress(12, 28))).toEqual({ done: 12, total: 28 + 20 + 10 })
  })

  it("keeps finished decks in both numbers across the run", () => {
    const run = advance(startRun(order), finish(order[0], 30))
    expect(trackerOf(run, progress(5, 20))).toEqual({ done: 35, total: 30 + 20 + 10 })
  })

  it("drops a skipped deck from the total", () => {
    const run = skipNext(startRun(order))
    expect(trackerOf(run, progress(0, 30))).toEqual({ done: 0, total: 30 + 10 })
  })
})

describe("tallyLog", () => {
  it("counts every answer and each card's first answer once", () => {
    const tally = tallyLog([
      { cardId: "1", grade: "again" },
      { cardId: "2", grade: "good" },
      { cardId: "1", grade: "good" },
      { cardId: "3", grade: "easy" },
    ])
    expect(tally.cards).toBe(3)
    expect(tally.firstTry).toBe(2)
    expect(tally.grades).toEqual({ again: 1, hard: 0, good: 2, easy: 1 })
  })

  it("counts a card answered Good twice as one card, two answers and a first try", () => {
    const tally = tallyLog([
      { cardId: "1", grade: "good" },
      { cardId: "1", grade: "good" },
    ])
    expect(tally).toEqual({ cards: 1, firstTry: 1, grades: { again: 0, hard: 0, good: 2, easy: 0 } })
    expect(firstTryPercent(tally.firstTry, tally.cards)).toBe(100)
  })

  it("reads an empty log as nothing", () => {
    expect(tallyLog([])).toEqual({ cards: 0, firstTry: 0, grades: { again: 0, hard: 0, good: 0, easy: 0 } })
  })
})

describe("resultOf", () => {
  it("takes the queue sizes from the session and the time from the clock", () => {
    const result = resultOf(runSet([deck("a", 4)])[0], progress(4, 4), [{ cardId: "1", grade: "good" }], 90_400)
    expect(result).toMatchObject({ completed: 4, planned: 4, cards: 1, seconds: 90 })
  })
})

describe("finishedResult", () => {
  const a = runSet([deck("a", 4)])[0]
  const done = (deckId: string, startedEmpty = false) => ({ deckId, startedEmpty, ...progress(4, 4) })

  it("builds the result of the deck the session belongs to", () => {
    expect(finishedResult(a, done("a"), [], 1000)).toMatchObject({ completed: 4, seconds: 1 })
  })

  it("is null for another deck's session, an empty one or no session", () => {
    expect(finishedResult(a, done("b"), [], 0)).toBeNull()
    expect(finishedResult(a, done("a", true), [], 0)).toBeNull()
    expect(finishedResult(a, null, [], 0)).toBeNull()
    expect(finishedResult(null, done("a"), [], 0)).toBeNull()
  })
})

describe("figures", () => {
  it("rounds first try to a whole percent and reads zero cards as zero", () => {
    expect(firstTryPercent(118, 134)).toBe(88)
    expect(firstTryPercent(0, 0)).toBe(0)
  })

  it("never shows less than a minute for anything that took time", () => {
    expect(minutesOf(0)).toBe(0)
    expect(minutesOf(20)).toBe(1)
    expect(minutesOf(840)).toBe(14)
  })

  it("estimates minutes from the pace so far and falls back to the library rate", () => {
    expect(minutesFor(60, 6)).toBe(6)
    expect(minutesFor(0, 6)).toBe(0)
    expect(minutesFor(22, 0)).toBeGreaterThan(0)
  })
})

describe("betweenModel", () => {
  const order = runSet([deck("a", 30), deck("b", 20), deck("c", 10)])

  it("names the next deck and what is left after the one just finished", () => {
    const model = betweenModel(startRun(order), finish(order[0], 30))
    expect(model.last).toBe(false)
    expect(model.next?.id).toBe("b")
    expect(model.cardsLeft).toBe(30)
    expect(model.deckCount).toBe(3)
    expect(model.results).toHaveLength(1)
    expect(model.totals.cards).toBe(30)
  })

  it("draws one bar per deck, with the skipped one marked and the passed over one left out", () => {
    const run = skipNext(startRun(order))
    const model = betweenModel(run, finish(order[0], 30))
    expect(model.bars.map((b) => [b.deck.id, b.state])).toEqual([
      ["a", "done"],
      ["b", "skipped"],
      ["c", "next"],
    ])
  })

  it("is the end once no deck is left, with every result totalled", () => {
    const run = advance(advance(startRun(order), finish(order[0], 30)), finish(order[1], 20))
    const model = betweenModel(run, finish(order[2], 10))
    expect(model.last).toBe(true)
    expect(model.next).toBeNull()
    expect(model.totals.cards).toBe(60)
    expect(model.results).toHaveLength(3)
  })
})

describe("minutesUnit", () => {
  it("keeps what is left of the minutes format once the number is taken out", () => {
    const fc = (_key: string, params?: Record<string, string | number>) => `${params?.[0]} min`
    expect(minutesUnit(fc)).toBe("min")
  })
})
