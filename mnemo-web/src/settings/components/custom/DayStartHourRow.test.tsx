// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSettingsStore } from "@/settings/store"

import { DayStartHourRow } from "./DayStartHourRow"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/flashcards/presets/api", () => ({
  useRefreshAfterPresetWrite: () => vi.fn(),
  usePresetsQuery: () => ({
    data: [
      { id: "other", isStandard: false, nextDayStartsAtHour: 2 },
      { id: "preset-standard", isStandard: true, nextDayStartsAtHour: 6 },
    ],
  }),
}))

let container: HTMLElement
let root: Root

function mount() {
  act(() => root.render(<DayStartHourRow title="Next day starts at" description="Why" divider={false} />))
}

beforeEach(() => {
  useSettingsStore.setState({ values: {}, setValue: vi.fn() })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("the day start row", () => {
  it("shows the Standard preset's hour until one is chosen", () => {
    mount()
    expect(container.textContent).toContain("06:00")
  })

  it("shows the stored hour once there is one", () => {
    useSettingsStore.setState({ values: { "Flashcards.DayStartHour": "0" } })
    mount()
    expect(container.textContent).toContain("00:00")
  })
})
