// @vitest-environment jsdom

/** The window buttons are drawn per platform and still drive the real window actions. */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { TrafficLights } from "./TrafficLights"
import { WindowControls } from "./WindowControls"

const platform = vi.hoisted(() => ({ current: "windows" as "mac" | "windows" | "linux" }))
vi.mock("@/lib/platform", () => ({ windowPlatform: () => platform.current }))

const window_ = vi.hoisted(() => ({
  minimize: vi.fn(),
  toggle: vi.fn(),
  close: vi.fn(),
  maximized: null as ((maximized: boolean) => void) | null,
}))
vi.mock("@/lib/window", () => ({
  minimizeWindow: window_.minimize,
  toggleMaximizeWindow: window_.toggle,
  closeWindow: window_.close,
  onMaximizeChange: (listener: (maximized: boolean) => void) => {
    window_.maximized = listener
    return () => {}
  },
}))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(() => {
  vi.clearAllMocks()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function mount(): void {
  act(() => root.render(<><TrafficLights /><WindowControls /></>))
}

const labels = () => [...container.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))
const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!

describe("window buttons", () => {
  it("draws square buttons on the right for Windows, with no traffic lights", () => {
    platform.current = "windows"
    mount()
    expect(labels()).toEqual(["MinimizeTooltip", "MaximizeTooltip", "CloseTooltip"])
    expect(button("MinimizeTooltip").className).not.toContain("rounded-full")
    expect(button("CloseTooltip").className).toContain("hover:bg-[var(--caption-close)]")
  })

  it("draws round buttons for Linux", () => {
    platform.current = "linux"
    mount()
    expect(labels()).toEqual(["MinimizeTooltip", "MaximizeTooltip", "CloseTooltip"])
    expect(button("MinimizeTooltip").className).toContain("rounded-full")
  })

  it("draws traffic lights, close first, and no right-hand buttons on macOS", () => {
    platform.current = "mac"
    mount()
    expect(labels()).toEqual(["CloseTooltip", "MinimizeTooltip", "MaximizeTooltip"])
    expect(container.querySelectorAll("button")).toHaveLength(3)
  })

  it.each(["windows", "linux", "mac"] as const)("runs the real window actions on %s", (name) => {
    platform.current = name
    mount()
    act(() => button("MinimizeTooltip").click())
    act(() => button("MaximizeTooltip").click())
    act(() => button("CloseTooltip").click())
    expect(window_.minimize).toHaveBeenCalledTimes(1)
    expect(window_.toggle).toHaveBeenCalledTimes(1)
    expect(window_.close).toHaveBeenCalledTimes(1)
  })

  it("offers restore once the window is maximized", () => {
    platform.current = "windows"
    mount()
    act(() => window_.maximized?.(true))
    expect(labels()).toContain("RestoreTooltip")
  })
})
