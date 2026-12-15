// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest"

const platform = vi.hoisted(() => ({ isMac: false }))
vi.mock("@/keybinds/chord", () => ({
  get isMac() {
    return platform.isMac
  },
}))

import { historyKey } from "./history-keys"

const press = (init: Partial<Parameters<typeof historyKey>[0]>, target: EventTarget = document.body) =>
  historyKey({ key: "z", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target, ...init })

describe("historyKey", () => {
  it("reads Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y", () => {
    platform.isMac = false
    expect(press({ ctrlKey: true })).toBe("undo")
    expect(press({ ctrlKey: true, shiftKey: true, key: "Z" })).toBe("redo")
    expect(press({ ctrlKey: true, key: "y" })).toBe("redo")
    expect(press({ key: "z" })).toBeNull()
    expect(press({ metaKey: true })).toBeNull()
  })

  it("uses Cmd on a Mac and has no Cmd+Y", () => {
    platform.isMac = true
    expect(press({ metaKey: true })).toBe("undo")
    expect(press({ metaKey: true, shiftKey: true })).toBe("redo")
    expect(press({ metaKey: true, key: "y" })).toBeNull()
    expect(press({ ctrlKey: true })).toBeNull()
  })

  it("leaves a key typed into a field to the field", () => {
    platform.isMac = false
    expect(press({ ctrlKey: true }, document.createElement("input"))).toBeNull()
    expect(press({ ctrlKey: true }, document.createElement("textarea"))).toBeNull()
    const editable = document.createElement("div")
    Object.defineProperty(editable, "isContentEditable", { value: true })
    expect(press({ ctrlKey: true }, editable)).toBeNull()
  })
})
