// @vitest-environment jsdom

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

// Hoisted above the import because navigator must be set while the module loads.
vi.hoisted(() => {
  vi.stubGlobal("navigator", { platform: "Win32", userAgent: "" })
})

import { onNode, panModifier } from "./pan-gesture"

function press(over: Partial<{ ctrlKey: boolean; metaKey: boolean }> = {}) {
  return { ctrlKey: false, metaKey: false, ...over }
}

describe("panModifier off macOS", () => {
  it("pans on Ctrl", () => {
    expect(panModifier(press({ ctrlKey: true }))).toBe(true)
  })

  it("does not pan on the bare Meta key", () => {
    expect(panModifier(press({ metaKey: true }))).toBe(false)
  })

  it("does not pan with neither modifier held", () => {
    expect(panModifier(press())).toBe(false)
  })
})

describe("panModifier on macOS", () => {
  // A separate module copy since the static import already loaded the Windows platform.
  let mac: typeof import("./pan-gesture")

  beforeAll(async () => {
    vi.stubGlobal("navigator", { platform: "MacIntel", userAgent: "" })
    vi.resetModules()
    mac = await import("./pan-gesture")
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it("pans on Cmd, leaving Ctrl free to open a menu", () => {
    expect(mac.panModifier(press({ metaKey: true }))).toBe(true)
    expect(mac.panModifier(press({ ctrlKey: true }))).toBe(false)
  })
})

describe("onNode", () => {
  it("is true for a press on a node's own element", () => {
    const node = document.createElement("div")
    node.className = "mm-node"
    document.body.append(node)

    expect(onNode(node)).toBe(true)
    node.remove()
  })

  it("is true for a press on something a node contains", () => {
    const node = document.createElement("div")
    node.className = "mm-node"
    const label = document.createElement("span")
    node.append(label)
    document.body.append(node)

    expect(onNode(label)).toBe(true)
    node.remove()
  })

  it("is false for a press over the bare canvas", () => {
    const canvas = document.createElement("div")
    canvas.className = "mm-canvas"
    document.body.append(canvas)

    expect(onNode(canvas)).toBe(false)
    canvas.remove()
  })

  it("is false for a null target", () => {
    expect(onNode(null)).toBe(false)
  })
})
