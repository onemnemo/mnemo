// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GradeRow } from "./GradeRow"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe("the grade row", () => {
  it("keeps Good the default with a quiet fill and not the solid block", () => {
    act(() => root.render(<GradeRow intervals={null} disabled={false} onGrade={() => {}} />))
    const buttons = [...host.querySelectorAll("button")]
    const good = buttons.find((b) => b.textContent?.includes("GradeGood"))!

    expect(good.className).toContain("bg-canvas-sunken")
    expect(good.className).not.toContain("bg-solid")
    expect(good.querySelector("span")?.className).toContain("font-semibold")
    expect(buttons.filter((b) => b.className.includes("bg-canvas-sunken"))).toHaveLength(1)
  })

  it("grades with the button pressed", () => {
    const onGrade = vi.fn()
    act(() => root.render(<GradeRow intervals={null} disabled={false} onGrade={onGrade} />))
    act(() => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("GradeGood"))!.click())

    expect(onGrade).toHaveBeenCalledWith("good")
  })
})
