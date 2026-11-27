// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { MindmapDocument } from "@/mindmap/model/document"
import type { FolderCardModel } from "../shelf"
import type { LibraryActions } from "../useLibraryActions"
import { IDLE_DRAG } from "./idle-drag"
import { FolderCard } from "./FolderCard"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/i18n/store", () => ({
  useI18nStore: Object.assign((select: (state: { language: string }) => unknown) => select({ language: "en" }), {
    getState: () => ({ language: "en" }),
  }),
}))
vi.mock("@/mindmap/page/MindmapThumbnail", () => ({
  MindmapThumbnail: () => <div data-empty-scene className="h-[132px] bg-canvas-sunken" />,
}))
vi.mock("@/mindmap/transfer/store", () => ({
  useMindmapTransfer: (select: (state: { open: unknown }) => unknown) => select({ open: vi.fn() }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe("a folder album tile", () => {
  afterEach(() => {
    document.body.innerHTML = ""
  })

  it("holds an empty scene thumbnail in its own album slot", () => {
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    const empty = { id: "m1", elements: [], edges: [] } as unknown as MindmapDocument
    const folder = {
      id: "f1",
      folder: { id: "f1", name: "Anatomy" },
      mapCount: 1,
      modifiedAt: "2026-01-01T00:00:00Z",
      previews: [empty],
    } as unknown as FolderCardModel

    act(() =>
      root.render(
        <FolderCard folder={folder} templates={[]} defaultTemplateId="" actions={{} as LibraryActions} drag={IDLE_DRAG} onOpen={() => {}} />,
      ),
    )

    const slot = container.querySelector("[data-empty-scene]")!.parentElement!
    expect(slot.parentElement?.hasAttribute("data-folder-stack")).toBe(true)
    expect(slot.className).toContain("overflow-hidden")
    act(() => root.unmount())
  })
})
