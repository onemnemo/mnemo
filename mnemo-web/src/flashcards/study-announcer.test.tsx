// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { StudyAnnouncer, useStudyAnnouncer } from "./study-announcer"

let announcer: ReturnType<typeof useStudyAnnouncer> | null = null
let container: HTMLDivElement
let root: Root

function Harness() {
  announcer = useStudyAnnouncer()
  return <StudyAnnouncer message={announcer.message} />
}

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<StrictMode><Harness /></StrictMode>))
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function liveRegion(): HTMLElement {
  const el = container.querySelector('[role="status"]')
  expect(el, "the live region is not on screen").not.toBeNull()
  return el as HTMLElement
}

describe("useStudyAnnouncer", () => {
  it("starts silent", () => {
    expect(liveRegion().textContent).toBe("")
  })

  it("speaks the message it is given", () => {
    act(() => announcer!.announce("Answer revealed"))

    expect(liveRegion().textContent).toBe("Answer revealed")
  })

  it("changes the text on a genuinely new message", () => {
    act(() => announcer!.announce("Card 1 of 5"))
    act(() => announcer!.announce("Card 2 of 5"))

    expect(liveRegion().textContent).toBe("Card 2 of 5")
  })

  it("still changes the live region text when the same message repeats", () => {
    act(() => announcer!.announce("Card 1 of 5"))
    const first = liveRegion().textContent

    act(() => announcer!.announce("Card 1 of 5"))
    const second = liveRegion().textContent

    expect(second).not.toBe(first)
    expect(second?.trim()).toBe("Card 1 of 5")
  })
})

describe("StudyAnnouncer", () => {
  it("renders as a polite, visually hidden status region", () => {
    const el = liveRegion()

    expect(el.getAttribute("aria-live")).toBe("polite")
    expect(el.className).toContain("sr-only")
  })
})
