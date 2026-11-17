import { afterEach, describe, expect, it } from "vitest"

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
