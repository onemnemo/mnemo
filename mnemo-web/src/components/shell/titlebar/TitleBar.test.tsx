// @vitest-environment jsdom

/**
 * The title bar around the tabs: what stands in for the folded sidebar, how back and forward
 * follow the active tab's history, and that the tabs act on the store.
 */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { emptyModel, modelOf } from "@/app/tabs/model"
import { tabs, useTabs } from "@/app/tabs/store"
import { usePeekStore } from "@/peek/store"

import { TitleBar } from "./TitleBar"

vi.mock("@/components/shell/chrome/WindowControls", () => ({ WindowControls: () => null }))
vi.mock("@/components/shell/chrome/TrafficLights", () => ({ TrafficLights: () => null }))
vi.mock("@/components/shell/topbar/FrameButton", () => ({
  FrameButton: ({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) => (
    <button type="button" aria-label={label} onClick={onClick} disabled={disabled} />
  ),
}))
vi.mock("@/inbox/InboxButton", () => ({ InboxButton: () => <button type="button" aria-label="inbox" /> }))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/keybinds/store", () => ({ useShortcutChord: () => null }))
vi.mock("@/lib/window", () => ({ onTitlebarPointerDown: () => {} }))
vi.mock("@/components/shell/useNewPage", () => ({ useNewPage: () => async () => {} }))
vi.mock("@/app/tabs/useTabItems", () => ({
  useTabItems: () => {
    const state = useTabs.getState()
    return {
      activeKey: state.activeKey,
      items: state.tabs.map((tab) => ({
        id: tab.key,
        route: tab.history[tab.at],
        title: tab.history[tab.at],
        icon: "house",
        emoji: null,
        parents: [],
      })),
    }
  },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  useTabs.setState({ ...modelOf(["overview", "notes/a"], 0), ready: true })
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useTabs.setState({ ...emptyModel(), ready: false })
})

function show(collapsed: boolean) {
  act(() => root.render(<TitleBar collapsed={collapsed} onExpand={() => {}} />))
}

const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)

describe("TitleBar", () => {
  it("keeps the inbox beside the expand button while the sidebar is folded away", () => {
    show(true)
    expect(button("ExpandSidebar")).not.toBeNull()
    expect(button("inbox")).not.toBeNull()
    expect(button("NewPage")).not.toBeNull()
  })

  it("leaves the inbox and new page to the sidebar while it is open", () => {
    show(false)
    expect(button("inbox")).toBeNull()
    expect(button("NewPage")).toBeNull()
  })

  it("disables back and forward at the ends of the active tab's history", () => {
    show(false)
    expect(button("Back")?.disabled).toBe(true)
    expect(button("Forward")?.disabled).toBe(true)

    act(() => tabs.visit("notes/b"))
    expect(button("Back")?.disabled).toBe(false)
    expect(button("Forward")?.disabled).toBe(true)

    act(() => tabs.back())
    expect(button("Forward")?.disabled).toBe(false)
  })

  it("draws a tab for each open page and marks the active one", () => {
    show(false)
    const rows = [...host.querySelectorAll<HTMLElement>("[role=\"tab\"]")]
    expect(rows.map((row) => row.getAttribute("aria-selected"))).toEqual(["true", "false"])
  })

  it("opens a new tab on Home from the plus button", () => {
    show(false)
    act(() => button("NewTab")?.click())
    const state = useTabs.getState()
    expect(state.tabs).toHaveLength(3)
    expect(state.tabs[2].history).toEqual(["overview"])
    expect(state.activeKey).toBe(state.tabs[2].key)
  })

  it("switches to a tab when it is pressed", () => {
    show(false)
    const [, second] = [...host.querySelectorAll<HTMLElement>("[role=\"tab\"]")]
    act(() => second.click())
    expect(useTabs.getState().activeKey).toBe(useTabs.getState().tabs[1].key)
  })

  function openMenuOn(tab: HTMLElement): string[] {
    act(() => {
      tab.focus()
      tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })
    return [...document.querySelectorAll("[role='menuitem']")].map((item) => item.textContent ?? "")
  }

  it("opens the note in the side peek by its note id, not by the tab's key", () => {
    show(false)
    const [, noteTab] = [...host.querySelectorAll<HTMLElement>("[role=\"tab\"]")]
    expect(openMenuOn(noteTab)).toContain("OpenInSidePeek")

    const item = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find(
      (row) => row.textContent === "OpenInSidePeek",
    )
    act(() => item?.click())

    expect(usePeekStore.getState().item).toEqual({ kind: "note", id: "a" })
  })

  it("offers no side peek for a tab that is not a note", () => {
    show(false)
    const [homeTab] = [...host.querySelectorAll<HTMLElement>("[role=\"tab\"]")]

    expect(openMenuOn(homeTab)).not.toContain("OpenInSidePeek")
  })

  it("closes a tab from its close button", () => {
    show(false)
    const close = host.querySelectorAll<HTMLButtonElement>("button[aria-label=\"CloseTabFormat\"]")[1]
    act(() => close.click())
    expect(useTabs.getState().tabs).toHaveLength(1)
  })
})
