// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

import { LayoutSection, type LayoutSectionProps } from "./LayoutSection"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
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

function show(over: Partial<LayoutSectionProps> = {}) {
  const props: LayoutSectionProps = {
    algorithm: "free",
    onAlgorithm: vi.fn(),
    onArrange: vi.fn(),
    canArrange: true,
    moves: 12,
    arranged: false,
    ...over,
  }
  act(() =>
    root.render(
      <Popover open>
        <PopoverTrigger />
        <PopoverContent>
          <LayoutSection {...props} />
        </PopoverContent>
      </Popover>,
    ),
  )
  return props
}

const buttons = () => [...document.body.querySelectorAll("button")]
const press = (predicate: (button: HTMLButtonElement) => boolean) =>
  act(() => buttons().find(predicate)!.click())

it("shows Tidy up with the count and the six layouts, the current one pressed", () => {
  show()
  expect(buttons().some((button) => button.textContent === "RadialTidyUp12")).toBe(true)
  const layouts = buttons().filter((button) => button.hasAttribute("aria-pressed"))
  expect(layouts).toHaveLength(6)
  expect(layouts.filter((button) => button.getAttribute("aria-pressed") === "true")).toHaveLength(1)
})

it("greys Tidy up out when nothing would move", () => {
  show({ arranged: true, moves: 0 })
  const tidy = buttons().find((button) => button.textContent?.startsWith("RadialTidyUp"))!
  expect(tidy.disabled).toBe(true)
})

it("picks a layout and tidies", () => {
  const props = show()
  press((button) => button.textContent?.startsWith("LayoutBalanced") === true)
  expect(props.onAlgorithm).toHaveBeenCalledWith("balanced")
  press((button) => button.textContent?.startsWith("RadialTidyUp") === true)
  expect(props.onArrange).toHaveBeenCalled()
})
