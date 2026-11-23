// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DueCountsDto } from "@/api/types"

import type { AheadTargets } from "../ahead-target"
import { DuePanel } from "./DuePanel"

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string | number>) =>
    params ? `${String(params[0])} ${key}` : key,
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
const targets: AheadTargets = {
  three: { deckId: "d1", deckName: "Anatomy", count: 12 },
  seven: { deckId: "d2", deckName: "A very long deck name about everything", count: 40 },
}
const none: AheadTargets = { three: null, seven: null }

function render(props: Partial<Parameters<typeof DuePanel>[0]> & { due: DueCountsDto }) {
  const onStudy = vi.fn()
  const onAhead = vi.fn()
  act(() =>
    root.render(
      <StrictMode>
        <DuePanel aheadTargets={none} onStudy={onStudy} onAhead={onAhead} {...props} />
      </StrictMode>,
    ),
  )
  return { onStudy, onAhead }
}

describe("the Today box", () => {
  it("sets each count in bold in a legend under the bar, due first", () => {
    render({ due: busy })

    const bold = [...container.querySelectorAll("b")].map((b) => b.textContent)
    expect(bold).toEqual(["165", "80", "334"])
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

  it("offers each window in its own busiest deck and shows the whole name", () => {
    const { onAhead } = render({ due: caughtUp, aheadTargets: targets })

    const buttons = [...container.querySelectorAll<HTMLButtonElement>("button")]
    expect(container.textContent).toContain("Anatomy")
    expect(container.textContent).toContain("A very long deck name about everything")
    act(() => buttons[1]!.click())

    expect(onAhead).toHaveBeenCalledWith(7)
  })

  it("disables only a window no deck has cards in", () => {
    render({ due: caughtUp, aheadTargets: { ...targets, three: null } })

    const buttons = [...container.querySelectorAll<HTMLButtonElement>("button")]
    expect(buttons[0]!.disabled).toBe(true)
    expect(buttons[1]!.disabled).toBe(false)
  })
})
