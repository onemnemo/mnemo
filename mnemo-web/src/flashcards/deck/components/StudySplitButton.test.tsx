// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { STUDY_MENU_LOOK_KEY, type StudyMenuLook } from "../study-menu-look"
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
  localStorage.clear()
})

function mount(look: StudyMenuLook, over: Partial<Parameters<typeof StudySplitButton>[0]> = {}) {
  localStorage.setItem(STUDY_MENU_LOOK_KEY, look)
  act(() =>
    root.render(
      <StrictMode>
        <StudySplitButton deckId="d1" dueCount={20} cramDueCount={5} allCount={400} ahead3={36} ahead7={90} {...over} />
      </StrictMode>,
    ),
  )
}

function chevron(): HTMLElement {
  return container.querySelector<HTMLElement>("[aria-label='StudyModes']")!
}

function openMenu() {
  act(() => {
    chevron().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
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

describe("the described menu", () => {
  it("shows a count and a description on each row", () => {
    mount("described")
    openMenu()

    expect(rowNamed("StudyAhead3DaysLabel").textContent).toContain("36")
    expect(rowNamed("StudyAhead7DaysLabel").textContent).toContain("90")
    expect(rowNamed("StudyCramAllLabel").textContent).toContain("400")
    expect(rowNamed("SessionReview").textContent).toContain("StudyMenuDescReview")
  })

  it("starts an ahead session from its row", () => {
    mount("described")
    openMenu()

    act(() => rowNamed("StudyAhead7DaysLabel").click())

    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "d1", "ahead", "7")
  })

  it("keeps a row with nothing behind it and disables it", () => {
    mount("described", { cramDueCount: 0, ahead3: 0 })
    openMenu()

    expect(rowNamed("StudyCramDueLabel").hasAttribute("data-disabled")).toBe(true)
    expect(rowNamed("StudyMenuDescCramDueNone")).toBeTruthy()
    expect(rowNamed("StudyAhead3DaysLabel").hasAttribute("data-disabled")).toBe(true)
    expect(rowNamed("StudyAhead7DaysLabel").hasAttribute("data-disabled")).toBe(false)
  })

  it("shows no count while the forecast loads, never a zero", () => {
    mount("described", { ahead3: null, ahead7: null })
    openMenu()

    expect(rowNamed("StudyAhead3DaysLabel").textContent).toBe("StudyAhead3DaysLabelStudyMenuDescAheadFormat")
    expect(rowNamed("StudyAhead3DaysLabel").hasAttribute("data-disabled")).toBe(false)
  })

  it("answers the letters it advertises", () => {
    mount("described")
    openMenu()

    act(() => {
      rowNamed("SessionReview").dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }))
    })
    expect(mocks.navigate).toHaveBeenLastCalledWith("flashcard-session", "d1", "ahead", "3")
  })
})

describe("shortcuts", () => {
  it("announces C on the row it runs and Enter on none", () => {
    mount("described")
    openMenu()

    expect(rowNamed("StudyCramAllLabel").getAttribute("aria-keyshortcuts")).toBe("C")
    expect(rowNamed("StudyCramDueLabel").hasAttribute("aria-keyshortcuts")).toBe(false)
    expect(rowNamed("SessionReview").hasAttribute("aria-keyshortcuts")).toBe(false)
  })

  it("leaves A alone while the forecast has not loaded", () => {
    mount("described", { ahead3: null, ahead7: null })
    openMenu()

    act(() => {
      rowNamed("SessionReview").dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }))
    })
    expect(mocks.navigate).not.toHaveBeenCalled()
  })
})

describe("the tidy menu", () => {
  it("lists review, ahead, cram and test and starts a review", () => {
    mount("tidy")
    openMenu()

    expect(rowNamed("StudyChooserAhead")).toBeTruthy()
    expect(rowNamed("SessionCram")).toBeTruthy()
    act(() => rowNamed("SessionReview").click())
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "d1", "review", "due")
  })

  it("starts a cram over every card on C", () => {
    mount("tidy")
    openMenu()

    act(() => {
      rowNamed("SessionTest").dispatchEvent(new KeyboardEvent("keydown", { key: "c", bubbles: true }))
    })
    expect(mocks.navigate).toHaveBeenLastCalledWith("flashcard-session", "d1", "cram", "all")
  })
})

describe("the chooser panel", () => {
  const tab = (name: string) => [...document.querySelectorAll<HTMLElement>("[role='tab']")].find((t) => t.textContent === name)!
  const start = () => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.startsWith("StudyChooserStart"))!

  it("opens on review and starts it with the Start button only", () => {
    mount("chooser")
    act(() => chevron().click())

    expect(document.querySelector("[role='tablist']")).not.toBeNull()
    expect(mocks.navigate).not.toHaveBeenCalled()
    act(() => start().click())
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "d1", "review", "due")
  })

  it("opens on ahead when nothing is due today", () => {
    mount("chooser", { dueCount: 0 })
    act(() => chevron().click())

    expect(tab("StudyChooserAhead").getAttribute("aria-selected")).toBe("true")
    act(() => start().click())
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "d1", "ahead", "3")
  })

  it("starts the seven day window once chosen and disables an empty one", () => {
    mount("chooser", { ahead3: 0 })
    act(() => chevron().click())
    act(() => tab("StudyChooserAhead").click())

    const radios = [...document.querySelectorAll<HTMLButtonElement>("[role='radio']")]
    expect(radios[0]!.disabled).toBe(true)
    act(() => radios[1]!.click())
    act(() => start().click())
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "d1", "ahead", "7")
  })

  it("moves between modes with the arrow keys", () => {
    mount("chooser")
    act(() => chevron().click())

    act(() => {
      tab("SessionReview").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(tab("StudyChooserAhead").getAttribute("aria-selected")).toBe("true")
  })

  it("moves to ahead once the forecast arrives with nothing due today", () => {
    mount("chooser", { dueCount: 0, ahead3: null, ahead7: null })
    act(() => chevron().click())
    expect(tab("SessionReview").getAttribute("aria-selected")).toBe("true")

    mount("chooser", { dueCount: 0, ahead3: 5, ahead7: 9 })
    expect(tab("StudyChooserAhead").getAttribute("aria-selected")).toBe("true")
  })

  it("selects a focused choice with the arrows and starts it on Enter", () => {
    mount("chooser")
    act(() => chevron().click())
    act(() => tab("StudyChooserAhead").click())
    const first = document.querySelector<HTMLElement>("[role='radio']")!

    act(() => {
      first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(document.querySelectorAll("[role='radio']")[1]!.getAttribute("aria-checked")).toBe("true")
    act(() => {
      document.querySelectorAll("[role='radio']")[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "d1", "ahead", "7")
  })

  it("names the panel and ties each tab to it", () => {
    mount("chooser")
    act(() => chevron().click())

    expect(document.querySelector("[role='dialog']")?.getAttribute("aria-label")).toBe("StudyChooserLabel")
    expect(tab("SessionReview").getAttribute("aria-controls")).toBe(document.querySelector("[role='tabpanel']")?.id)
  })

  it("starts the test with no count", () => {
    mount("chooser")
    act(() => chevron().click())
    act(() => tab("SessionTest").click())

    act(() => start().click())
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-test", "d1")
  })
})

describe("the primary segment", () => {
  it("starts a review in one click whatever the look", () => {
    mount("chooser")
    act(() => container.querySelector<HTMLElement>("button")!.click())

    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "d1", "review", "due")
  })
})
