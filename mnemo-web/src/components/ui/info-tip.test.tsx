// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { InfoTip } from "./info-tip"
import { MODAL_MENU_CLASS } from "./modal-menu"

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
  document.body.innerHTML = ""
})

function openTip(): HTMLElement {
  const trigger = container.querySelector<HTMLButtonElement>("button[aria-label='Next day starts at']")!
  act(() => trigger.click())
  return [...document.querySelectorAll<HTMLElement>("[data-radix-popper-content-wrapper] > *")].find(
    (content) => content.textContent === "The hour a new study day begins.",
  )!
}

describe("InfoTip", () => {
  it("opens at the menu tier on a page", () => {
    act(() => root.render(<InfoTip label="Next day starts at">The hour a new study day begins.</InfoTip>))
    const content = openTip()
    expect(content.className).toContain("z-[95]")
    expect(content.className).not.toContain(MODAL_MENU_CLASS)
  })

  it("opens above the dialog it sits in", () => {
    act(() =>
      root.render(
        <div role="dialog">
          <InfoTip label="Next day starts at">The hour a new study day begins.</InfoTip>
        </div>,
      ),
    )
    const content = openTip()
    expect(content.className).toContain(MODAL_MENU_CLASS)
    expect(content.className).not.toContain("z-[95]")
  })
})
