// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it, vi } from "vitest"

import { useSettingsDialog } from "@/settings/dialog-store"

import { ProfileRow } from "./ProfileRow"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/components/icon/AppIcon", () => ({ AppIcon: () => null }))
vi.mock("@/components/ui/tooltip", () => ({ Tooltip: ({ children }: { children: React.ReactNode }) => children }))
vi.mock("@/profile/ProfileMark", () => ({ ProfileMark: () => null }))
vi.mock("@/profile/useProfileIdentity", () => ({ useProfileIdentity: () => ({ name: "Ada", colour: "x", pictureUrl: null }) }))

describe("the profile row", () => {
  it("opens the settings dialog from its gear", () => {
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => root.render(<ProfileRow />))

    act(() => container.querySelector<HTMLButtonElement>("button[aria-label=ProfileTooltip]")!.click())

    expect(useSettingsDialog.getState()).toMatchObject({ open: true, page: "General" })
    useSettingsDialog.getState().close()
    act(() => root.unmount())
    container.remove()
  })
})
