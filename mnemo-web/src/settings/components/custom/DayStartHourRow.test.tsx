// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { overviewKey, studyDayKeyQuery } from "@/overview/api"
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

vi.mock("../controls/SelectControl", () => ({
  SelectControl: ({
    value,
    choices,
    onChange,
  }: {
    value: string
    choices: { value: string; label: string }[]
    onChange: (value: string) => void
  }) => (
    <button type="button" data-testid="pick" onClick={() => onChange("10")}>
      {choices.find((choice) => choice.value === value)?.label}
    </button>
  ),
}))

let container: HTMLElement
let root: Root
let client: QueryClient

function mount() {
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <DayStartHourRow title="Next day starts at" description="Why" divider={false} />
      </QueryClientProvider>,
    ),
  )
}

beforeEach(() => {
  client = new QueryClient()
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

  it("drops Home's cached study day when the hour is written", async () => {
    const setValue = vi.fn().mockResolvedValue(undefined)
    useSettingsStore.setState({ values: {}, setValue })
    client.setQueryData(studyDayKeyQuery, { dayStartHour: 4, today: "2026-11-26" })
    client.setQueryData([...overviewKey, "stat", "x"], 1)
    mount()

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="pick"]')!.click()
    })

    expect(setValue).toHaveBeenCalledWith("Flashcards.DayStartHour", "10")
    expect(client.getQueryState(studyDayKeyQuery)?.isInvalidated).toBe(true)
    expect(client.getQueryState([...overviewKey, "stat", "x"])?.isInvalidated).toBe(true)
  })
})
