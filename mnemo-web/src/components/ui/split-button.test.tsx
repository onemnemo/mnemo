// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { MenuItem } from "./menu"
import { SplitButton } from "./split-button"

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

function mount(props: Record<string, unknown> = {}) {
  act(() =>
    root.render(
      <StrictMode>
        <SplitButton label="Study" onClick={() => {}} {...(props as object)} />
      </StrictMode>,
    ),
  )
}

const menu = (
  <MenuItem onSelect={() => {}}>Cram</MenuItem>
)

describe("SplitButton", () => {
  it("runs onClick from the main part", () => {
    const onClick = vi.fn()
    mount({ onClick, menu, menuLabel: "Modes" })

    act(() => container.querySelector<HTMLElement>("button")!.click())
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it("opens the menu from the chevron", () => {
    mount({ menu, menuLabel: "Modes" })
    expect(document.querySelector("[role='menuitem']")).toBeNull()

    act(() => {
      container
        .querySelector<HTMLElement>("[aria-label='Modes']")!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
    })
    expect(document.querySelector("[role='menuitem']")?.textContent).toBe("Cram")
  })

  it("draws no chevron without a menu", () => {
    mount()
    expect(container.querySelectorAll("button")).toHaveLength(1)
    expect(container.querySelector("[aria-haspopup]")).toBeNull()
  })

  it("disables both parts", () => {
    const onClick = vi.fn()
    mount({ onClick, menu, menuLabel: "Modes", disabled: true })

    const buttons = [...container.querySelectorAll("button")]
    expect(buttons).toHaveLength(2)
    expect(buttons.every((button) => button.disabled)).toBe(true)
    act(() => buttons[0].click())
    expect(onClick).not.toHaveBeenCalled()
  })

  it("draws no chevron for a false menu", () => {
    mount({ menu: false })
    expect(container.querySelectorAll("button")).toHaveLength(1)
  })

  it("draws no menu items while the menu is hidden", () => {
    mount({ menu, menuLabel: "Modes", menuOpen: true, menuHidden: true })
    expect(document.querySelector("[role='menuitem']")).toBeNull()
  })

  it("follows a controlled open state", () => {
    mount({ menu, menuLabel: "Modes", menuOpen: true })
    expect(document.querySelector("[role='menuitem']")?.textContent).toBe("Cram")
    mount({ menu, menuLabel: "Modes", menuOpen: false })
    expect(document.querySelector("[role='menuitem']")).toBeNull()
  })
})
