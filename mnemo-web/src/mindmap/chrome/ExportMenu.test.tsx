// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { ExportMenu } from "./ExportMenu"

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(" ")}` : key,
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
const onExport = vi.fn()
const onCopyImage = vi.fn()
const onMoreFormats = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  act(() =>
    root.render(
      <ExportMenu
        canExport
        onExport={onExport}
        onCopyImage={onCopyImage}
        onMoreFormats={onMoreFormats}
        pictureSize={() => ({ width: 1080, height: 620 })}
      />,
    ),
  )
  act(() => {
    container.querySelector("button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
  })
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const items = () => [...document.querySelectorAll<HTMLElement>("[role^='menuitem']")]
const item = (label: string) => items().find((candidate) => candidate.textContent!.startsWith(label))!
const radio = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("[role='radio']")].find((candidate) => candidate.getAttribute("aria-label") === label)!

it("puts the settings on top of the formats", () => {
  expect(items().map((row) => row.textContent)).toEqual([
    "ExportBackgroundExportBackgroundPaperExportBackgroundNone",
    "ExportSizeExportScaleFormat 1ExportScaleFormat 2ExportScaleFormat 3",
    "ExportPngImageExportPngSize 2,160 1,240",
    "ExportSvgImageExportSvgHint",
    "ExportMarkdownExportMarkdownHint",
    "ExportCopyImage",
    "ExportMoreFormatsExportMoreFormatsHint",
  ])
})

it("exports with the picked paper and size and keeps the menu open while they are picked", () => {
  act(() => radio("ExportBackgroundNone").click())
  act(() => radio("ExportScaleFormat 3").click())
  expect(document.querySelector("[role='menu']")).not.toBeNull()
  expect(item("ExportPngImage").textContent).toContain("3,240 1,860")

  act(() => item("ExportPngImage").click())
  expect(onExport).toHaveBeenCalledWith("png", true, 3)
})

it("exports the vector and the outline at the same settings", () => {
  act(() => item("ExportSvgImage").click())
  expect(onExport).toHaveBeenLastCalledWith("svg", false, 2)
  expect(document.querySelector("[role='menu']")).toBeNull()
})

it("steps a setting with the arrow keys from its row", () => {
  act(() => {
    item("ExportSize").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }))
  })
  act(() => item("ExportCopyImage").click())
  expect(onCopyImage).toHaveBeenCalledWith(false, 3)
})

it("ignores Enter and Space on a setting and keeps the menu open", () => {
  for (const key of ["Enter", " "]) {
    act(() => {
      item("ExportSize").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
    })
  }
  act(() => item("ExportCopyImage").click())
  expect(onCopyImage).toHaveBeenCalledWith(false, 2)
})

it("keeps focus on the row when a segment is pressed and names the state", () => {
  const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true })
  radio("ExportScaleFormat 3").dispatchEvent(press)
  expect(press.defaultPrevented).toBe(true)
  act(() => radio("ExportScaleFormat 3").click())
  expect(item("ExportSize").getAttribute("aria-label")).toBe("SettingValueFormat ExportSize ExportScaleFormat 3")
})

it("copies the image with the picked paper", () => {
  act(() => radio("ExportBackgroundNone").click())
  act(() => item("ExportCopyImage").click())
  expect(onCopyImage).toHaveBeenCalledWith(true, 2)
})

it("opens the transfer dialog for more formats", () => {
  act(() => item("ExportMoreFormats").click())
  expect(onMoreFormats).toHaveBeenCalledOnce()
})
