// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { currentRoute, emptyModel, modelOf } from "@/app/tabs/model"
import { useTabs } from "@/app/tabs/store"

import { SidebarModes, SidebarRow } from "./SidebarParts"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  useTabs.setState({ ...modelOf(["overview"], 0), ready: true })
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useTabs.setState({ ...emptyModel(), ready: false })
})

const routes = () => useTabs.getState().tabs.map(currentRoute)

function middleClick(el: Element): MouseEvent {
  const event = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 })
  act(() => {
    el.dispatchEvent(event)
  })
  return event
}

describe("sidebar rows that open in a tab", () => {
  it("open a mode's page behind this tab on a middle click", () => {
    act(() =>
      root.render(
        <SidebarModes
          value="home"
          label="Modes"
          onChange={() => {}}
          modes={[
            { value: "home", label: "Home", icon: "house", route: "overview" },
            { value: "notes", label: "Notes", icon: "notebook-text", route: "notes" },
          ]}
        />,
      ),
    )

    const event = middleClick(host.querySelector('button[aria-label="Notes"]')!)

    expect(routes()).toEqual(["overview", "notes"])
    expect(useTabs.getState().activeKey).toBe(useTabs.getState().tabs[0].key)
    expect(event.defaultPrevented).toBe(true)
  })

  it("open a row's page on a middle click, and leave a row with no page alone", () => {
    act(() =>
      root.render(
        <>
          <SidebarRow label="Trash" icon="trash-2" route="settings/trash" onSelect={() => {}} />
          <SidebarRow label="Import" icon="download" onSelect={() => {}} />
        </>,
      ),
    )
    const [trash, importRow] = [...host.querySelectorAll("button")]

    middleClick(importRow)
    expect(routes()).toEqual(["overview"])

    middleClick(trash)
    expect(routes()).toEqual(["overview", "settings/trash"])
  })
})
