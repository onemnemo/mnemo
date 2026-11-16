// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Topbar } from "./Topbar"

vi.mock("@/components/shell/chrome/WindowControls", () => ({ WindowControls: () => null }))
vi.mock("@/components/shell/topbar/Breadcrumbs", () => ({ Breadcrumbs: () => <span /> }))
vi.mock("@/components/shell/topbar/FrameButton", () => ({
  FrameButton: ({ label, onClick }: { label: string; onClick: () => void }) => (
    <button type="button" aria-label={label} onClick={onClick} />
  ),
}))
vi.mock("@/inbox/InboxButton", () => ({ InboxButton: () => <button type="button" aria-label="inbox" /> }))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/keybinds/store", () => ({ useShortcutLabel: () => null }))
vi.mock("@/lib/window", () => ({ onTitlebarPointerDown: () => {} }))
vi.mock("@/stores/palette", () => ({
  usePaletteStore: (select: (s: { toggle: () => void }) => unknown) => select({ toggle: () => {} }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function show(collapsed: boolean) {
  act(() => root.render(<Topbar crumbs={[]} collapsed={collapsed} onExpand={() => {}} />))
}

describe("Topbar", () => {
  it("keeps the inbox beside the expand button while the sidebar is folded away", () => {
    show(true)
    expect(host.querySelector('button[aria-label="ExpandSidebar"]')).not.toBeNull()
    expect(host.querySelector('button[aria-label="inbox"]')).not.toBeNull()
  })

  it("leaves the inbox to the sidebar while it is open", () => {
    show(false)
    expect(host.querySelector('button[aria-label="inbox"]')).toBeNull()
  })
})
