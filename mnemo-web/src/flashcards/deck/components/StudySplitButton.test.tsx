// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { StudySplitButton } from "./StudySplitButton"

const mocks = vi.hoisted(() => ({ navigate: vi.fn() }))

vi.mock("@/app/router", () => ({ navigate: mocks.navigate }))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(() => {
  mocks.navigate.mockClear()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function mount(over: Partial<Parameters<typeof StudySplitButton>[0]> = {}) {
  act(() =>
    root.render(
      <StrictMode>
        <StudySplitButton deckId="d1" dueCount={20} allCount={400} ahead3={36} ahead7={90} {...over} />
      </StrictMode>,
    ),
  )
}

function openMenu() {
  act(() => {
    container
      .querySelector<HTMLElement>("[aria-label='StudyModes']")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
  })
}

function rows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("[role='menuitem']")]
}

function rowNamed(name: string): HTMLElement {
  const row = rows().find((candidate) => candidate.textContent?.includes(name))
  if (!row) throw new Error(`no row ${name}`)
  return row
}

function press(row: HTMLElement, key: string) {
  act(() => {
    row.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
  })
}

describe("the study menu", () => {
  it("is one flat list with a count on the rows that have one and nothing nested", () => {
    mount()
    openMenu()

    expect(rows().map((row) => row.textContent?.replace(/\s+/g, ""))).toEqual([
      "SessionReview20",
      "StudyAhead3DaysLabel36",
      "StudyAhead7DaysLabel90",
      "StudyCramDueLabel",
      "StudyCramAllLabel400",
      "SessionTest400",
    ])
    expect(document.querySelector("[aria-haspopup='menu'][role='menuitem']")).toBeNull()
  })

  it("marks each row with a small icon", () => {
    mount()
    openMenu()

    const icons = rows().map((row) => row.querySelector("svg, [data-icon]") !== null)
    expect(icons).toEqual([true, true, true, true, true, true])
  })

  it("counts the cards a test would use, and disables it for an empty deck", () => {
    mount({ allCount: 0 })
    openMenu()

    expect(rowNamed("SessionTest").textContent?.replace(/\s+/g, "")).toBe("SessionTest0")
    expect(rowNamed("SessionTest").hasAttribute("data-disabled")).toBe(true)
  })

  it("explains which sessions move due dates", () => {
    mount()
    openMenu()

    expect(rowNamed("StudyAhead3DaysLabel").getAttribute("data-tooltip")).toBe("StudyMenuAheadTip")
    expect(rowNamed("StudyAhead7DaysLabel").getAttribute("data-tooltip")).toBe("StudyMenuAheadTip")
    for (const name of ["StudyCramDueLabel", "StudyCramAllLabel", "SessionTest"]) {
      expect(rowNamed(name).getAttribute("data-tooltip")).toBe("StudyChipNoScheduleTip")
    }
    expect(rowNamed("SessionReview").hasAttribute("data-tooltip")).toBe(false)
  })

  it("starts a session from each row", () => {
    mount()
    const expected: [string, unknown[]][] = [
      ["SessionReview", ["flashcard-session", "d1", "review", "due"]],
      ["StudyAhead3DaysLabel", ["flashcard-session", "d1", "ahead", "3"]],
      ["StudyAhead7DaysLabel", ["flashcard-session", "d1", "ahead", "7"]],
      ["StudyCramDueLabel", ["flashcard-session", "d1", "cram", "due"]],
      ["StudyCramAllLabel", ["flashcard-session", "d1", "cram", "all"]],
      ["SessionTest", ["flashcard-test", "d1"]],
    ]
    for (const [name, route] of expected) {
      openMenu()
      act(() => rowNamed(name).click())
      expect(mocks.navigate).toHaveBeenLastCalledWith(...route)
    }
  })

  it("keeps a row with nothing behind it and disables it", () => {
    mount({ ahead3: 0 })
    openMenu()

    expect(rowNamed("StudyAhead3DaysLabel").hasAttribute("data-disabled")).toBe(true)
    expect(rowNamed("StudyAhead7DaysLabel").hasAttribute("data-disabled")).toBe(false)
  })

  it("keeps cram on due cards enabled when the review limit leaves nothing to review", () => {
    mount({ dueCount: 0 })
    openMenu()

    expect(rowNamed("StudyCramDueLabel").hasAttribute("data-disabled")).toBe(false)
  })

  it("shows no count while the forecast loads, never a zero", () => {
    mount({ ahead3: null, ahead7: null })
    openMenu()

    expect(rowNamed("StudyAhead3DaysLabel").textContent).toBe("StudyAhead3DaysLabel")
    expect(rowNamed("StudyAhead3DaysLabel").hasAttribute("data-disabled")).toBe(false)
  })
})

describe("shortcuts", () => {
  it("announces A, C and T on the rows they run", () => {
    mount()
    openMenu()

    expect(rowNamed("StudyAhead3DaysLabel").getAttribute("aria-keyshortcuts")).toBe("A")
    expect(rowNamed("StudyCramAllLabel").getAttribute("aria-keyshortcuts")).toBe("C")
    expect(rowNamed("SessionTest").getAttribute("aria-keyshortcuts")).toBe("T")
    expect(rowNamed("SessionReview").hasAttribute("aria-keyshortcuts")).toBe(false)
  })

  it("starts ahead, cram all and the test from their letters", () => {
    mount()
    for (const [key, route] of [
      ["a", ["flashcard-session", "d1", "ahead", "3"]],
      ["c", ["flashcard-session", "d1", "cram", "all"]],
      ["t", ["flashcard-test", "d1"]],
    ] as const) {
      openMenu()
      press(rowNamed("SessionReview"), key)
      expect(mocks.navigate).toHaveBeenLastCalledWith(...route)
    }
  })

  it("leaves A alone while the forecast has not loaded", () => {
    mount({ ahead3: null, ahead7: null })
    openMenu()

    press(rowNamed("SessionReview"), "a")
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it("leaves T alone on a deck with no cards", () => {
    mount({ allCount: 0 })
    openMenu()

    press(rowNamed("SessionReview"), "t")
    expect(mocks.navigate).not.toHaveBeenCalled()
  })
})

describe("the primary segment", () => {
  it("starts a review in one click", () => {
    mount()
    act(() => container.querySelector<HTMLElement>("button")!.click())

    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "d1", "review", "due")
  })
})
