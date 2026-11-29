// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { installContextMenuGuard } from "./native-menu"

let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.unstubAllEnvs()
  document.body.innerHTML = ""
})

function rightClick(target: Element, init: MouseEventInit = {}): boolean {
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

function mount(html: string): Element {
  document.body.innerHTML = html
  return document.body.firstElementChild!
}

describe("installContextMenuGuard", () => {
  it("swallows the menu on ordinary content", () => {
    dispose = installContextMenuGuard()
    expect(rightClick(mount("<div>deck</div>"))).toBe(true)
  })

  it("swallows it in inputs, textareas and editable prose as well", () => {
    dispose = installContextMenuGuard()
    expect(rightClick(mount("<input type='text'>"))).toBe(true)
    expect(rightClick(mount("<textarea></textarea>"))).toBe(true)

    const editable = mount("<div contenteditable='true'><span>word</span></div>")
    expect(rightClick(editable.firstElementChild!)).toBe(true)
  })

  it("lets shift through while developing, so Inspect stays reachable", () => {
    vi.stubEnv("DEV", true)
    dispose = installContextMenuGuard()
    expect(rightClick(mount("<div>deck</div>"), { shiftKey: true })).toBe(false)
  })

  it("closes the way past in a shipped window", () => {
    vi.stubEnv("DEV", false)
    dispose = installContextMenuGuard()
    expect(rightClick(mount("<div>deck</div>"), { shiftKey: true })).toBe(true)
  })

  it("stops suppressing once disposed", () => {
    installContextMenuGuard()()
    expect(rightClick(mount("<div>deck</div>"))).toBe(false)
  })

  it("lets a handler on the way up see the event unprevented", () => {
    dispose = installContextMenuGuard()
    const row = mount("<div>deck</div>")

    let seen: boolean | undefined
    row.addEventListener("contextmenu", (event) => {
      seen = event.defaultPrevented
    })

    expect(rightClick(row)).toBe(true)
    expect(seen).toBe(false)
  })
})
