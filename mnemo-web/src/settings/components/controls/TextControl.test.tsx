// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { TextControl } from "./TextControl"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
const onCommit = vi.fn()

function input(): HTMLInputElement {
  return container.querySelector("input")!
}

function type(value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    set.call(input(), value)
    input().dispatchEvent(new Event("input", { bubbles: true }))
  })
}

beforeEach(() => {
  onCommit.mockReset()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<TextControl value="Ada" onCommit={onCommit} label="Name" />))
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("TextControl", () => {
  it("marks the field while it holds an edit that Escape would revert", () => {
    expect(input().hasAttribute("data-escape-reverts")).toBe(false)
    type("Grace")
    expect(input().hasAttribute("data-escape-reverts")).toBe(true)
  })

  it("puts the stored value back on Escape and commits nothing", () => {
    type("Grace")
    act(() => {
      input().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    expect(input().value).toBe("Ada")
    expect(input().hasAttribute("data-escape-reverts")).toBe(false)
    act(() => input().blur())
    expect(onCommit).not.toHaveBeenCalled()
  })
})
