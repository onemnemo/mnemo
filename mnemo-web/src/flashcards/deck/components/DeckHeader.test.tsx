// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DeckSummaryDto } from "@/api/types"

import { DeckHeader } from "./DeckHeader"

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string | number>) =>
    params ? `${key}:${Object.values(params).join(",")}` : key,
}))
vi.mock("@/components/emoji/EmojiPickerButton", () => ({ EmojiPickerButton: () => null }))
vi.mock("../../api", () => ({ useUpdateDeck: () => ({ mutateAsync: vi.fn() }) }))
vi.mock("../../editor/store", () => ({ useCardEditor: (select: (s: { openAdd: () => void }) => unknown) => select({ openAdd: vi.fn() }) }))
vi.mock("../useAheadCounts", () => ({ useAheadCounts: () => ({ ahead3: 1, ahead7: 2 }) }))
vi.mock("./DeckMenu", () => ({ DeckMenu: () => null }))
vi.mock("./StudySplitButton", () => ({ StudySplitButton: () => null }))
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

function deck(over: Partial<DeckSummaryDto> = {}): DeckSummaryDto {
  return {
    id: "d1",
    name: "Anatomy",
    description: "",
    tags: [],
    icon: null,
    totalCards: 4048,
    activeCards: 4048,
    lastStudied: null,
    retentionPercent: 91,
    retentionSampleSize: 200,
    dueCounts: { new: 3, learning: 2, due: 16, total: 21 },
    ...over,
  } as unknown as DeckSummaryDto
}

function render(over: Partial<DeckSummaryDto> = {}) {
  act(() => root.render(<StrictMode><DeckHeader deck={deck(over)} /></StrictMode>))
  return container.textContent ?? ""
}

describe("the deck header facts", () => {
  it("shows the card count, buckets, time, retention and last studied with no dots", () => {
    const text = render()

    expect(text).toContain("DeckCardCountMany")
    expect(text).toContain("SummaryNewFormat:3")
    expect(text).toContain("DeckStatDueFormat:16")
    expect(text).toContain("EstimatedMinutesFormat")
    expect(text).toContain("DeckRetentionFormat:91")
    expect(text).toContain("DeckNeverStudied")
    expect(text).not.toContain("·")
  })

  it("sets the clock beside the time, not in front of the buckets", () => {
    render()

    const spans = [...container.querySelectorAll("span")]
    const time = spans.find((el) => el.textContent?.startsWith("EstimatedMinutesFormat") && el.querySelector(":scope > svg"))
    const buckets = spans.find((el) => el.querySelector(".text-state-new"))
    expect(time).toBeTruthy()
    expect(buckets?.querySelector("svg")).toBeNull()
  })

  it("colours new, learning and due with the card state tones", () => {
    render()

    const tones = [...container.querySelectorAll("span.font-medium")].map((el) => /text-state-\w+/.exec(el.className)?.[0])
    expect(tones).toEqual(["text-state-new", "text-state-learn", "text-state-due"])
  })

  it("holds the retention back until the deck has enough reviews", () => {
    expect(render({ retentionSampleSize: 5 })).not.toContain("DeckRetentionFormat")
  })

  it("says caught up instead of the buckets when nothing is waiting", () => {
    const text = render({ dueCounts: { new: 0, learning: 0, due: 0, total: 0 } })

    expect(text).toContain("DeckCaughtUp")
    expect(text).not.toContain("EstimatedMinutesFormat")
  })

  it("draws one icon per fact", () => {
    render()

    expect(container.querySelectorAll("header svg").length).toBeGreaterThanOrEqual(3)
  })
})
