// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CARD_LOOK_EVENT, CARD_LOOK_KEY, useCardLook } from "./card-look"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Probe() {
  return <span data-look={useCardLook()} />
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
  vi.restoreAllMocks()
})

const look = () => host.querySelector("span")?.getAttribute("data-look")

function choose(value: string) {
  act(() => {
    localStorage.setItem(CARD_LOOK_KEY, value)
    window.dispatchEvent(new Event(CARD_LOOK_EVENT))
  })
}

describe("the study card look", () => {
  it("is the slab look until one is chosen", () => {
    act(() => root.render(<Probe />))
    expect(look()).toBe("slab")
  })

  it("reads each stored look", () => {
    act(() => root.render(<Probe />))
    for (const value of ["page", "slab"]) {
      choose(value)
      expect(look()).toBe(value)
    }
  })

  it("falls back to the slab look for a value it does not know, including the retired looks", () => {
    localStorage.setItem(CARD_LOOK_KEY, "page")
    act(() => root.render(<Probe />))
    choose("nonsense")
    expect(look()).toBe("slab")
    choose("page")
    choose("index")
    expect(look()).toBe("slab")
    choose("page")
    choose("leaves")
    expect(look()).toBe("slab")
  })

  it("falls back to the slab look when storage cannot be read", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    act(() => root.render(<Probe />))
    expect(look()).toBe("slab")
  })
})
