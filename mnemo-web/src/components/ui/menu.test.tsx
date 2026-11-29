// @vitest-environment jsdom

import { act, StrictMode, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Menu, MenuCheckItem, MenuContent, MenuTrigger } from "./menu"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
let selects: number

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  selects = 0
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function Harness({ closeOnSelect, description }: { closeOnSelect?: boolean; description?: string }) {
  const [open, setOpen] = useState(true)
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger />
      <MenuContent>
        <MenuCheckItem
          checked={false}
          closeOnSelect={closeOnSelect}
          description={description}
          onSelect={() => {
            selects += 1
          }}
        >
          Norwegian
        </MenuCheckItem>
      </MenuContent>
    </Menu>
  )
}

function row(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[role='menuitemcheckbox']")
}

describe("a check item that stays put", () => {
  it("leaves the menu open across a select when closeOnSelect is false", () => {
    act(() => root.render(<StrictMode><Harness closeOnSelect={false} /></StrictMode>))

    act(() => row()!.click())

    expect(selects).toBe(1)
    expect(row(), "the menu closed on a tick that asked to stay open").not.toBeNull()

    act(() => row()!.click())
    expect(selects).toBe(2)
  })

  it("closes the menu by default, as every other row does", () => {
    act(() => root.render(<StrictMode><Harness /></StrictMode>))

    act(() => row()!.click())

    expect(selects).toBe(1)
    expect(row()).toBeNull()
  })
})

describe("a check item with a description", () => {
  it("puts it on a second line under the label", () => {
    act(() => root.render(<StrictMode><Harness description="English, Spanish" /></StrictMode>))

    expect(row()!.textContent).toBe("NorwegianEnglish, Spanish")
  })

  it("renders one line when there is none", () => {
    act(() => root.render(<StrictMode><Harness /></StrictMode>))

    expect(row()!.textContent).toBe("Norwegian")
  })
})
