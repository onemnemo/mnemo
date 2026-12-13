// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSettingsDialog } from "@/settings/dialog-store"

import { ProfileRow } from "./ProfileRow"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({ navigate: vi.fn(), openImport: vi.fn() }))

vi.mock("@/app/router", () => ({ navigate: mocks.navigate }))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/components/icon/AppIcon", () => ({ AppIcon: () => null }))
vi.mock("@/keybinds/store", () => ({ useShortcutChord: () => "Primary+OemComma" }))
vi.mock("@/library/transfer", () => ({ openImport: mocks.openImport }))
vi.mock("@/profile/ProfileMark", () => ({ ProfileMark: () => null }))
vi.mock("@/profile/useProfileIdentity", () => ({ useProfileIdentity: () => ({ name: "Ada", colour: "x", pictureUrl: null }) }))

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  vi.clearAllMocks()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function open() {
  act(() => root.render(<ProfileRow mode="decks" />))
  act(() => {
    host.querySelector("button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
  })
  return Array.from(document.querySelectorAll<HTMLElement>("[role='menuitem']"))
}

function choose(index: number) {
  const item = open()[index]
  act(() => item.click())
}

describe("the profile row", () => {
  it("lists Trash, Import and Settings with its shortcut", () => {
    expect(open().map((item) => item.textContent)).toEqual(["Trash", "Import", "SettingsCtrl ,"])
  })

  it("opens the trash, the import of the current view and the settings", () => {
    choose(0)
    expect(mocks.navigate).toHaveBeenCalledWith("trash")
    choose(1)
    expect(mocks.openImport).toHaveBeenCalledWith("decks")
    choose(2)
    expect(useSettingsDialog.getState()).toMatchObject({ open: true, page: "General" })
    useSettingsDialog.getState().close()
  })
})
