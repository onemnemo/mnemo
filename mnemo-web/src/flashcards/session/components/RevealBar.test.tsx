// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it, vi } from "vitest"

import { RevealBar } from "./RevealBar"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe("the reveal bar", () => {
  it("is a quiet fill and not the solid block, and reveals on a click", () => {
    const host = document.createElement("div")
    const root = createRoot(host)
    const onClick = vi.fn()
    act(() => root.render(<RevealBar label="Show answer" keyLabel="Space" onClick={onClick} />))
    const button = host.querySelector("button")!

    expect(button.className).toContain("bg-canvas-sunken")
    expect(button.className).not.toContain("bg-solid")
    expect(button.textContent).toBe("Show answerSpace")
    act(() => button.click())
    expect(onClick).toHaveBeenCalledTimes(1)
    act(() => root.unmount())
  })
})
