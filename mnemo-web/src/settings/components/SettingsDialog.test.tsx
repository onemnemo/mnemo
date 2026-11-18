// @vitest-environment jsdom

import { act, useEffect, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { isModalOpen } from "@/lib/modal"
import { useSettingsDialog } from "@/settings/dialog-store"
import { useSettingsStore } from "@/settings/store"

import { SettingsDialog } from "./SettingsDialog"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/i18n/useT", () => ({
  useT: () => (_namespace: string, key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
}))
vi.mock("@/i18n/store", () => ({
  useI18nStore: Object.assign((selector: (state: { language: string }) => unknown) => selector({ language: "en" }), {
    getState: () => ({ language: "en", bundle: {} }),
  }),
}))
vi.mock("@/components/icon/AppIcon", () => ({ AppIcon: () => null }))
vi.mock("@/profile/useProfileIdentity", () => ({
  useProfileIdentity: () => ({ name: "A", colour: "x", pictureUrl: null, storedPicture: "" }),
}))
vi.mock("@/profile/ProfileMark", () => ({ ProfileMark: () => null }))
vi.mock("@/settings/api", () => ({
  fetchSettingValues: async () => ({ values: {}, secrets: {} }),
  putSettingValue: async () => {},
}))
vi.mock("./SettingsGroupView", () => ({
  SettingsGroupView: ({ group }: { group: { id: string } }) => <div data-group={group.id} />,
}))
vi.mock("./SettingRow", () => ({
  SettingRow: ({ row }: { row: { title?: string } }) => <div data-row={row.title} />,
}))
vi.mock("./pages/ProofingPage", () => ({ ProofingPage: () => <div data-page="proofing" /> }))
vi.mock("./pages/StorageDataPage", () => ({ StorageDataPage: () => <div data-page="storage" /> }))
// Stands in for the shortcut recorder: while armed it carries the marker the real row sets, and Escape disarms it.
vi.mock("./pages/KeyboardPage", () => ({
  KeyboardPage: function KeyboardPage() {
    const [armed, setArmed] = useState(false)
    useEffect(() => {
      if (!armed) return
      const onKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") setArmed(false)
      }
      document.addEventListener("keydown", onKey, true)
      return () => document.removeEventListener("keydown", onKey, true)
    }, [armed])
    return (
      <button type="button" data-page="keyboard" data-keybind-recording={armed ? "" : undefined} onClick={() => setArmed(true)}>
        record
      </button>
    )
  },
}))

let container: HTMLElement
let root: Root

function render(page?: string) {
  act(() => useSettingsDialog.getState().openSettings(page))
  act(() => root.render(<SettingsDialog />))
}

function dialog(): HTMLElement | null {
  return document.querySelector('[role="dialog"][data-state="open"]')
}

function current(): string | null {
  return dialog()?.querySelector('nav [aria-current="page"]')?.textContent ?? null
}

function press(key: string) {
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })
}

function type(value: string) {
  const input = dialog()!.querySelector("input")!
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    set.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  return input
}

beforeEach(() => {
  useSettingsStore.setState({ values: {}, secrets: {}, loaded: true, failed: false })
  useSettingsDialog.setState({ open: false, page: "General" })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("the settings dialog", () => {
  it("is a modal dialog, so window shortcuts stay quiet while it is open", () => {
    render()
    expect(dialog()).not.toBeNull()
    expect(dialog()!.getAttribute("aria-modal")).toBe("true")
    expect(isModalOpen()).toBe(true)
  })

  it("opens on the page it was asked for", () => {
    render("Updates")
    expect(current()).toBe("UpdatesCategoryTitle")
    expect(dialog()!.querySelector("h2")?.textContent).toBe("UpdatesCategoryTitle")
  })

  it("matches a page by id whatever the case, as a link would spell it", () => {
    render("keyboard")
    expect(current()).toBe("KeyboardCategoryTitle")
  })

  it("moves to a page when its nav row is chosen", () => {
    render()
    const row = [...dialog()!.querySelectorAll("nav button")].find((b) => b.textContent === "Notifications")!
    act(() => (row as HTMLElement).click())
    expect(current()).toBe("Notifications")
    expect(useSettingsDialog.getState().page).toBe("Notifications")
  })

  it("lists matching pages, then matching rows, while a query is typed", () => {
    render()
    type("AutoCheck")
    expect(dialog()!.querySelector("nav [aria-current]")).toBeNull()
    expect(dialog()!.querySelector('[data-row="AutoCheckUpdates"]')).not.toBeNull()
    expect(dialog()!.textContent).toContain("SearchResults")
  })

  it("opens the first matching page on Enter and leaves the search", () => {
    render()
    const input = type("keyboard")
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    expect(current()).toBe("KeyboardCategoryTitle")
    expect(input.value).toBe("")
  })

  it("shows a module page with its head instead of a plain title", () => {
    render("Mindmap")
    expect(dialog()!.querySelectorAll("h2")).toHaveLength(1)
    expect(dialog()!.querySelector("[data-module-icon]")).not.toBeNull()
  })

  it("offers search and a page dropdown for a narrow window, where the rail is hidden", () => {
    render()
    expect(dialog()!.querySelector('button[role="combobox"][aria-label="Title"]')).not.toBeNull()

    const inputs = dialog()!.querySelectorAll("input")
    expect(inputs).toHaveLength(2)
    const narrow = inputs[1]
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
    act(() => {
      set.call(narrow, "keyboard")
      narrow.dispatchEvent(new Event("input", { bubbles: true }))
    })
    act(() => {
      narrow.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    expect(current()).toBe("KeyboardCategoryTitle")
  })

  it("closes on Escape and from its close button", () => {
    render()
    press("Escape")
    expect(useSettingsDialog.getState().open).toBe(false)

    render()
    act(() => (dialog()!.querySelector('button[aria-label="Close"]') as HTMLElement).click())
    expect(useSettingsDialog.getState().open).toBe(false)
  })

  it("keeps the dialog open when Escape cancels a shortcut recording", () => {
    render("Keyboard")
    act(() => (dialog()!.querySelector("[data-page=keyboard]") as HTMLElement).click())
    expect(dialog()!.querySelector("[data-keybind-recording]")).not.toBeNull()

    press("Escape")
    expect(dialog()!.querySelector("[data-keybind-recording]")).toBeNull()
    expect(useSettingsDialog.getState().open).toBe(true)

    press("Escape")
    expect(useSettingsDialog.getState().open).toBe(false)
  })

  it("keeps the dialog open while Escape reverts an edited text field", () => {
    render("General")
    const field = document.createElement("input")
    field.setAttribute("data-escape-reverts", "")
    dialog()!.appendChild(field)
    field.focus()

    press("Escape")
    expect(useSettingsDialog.getState().open).toBe(true)

    field.removeAttribute("data-escape-reverts")
    press("Escape")
    expect(useSettingsDialog.getState().open).toBe(false)
    field.remove()
  })

  it("leaves Escape to an open select list", () => {
    render()
    const list = document.createElement("div")
    list.setAttribute("role", "listbox")
    document.body.appendChild(list)

    press("Escape")
    expect(useSettingsDialog.getState().open).toBe(true)

    list.remove()
    press("Escape")
    expect(useSettingsDialog.getState().open).toBe(false)
  })
})
