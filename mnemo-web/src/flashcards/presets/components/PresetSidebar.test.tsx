// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { newDraft } from "../presets"
import { PresetSidebar } from "./PresetSidebar"

vi.mock("@/i18n/useT", () => ({
  useT: () => (_section: string, key: string, params?: Record<string, string>) =>
    params ? `${key}:${Object.values(params).join(",")}` : key,
}))

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | null = null
let host: HTMLElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

const drafts = [newDraft("std", "Standard"), newDraft("exam", "Exam cram")]

function render(selectedKey: string, useFor: { deckName: string | null; onUse: (key: string) => void } | null) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <PresetSidebar
        drafts={drafts}
        selectedKey={selectedKey}
        renamingKey={null}
        inUseKey={useFor ? "std" : null}
        useFor={useFor}
        onSelect={() => {}}
        onBeginRename={() => {}}
        onCommitRename={() => {}}
        onCancelRename={() => {}}
        onCreate={() => {}}
        onDelete={() => {}}
      />,
    ),
  )
}

const useButton = () => host!.querySelector<HTMLButtonElement>('button[aria-label^="ReviewSettingsUseFor"]')

describe("the Use button in the preset list", () => {
  it("shows on the selected row when the deck uses another preset, and moves the deck there", () => {
    const onUse = vi.fn()
    render("exam", { deckName: "Spanish verbs", onUse })
    const button = useButton()
    expect(button?.getAttribute("aria-label")).toBe("ReviewSettingsUseForDeck:Spanish verbs")
    expect(button?.closest('[role="option"]')?.textContent).toContain("Exam cram")
    act(() => button!.click())
    expect(onUse).toHaveBeenCalledWith("exam")
  })

  it("does not show on the preset the deck already uses", () => {
    render("std", { deckName: "Spanish verbs", onUse: vi.fn() })
    expect(useButton()).toBeNull()
    expect(host!.textContent).toContain("ReviewSettingsInUse")
  })

  it("does not show when the dialog is not open for a deck", () => {
    render("exam", null)
    expect(useButton()).toBeNull()
  })

  it("falls back to this deck when the deck has no name", () => {
    render("exam", { deckName: "", onUse: vi.fn() })
    expect(useButton()?.getAttribute("aria-label")).toBe("ReviewSettingsUseForThisDeck")
  })
})
