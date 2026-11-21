// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vitest"

import type { Scene } from "../model/scene"
import { copyMapImage, renderMapPng, type MapExportRequest } from "./save"

const rasterize = vi.hoisted(() => vi.fn())
const emitSvg = vi.hoisted(() => vi.fn())

vi.mock("./raster", () => ({ rasterize }))
vi.mock("./svg", () => ({ emitSvg }))
vi.mock("./fonts", () => ({ inlineFonts: () => Promise.resolve("") }))
vi.mock("../scene/measure", () => ({ canvasMeasurer: () => () => 0, FONT_FAMILY: "f", MONO_FAMILY: "m" }))

const request: MapExportRequest = {
  id: "m",
  title: "Map",
  scene: { elements: [], edges: [], lines: [] } as unknown as Scene,
  transparent: true,
  save: {} as MapExportRequest["save"],
}
const png = new Blob(["png"], { type: "image/png" })

class FakeClipboardItem {
  readonly items: Record<string, Blob>
  constructor(items: Record<string, Blob>) {
    this.items = items
  }
}

beforeEach(() => {
  emitSvg.mockReturnValue({ markup: "<svg/>", width: 10, height: 10 })
  rasterize.mockResolvedValue(png)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it("draws without paper when asked and rasterises at the scale", async () => {
  await expect(renderMapPng(request, 3)).resolves.toBe(png)
  expect(emitSvg.mock.calls[0][1].background).toBeNull()
  expect(rasterize).toHaveBeenCalledWith(expect.anything(), 3)
})

it("writes the PNG to the clipboard", async () => {
  const write = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal("ClipboardItem", FakeClipboardItem)
  vi.stubGlobal("navigator", { clipboard: { write } })

  await copyMapImage(request, 2)

  const [[item]] = write.mock.calls[0]
  await expect(item.items["image/png"]).resolves.toBe(png)
})

it("says so when the clipboard cannot take images", async () => {
  vi.stubGlobal("navigator", {})
  await expect(copyMapImage(request)).rejects.toMatchObject({ ns: "Mindmap", key: "ExportCopyFailed" })
})

it("reports a refused write as a copy failure", async () => {
  vi.stubGlobal("ClipboardItem", FakeClipboardItem)
  vi.stubGlobal("navigator", { clipboard: { write: vi.fn().mockRejectedValue(new Error("denied")) } })
  await expect(copyMapImage(request)).rejects.toMatchObject({ ns: "Mindmap", key: "ExportCopyFailed" })
})
