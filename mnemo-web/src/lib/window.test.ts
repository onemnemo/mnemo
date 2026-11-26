// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

// The message names are the contract with Mnemo.Host/Chrome/WindowChrome.cs, so
// this pins the wire shape rather than the function that produces it.
describe("reportDragRegions", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it("sends one chrome.drag-regions message carrying both lists", async () => {
    const sent: string[] = []
    vi.stubGlobal("external", { sendMessage: (message: string) => sent.push(message) })
    vi.resetModules()
    const { reportDragRegions } = await import("./window")

    reportDragRegions([{ x: 0, y: 0, w: 800, h: 48 }], [{ x: 750, y: 10, w: 40, h: 28 }])

    expect(sent).toHaveLength(1)
    expect(JSON.parse(sent[0])).toEqual({
      type: "chrome.drag-regions",
      drag: [{ x: 0, y: 0, w: 800, h: 48 }],
      noDrag: [{ x: 750, y: 10, w: 40, h: 28 }],
    })
  })
})

describe("onTitlebarPointerDown", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
    document.body.replaceChildren()
  })

  /** Presses `target` inside a bar and reports the messages the host was sent. */
  async function press(markup: string, pick: string): Promise<string[]> {
    const sent: string[] = []
    vi.stubGlobal("external", { sendMessage: (message: string) => sent.push(message) })
    vi.resetModules()
    const { onTitlebarPointerDown } = await import("./window")
    document.body.innerHTML = markup
    const target = document.querySelector(pick) as HTMLElement
    const bar = document.body.firstElementChild as HTMLElement
    onTitlebarPointerDown({ button: 0, target, currentTarget: bar, clientX: 1, clientY: 1 } as unknown as React.PointerEvent)
    return sent
  }

  it("ignores a press in a menu that was opened from the bar but drawn outside it", async () => {
    const markup = '<header id="bar"></header><div data-radix-popper-content-wrapper><div role="menu"><div id="item">Close other tabs</div></div></div>'
    expect(await press(markup, "#item")).toEqual([])
  })

  it("starts a window drag from the bare bar", async () => {
    const sent = await press('<header><span id="gap"></span></header>', "#gap")
    expect(sent.map((message) => JSON.parse(message).type)).toEqual(["chrome.drag"])
  })

  it("leaves a press on a tab, or inside the tab strip, to the tab", async () => {
    const markup = '<div role="tablist"><div role="tab"><span id="title">Notes</span></div></div>'
    expect(await press(markup, "#title")).toEqual([])
    expect(await press(markup, '[role="tablist"]')).toEqual([])
  })

  it("leaves a press on anything marked no-drag to that element", async () => {
    expect(await press('<div class="no-drag"><span id="inner"></span></div>', "#inner")).toEqual([])
  })
})
