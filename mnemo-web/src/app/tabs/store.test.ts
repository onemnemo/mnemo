// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { saveOnLeave } from "@/lib/leaving"

import { currentRoute, emptyModel, modelOf } from "./model"
import { tabs, useTabs } from "./store"

afterEach(() => useTabs.setState({ ...emptyModel(), ready: false }))

function start(routes: string[], active: number): void {
  useTabs.setState({ ...modelOf(routes, active), ready: true })
}

const keyOf = (index: number) => useTabs.getState().tabs[index].key
const routes = () => useTabs.getState().tabs.map(currentRoute)

describe("closing a range from a tab", () => {
  it("lands on the tab the menu was raised on when the active tab is in the range", () => {
    start(["a", "b", "c", "d"], 0)

    tabs.closeScope(keyOf(2), "left")

    expect(routes()).toEqual(["c", "d"])
    expect(useTabs.getState().activeKey).toBe(keyOf(0))
  })

  it("keeps the active tab when it is outside the range", () => {
    start(["a", "b", "c", "d"], 3)

    tabs.closeScope(keyOf(1), "left")

    expect(routes()).toEqual(["b", "c", "d"])
    expect(useTabs.getState().activeKey).toBe(keyOf(2))
  })

  it("closes the others from a non-active tab and lands on it", () => {
    start(["a", "b", "c"], 0)

    tabs.closeScope(keyOf(2), "others")

    expect(routes()).toEqual(["c"])
    expect(useTabs.getState().activeKey).toBe(keyOf(0))
  })
})

describe("saving before another page is shown", () => {
  const verbs: [string, () => void][] = [
    ["a new tab", tabs.openNew],
    ["the next tab", () => tabs.cycle(1)],
    ["a jump", () => tabs.jump(2)],
    ["a click on a tab", () => tabs.activate(keyOf(1))],
    ["closing the tab", () => tabs.close(keyOf(0))],
    ["a link", () => tabs.visit("c")],
    ["a page that replaces this one", () => tabs.replaceCurrent("c")],
  ]

  it.each(verbs)("saves while the old page is still shown on %s", (_, leave) => {
    start(["a", "b"], 0)
    const shown = keyOf(0)
    const save = vi.fn(() => expect(useTabs.getState().activeKey).toBe(shown))
    const forget = saveOnLeave(save)

    leave()

    expect(save).toHaveBeenCalledTimes(1)
    forget()
  })

  it.each([
    ["input", true],
    ["button", false],
  ])("takes the focus from an %s: %s", (tag, taken) => {
    start(["a", "b"], 0)
    const element = document.body.appendChild(document.createElement(tag))
    element.focus()

    tabs.cycle(1)

    expect(document.activeElement === element).toBe(!taken)
    element.remove()
  })

  it("saves nothing when the page stays", () => {
    start(["a", "b"], 0)
    const save = vi.fn()
    const forget = saveOnLeave(save)

    tabs.jump(1)
    tabs.back()
    tabs.openInBackground("c")
    tabs.close(keyOf(1))

    expect(save).not.toHaveBeenCalled()
    forget()
  })
})
