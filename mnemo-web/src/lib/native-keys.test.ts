// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest"

import { installNativeKeyGuard, isNativeKeyRefusal } from "./native-keys"

let dispose: (() => void) | undefined
const nativePlatform = navigator.platform

function setPlatform(platform: string): void {
  Object.defineProperty(navigator, "platform", { value: platform, configurable: true })
}

afterEach(() => {
  dispose?.()
  dispose = undefined
  setPlatform(nativePlatform)
  document.body.innerHTML = ""
})

function press(init: KeyboardEventInit, target: EventTarget = window): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

function prevented(init: KeyboardEventInit): boolean {
  return press(init).defaultPrevented
}

describe("installNativeKeyGuard", () => {
  it("swallows every way the engine spells reload", () => {
    dispose = installNativeKeyGuard()

    expect(prevented({ code: "F5", key: "F5" })).toBe(true)
    expect(prevented({ code: "F5", key: "F5", ctrlKey: true })).toBe(true)
    expect(prevented({ code: "F5", key: "F5", shiftKey: true })).toBe(true)
    expect(prevented({ code: "KeyR", key: "r", ctrlKey: true })).toBe(true)
    expect(prevented({ code: "KeyR", key: "r", ctrlKey: true, shiftKey: true })).toBe(true)
    expect(prevented({ code: "KeyR", key: "r", metaKey: true })).toBe(true)
  })

  it("swallows the print key with the modifier that platform prints on", () => {
    setPlatform("Win32")
    dispose = installNativeKeyGuard()

    expect(prevented({ code: "KeyP", key: "p", ctrlKey: true })).toBe(true)
    expect(prevented({ code: "KeyP", key: "p", metaKey: true })).toBe(false)
  })

  it("leaves the caret keys alone on apple platforms", () => {
    setPlatform("MacIntel")
    dispose = installNativeKeyGuard()

    expect(prevented({ code: "KeyP", key: "p", metaKey: true })).toBe(true)
    expect(prevented({ code: "KeyP", key: "p", ctrlKey: true })).toBe(false)
  })

  it("leaves the app's own keys alone", () => {
    setPlatform("Win32")
    dispose = installNativeKeyGuard()

    expect(prevented({ code: "KeyR", key: "r" })).toBe(false)
    expect(prevented({ code: "KeyP", key: "p" })).toBe(false)
    expect(prevented({ code: "KeyS", key: "s", ctrlKey: true })).toBe(false)
    expect(prevented({ code: "KeyK", key: "k", ctrlKey: true })).toBe(false)
    expect(prevented({ code: "KeyR", key: "r", ctrlKey: true, altKey: true })).toBe(false)
    expect(prevented({ code: "KeyP", key: "p", ctrlKey: true, shiftKey: true })).toBe(false)
  })

  it("keeps swallowing a held key", () => {
    dispose = installNativeKeyGuard()
    expect(prevented({ code: "F5", key: "F5", repeat: true })).toBe(true)
  })

  it("lets a listener further along still see the press", () => {
    setPlatform("Win32")
    dispose = installNativeKeyGuard()

    document.body.innerHTML = "<div>note</div>"
    const target = document.body.firstElementChild!

    let seen: KeyboardEvent | undefined
    const downstream = (event: Event) => {
      seen = event as KeyboardEvent
    }
    window.addEventListener("keydown", downstream)

    try {
      const event = press({ code: "KeyP", key: "p", ctrlKey: true }, target)
      expect(event.defaultPrevented).toBe(true)
      expect(seen).toBe(event)
    } finally {
      window.removeEventListener("keydown", downstream)
    }
  })

  it("stops swallowing once disposed", () => {
    installNativeKeyGuard()()
    expect(prevented({ code: "F5", key: "F5" })).toBe(false)
  })

  it("marks the presses it refused, and only those", () => {
    setPlatform("Win32")
    dispose = installNativeKeyGuard()

    const print = press({ code: "KeyP", key: "p", ctrlKey: true })
    expect(isNativeKeyRefusal(print)).toBe(true)

    const claimedElsewhere = new KeyboardEvent("keydown", {
      code: "KeyN",
      key: "n",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    claimedElsewhere.preventDefault()
    window.dispatchEvent(claimedElsewhere)
    expect(isNativeKeyRefusal(claimedElsewhere)).toBe(false)
  })
})

describe("the engine's find bar and downloads panel", () => {
  it("are refused when nothing in the app answers them", () => {
    dispose = installNativeKeyGuard()

    expect(prevented({ code: "KeyF", key: "f", ctrlKey: true })).toBe(true)
    expect(prevented({ code: "KeyJ", key: "j", ctrlKey: true })).toBe(true)
    expect(prevented({ code: "KeyG", key: "g", ctrlKey: true })).toBe(true)
    expect(prevented({ code: "KeyG", key: "G", ctrlKey: true, shiftKey: true })).toBe(true)
    expect(prevented({ code: "F3", key: "F3" })).toBe(true)
    expect(prevented({ code: "F3", key: "F3", shiftKey: true })).toBe(true)
  })

  it("stay with an app handler that answers first, and are not counted as refused", () => {
    dispose = installNativeKeyGuard()
    const input = document.createElement("input")
    document.body.append(input)
    let answered: KeyboardEvent | null = null
    input.addEventListener("keydown", (event) => {
      answered = event
      event.preventDefault()
    })

    const event = press({ code: "KeyF", key: "f", ctrlKey: true }, input)
    expect(answered).toBe(event)
    expect(isNativeKeyRefusal(event)).toBe(false)
  })

  it("stay with an app binding on window that was installed after the guard", () => {
    dispose = installNativeKeyGuard()
    let answered = 0
    const binding = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      answered += 1
      event.preventDefault()
    }
    window.addEventListener("keydown", binding)

    try {
      document.body.innerHTML = "<div>note</div>"
      expect(press({ code: "KeyG", key: "g", ctrlKey: true }, document.body.firstElementChild!).defaultPrevented).toBe(true)
      expect(press({ code: "KeyG", key: "g", ctrlKey: true }).defaultPrevented).toBe(true)
      expect(answered).toBe(2)
    } finally {
      window.removeEventListener("keydown", binding)
    }
  })

  it("still refuse a later press after one was stopped before reaching window", () => {
    dispose = installNativeKeyGuard()
    document.body.innerHTML = "<div>note</div>"
    const target = document.body.firstElementChild!
    target.addEventListener("keydown", (event) => event.stopPropagation(), { once: true })

    press({ code: "KeyG", key: "g", ctrlKey: true }, target)
    let answered = 0
    const binding = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      answered += 1
      event.preventDefault()
    }
    window.addEventListener("keydown", binding)

    try {
      expect(prevented({ code: "KeyG", key: "g", ctrlKey: true })).toBe(true)
      expect(answered).toBe(1)
    } finally {
      window.removeEventListener("keydown", binding)
    }
    expect(prevented({ code: "KeyK", key: "k", ctrlKey: true })).toBe(false)
    expect(prevented({ code: "KeyF", key: "f", ctrlKey: true })).toBe(true)
  })

  it("leave other presses alone", () => {
    dispose = installNativeKeyGuard()

    expect(prevented({ code: "KeyF", key: "f" })).toBe(false)
    expect(prevented({ code: "KeyF", key: "f", metaKey: true })).toBe(false)
    expect(prevented({ code: "KeyF", key: "F", ctrlKey: true, shiftKey: true })).toBe(false)
    expect(prevented({ code: "KeyJ", key: "j", ctrlKey: true, altKey: true })).toBe(false)
  })
})
