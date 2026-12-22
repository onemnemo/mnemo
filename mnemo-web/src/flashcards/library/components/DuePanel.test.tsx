// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DueCountsDto } from "@/api/types"

import { NO_AHEAD, type AheadOptions } from "../ahead-target"
import { DuePanel } from "./DuePanel"

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string | number>) =>
    params ? `${String(Object.values(params)[0])} ${key}` : key,
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const busy: DueCountsDto = { new: 334, learning: 80, due: 165, total: 579 }
const choice = (deckId: string, deckName: string, count: number) => ({ deckId, deckName, icon: null, count })
const ahead: AheadOptions = {
  tomorrow: 14,
  week: 58,
  three: [choice("d1", "Anatomy", 14), choice("d3", "Geography", 6)],
  seven: [choice("d2", "A very long deck name about everything", 58), choice("d1", "Anatomy", 31)],
}

function render(props: Partial<Parameters<typeof DuePanel>[0]> & { due: DueCountsDto }) {
  const onStudy = vi.fn()
  const onAhead = vi.fn()
  act(() =>
    root.render(
      <StrictMode>
        <DuePanel ahead={NO_AHEAD} onStudy={onStudy} onAhead={onAhead} {...props} />
      </StrictMode>,
    ),
  )
  return { onStudy, onAhead }
}

describe("the Today box", () => {
  it("sets each count in bold in a legend under the bar, in the order Home uses", () => {
    render({ due: busy })

    const bold = [...container.querySelectorAll("b")].map((b) => b.textContent)
    expect(bold).toEqual(["334", "80", "165"])
  })

  it("puts the time on its own and drops the deck count and the dots", () => {
    render({ due: busy })

    const text = container.textContent ?? ""
    expect(text).toContain("EstimatedMinutesFormat")
    expect(text).not.toContain("DeckCount")
    expect(text).not.toContain("·")
  })

  it("starts the study from the button", () => {
    const { onStudy } = render({ due: busy })

    act(() => container.querySelector<HTMLElement>("button")!.click())

    expect(onStudy).toHaveBeenCalledTimes(1)
  })
})

describe("the caught-up box", () => {
  const caughtUp: DueCountsDto = { new: 0, learning: 0, due: 0, total: 0 }

  const trigger = () => container.querySelector<HTMLButtonElement>("button")!
  const openMenu = () =>
    act(() => {
      trigger().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
    })
  const rows = () => [...document.querySelectorAll<HTMLElement>("[role='menuitem']")]

  it("says it is done and counts tomorrow's cards with one quiet menu button", () => {
    render({ due: caughtUp, ahead })

    expect(container.textContent).toContain("CaughtUpTitle")
    expect(container.textContent).toContain("14 CaughtUpTomorrow")
    expect(container.querySelectorAll("button")).toHaveLength(1)
    expect(trigger().textContent).toContain("StudyAheadMenu")
    expect(trigger().disabled).toBe(false)
  })

  it("falls back to the week when nothing is due tomorrow, and to a plain line when nothing is", () => {
    render({ due: caughtUp, ahead: { ...ahead, tomorrow: 0 } })
    expect(container.textContent).toContain("58 CaughtUpWeek")

    render({ due: caughtUp, ahead: NO_AHEAD })
    expect(container.textContent).toContain("CaughtUpNothingAhead")
  })

  it("lists the decks under each window with their counts", () => {
    render({ due: caughtUp, ahead })
    openMenu()

    const text = document.body.textContent ?? ""
    expect(text.indexOf("StudyAheadNext3Days")).toBeLessThan(text.indexOf("Anatomy14"))
    expect(text.indexOf("StudyAheadNext7Days")).toBeLessThan(text.indexOf("A very long deck name"))
    expect(text.indexOf("Geography6")).toBeLessThan(text.indexOf("StudyAheadNext7Days"))
    expect(rows().map((row) => row.textContent)).toEqual([
      "Anatomy14",
      "Geography6",
      "A very long deck name about everything58",
      "Anatomy31",
    ])
  })

  it("starts an ahead session for the picked deck and window", () => {
    const { onAhead } = render({ due: caughtUp, ahead })
    openMenu()

    act(() => rows()[2]!.click())

    expect(onAhead).toHaveBeenCalledWith("d2", 7)
  })

  it("leaves a window with nothing coming up out of the menu", () => {
    render({ due: caughtUp, ahead: { ...ahead, three: [] } })
    openMenu()

    expect(document.body.textContent).not.toContain("StudyAheadNext3Days")
    expect(rows()).toHaveLength(2)
  })

  it("claims nothing while the forecast loads and keeps the button off", () => {
    render({ due: caughtUp, ahead: null })

    expect(container.textContent).not.toContain("CaughtUpNothingAhead")
    expect(container.textContent).not.toContain("CaughtUpTomorrow")
    expect(trigger().disabled).toBe(true)
  })

  it("disables the button when no deck has anything in the week", () => {
    render({ due: caughtUp, ahead: NO_AHEAD })

    expect(trigger().disabled).toBe(true)
  })
})
