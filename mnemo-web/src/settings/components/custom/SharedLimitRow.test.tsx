// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSettingsStore } from "@/settings/store"

import { SharedLimitRow } from "./SharedLimitRow"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/flashcards/presets/api", () => ({ useRefreshAfterPresetWrite: () => vi.fn() }))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))

let container: HTMLElement
let root: Root

function mount() {
  act(() => root.render(<SharedLimitRow title="Limit" description="Why" divider={false} />))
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

describe("the shared limit row", () => {
  it("is off by default and shows no numbers", () => {
    mount()
    expect(container.querySelectorAll("input")).toHaveLength(0)
    expect(container.textContent).not.toContain("SharedLimitNew")
  })

  it("shows the two numbers with their defaults once switched on", () => {
    useSettingsStore.setState({ values: { "Flashcards.SharedLimit.Enabled": true } })
    mount()
    const values = [...container.querySelectorAll("input")].map((input) => input.value)
    expect(values).toEqual(["30", "300"])
  })

  it("shows stored numbers", () => {
    useSettingsStore.setState({
      values: {
        "Flashcards.SharedLimit.Enabled": true,
        "Flashcards.SharedLimit.NewPerDay": "12",
        "Flashcards.SharedLimit.ReviewsPerDay": "80",
      },
    })
    mount()
    const values = [...container.querySelectorAll("input")].map((input) => input.value)
    expect(values).toEqual(["12", "80"])
  })
})
