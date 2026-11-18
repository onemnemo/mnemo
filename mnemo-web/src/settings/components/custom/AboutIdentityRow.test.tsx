// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSettingsStore } from "@/settings/store"

import { AboutIdentityRow } from "./AboutIdentityRow"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: { version: "1.2.3", dev: false } }) }))
vi.mock("@/components/brand/BrandLogo", () => ({ BrandLogo: () => null }))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))

const setValue = vi.fn()
let container: HTMLElement
let root: Root

function tap(times: number) {
  const line = container.querySelector("button")!
  for (let i = 0; i < times; i++) act(() => line.click())
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(10_000)
  setValue.mockReset()
  useSettingsStore.setState({ values: {}, setValue })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<AboutIdentityRow />))
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe("the developer unlock on the version line", () => {
  it("unlocks after seven taps in a row", () => {
    tap(6)
    expect(setValue).not.toHaveBeenCalled()
    tap(1)
    expect(setValue).toHaveBeenCalledWith("App.DeveloperModeGateUnlocked", true)
  })

  it("starts over when the taps are more than two seconds apart", () => {
    tap(5)
    vi.setSystemTime(13_000)
    tap(5)
    expect(setValue).not.toHaveBeenCalled()
  })

  it("reads as a plain line, with no pointer cursor", () => {
    expect(container.querySelector("button")!.className).toContain("cursor-default")
  })
})
