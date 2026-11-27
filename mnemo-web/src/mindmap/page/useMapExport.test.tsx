// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import type { Scene } from "../model/scene"
import { useMindmapTransfer } from "../transfer/store"
import { useMapExport } from "./useMapExport"

const mocks = vi.hoisted(() => ({ exportMap: vi.fn(), copyMapImage: vi.fn() }))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("../export/save", () => ({ exportMap: mocks.exportMap, copyMapImage: mocks.copyMapImage }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
let latest: ReturnType<typeof useMapExport>

function Probe({ mapId, scene }: { mapId: string | undefined; scene: Scene | null }) {
  latest = useMapExport(mapId, "Memory", scene)
  return null
}

beforeEach(() => {
  mocks.exportMap.mockReset().mockResolvedValue({ status: "cancelled" })
  mocks.copyMapImage.mockReset().mockResolvedValue(undefined)
  container = document.createElement("div")
  root = createRoot(container)
})
afterEach(() => act(() => root.unmount()))

const show = (mapId: string | undefined, scene: Scene | null) => act(() => root.render(<Probe mapId={mapId} scene={scene} />))

it("exports and copies nothing while there is no scene or no map", () => {
  show("m1", null)
  latest.onExport("png", false, 2)
  latest.onCopyImage(false, 2)
  show(undefined, { elements: [] } as unknown as Scene)
  latest.onExport("png", false, 2)

  expect(mocks.exportMap).not.toHaveBeenCalled()
  expect(mocks.copyMapImage).not.toHaveBeenCalled()
})

it("hands the map, its title and the background choice to the export", () => {
  const scene = { elements: [] } as unknown as Scene
  show("m1", scene)
  latest.onExport("png", true, 3)

  expect(mocks.exportMap).toHaveBeenCalledWith("png", expect.objectContaining({ id: "m1", title: "Memory", scene, transparent: true }), 3)
})

it("opens the transfer dialog for this map to export it in other formats", () => {
  const open = vi.spyOn(useMindmapTransfer.getState(), "open").mockImplementation(() => undefined)
  show("m1", null)
  latest.onMoreFormats()

  expect(open).toHaveBeenCalledWith({ direction: "export", scope: { label: "Memory", mapIds: ["m1"] } })
})
