// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { BETWEEN_LOOK_EVENT, BETWEEN_LOOK_KEY, useBetweenLook } from "./between-look"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Probe() {
  return <span data-look={useBetweenLook()} />
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  localStorage.clear()
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  localStorage.clear()
})

const look = () => host.querySelector("span")?.getAttribute("data-look")

describe("the between decks look", () => {
  it("is the set look until one is chosen", () => {
    act(() => root.render(<Probe />))
    expect(look()).toBe("set")
  })

  it("reads the stored look and ignores anything it does not know", () => {
    localStorage.setItem(BETWEEN_LOOK_KEY, "ledger")
    act(() => root.render(<Probe />))
    expect(look()).toBe("ledger")
    act(() => {
      localStorage.setItem(BETWEEN_LOOK_KEY, "nonsense")
      window.dispatchEvent(new Event(BETWEEN_LOOK_EVENT))
    })
    expect(look()).toBe("set")
  })

  it("follows a change made while the screen is open", () => {
    act(() => root.render(<Probe />))
    act(() => {
      localStorage.setItem(BETWEEN_LOOK_KEY, "scorecard")
      window.dispatchEvent(new Event(BETWEEN_LOOK_EVENT))
    })
    expect(look()).toBe("scorecard")
  })
})
