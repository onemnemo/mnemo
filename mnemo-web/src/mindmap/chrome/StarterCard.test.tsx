// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import type { StyleTemplate } from "../model/document"
import { StarterCard } from "./StarterCard"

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

const templates = ["a", "b", "c", "d", "e", "f", "g"].map((id) => ({ id, name: id.toUpperCase() }) as StyleTemplate)

it("offers six styles and marks the current one", () => {
  act(() => root.render(<StarterCard templates={templates} currentId="b" onPick={vi.fn()} onClose={vi.fn()} at={{ x: 10, y: 20 }} pane={{ width: 800, height: 600 }} />))
  const buttons = [...container.querySelectorAll("button")]
  expect(buttons).toHaveLength(6)
  expect(buttons.filter((button) => button.getAttribute("aria-pressed") === "true").map((button) => button.textContent)).toEqual(["B"])
})

it("picks a style without taking the keyboard from the canvas", () => {
  const onPick = vi.fn()
  act(() => root.render(<StarterCard templates={templates} currentId="a" onPick={onPick} onClose={vi.fn()} at={{ x: 0, y: 0 }} pane={{ width: 800, height: 600 }} />))
  const button = container.querySelectorAll("button")[2]
  const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true })
  button.dispatchEvent(press)
  act(() => button.click())
  expect(press.defaultPrevented).toBe(true)
  expect(onPick).toHaveBeenCalledWith("c")
})

it("keeps the card inside the pane, by its measured height", () => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, value: 300 })
  act(() => root.render(<StarterCard templates={templates} currentId="a" onPick={vi.fn()} onClose={vi.fn()} at={{ x: 5, y: 590 }} pane={{ width: 800, height: 600 }} />))
  const card = container.querySelector("section")!
  expect(card.style.left).toBe("243px")
  expect(card.style.top).toBe("292px")
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, value: 0 })
})
