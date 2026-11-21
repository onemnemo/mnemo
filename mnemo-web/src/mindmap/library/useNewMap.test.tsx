// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { isFresh } from "../page/fresh"
import { useNewMap } from "./useNewMap"

const mocks = vi.hoisted(() => ({ create: vi.fn(), navigate: vi.fn(), warn: vi.fn() }))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/app/router", () => ({ navigate: mocks.navigate }))
vi.mock("@/api/error-copy", () => ({ describeError: () => "why" }))
vi.mock("@/stores/toast", () => ({ toast: { warning: mocks.warn } }))
vi.mock("../api", () => ({ useCreateMindmap: () => ({ mutateAsync: mocks.create, isPending: false }) }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let newMap: ReturnType<typeof useNewMap>["newMap"]

function Probe() {
  newMap = useNewMap().newMap
  return null
}

beforeEach(() => {
  mocks.create.mockReset().mockResolvedValue({ id: "m9" })
  mocks.navigate.mockReset()
  mocks.warn.mockReset()
  root = createRoot(document.createElement("div"))
  act(() => root.render(<Probe />))
})
afterEach(() => act(() => root.unmount()))

it("makes the map at once in the folder with the default style and opens it as new", async () => {
  await act(() => newMap("f1"))
  expect(mocks.create).toHaveBeenCalledWith({ title: "UntitledMap", folderId: "f1" })
  expect(isFresh("m9")).toBe(true)
  expect(mocks.navigate).toHaveBeenCalledWith("mindmap", "m9")
})

it("makes it at the root when there is no folder", async () => {
  await act(() => newMap(null))
  expect(mocks.create).toHaveBeenCalledWith({ title: "UntitledMap", folderId: null })
})

it("makes one map when asked twice before the first is done", async () => {
  await act(async () => {
    await Promise.all([newMap("f1"), newMap("f1")])
  })
  expect(mocks.create).toHaveBeenCalledTimes(1)
})

it("says why when the map could not be made, and can be asked again", async () => {
  mocks.create.mockRejectedValueOnce(new Error("no"))
  await act(() => newMap("f1"))
  expect(mocks.warn).toHaveBeenCalledWith("CreateFailed", { description: "why" })
  expect(mocks.navigate).not.toHaveBeenCalled()
  await act(() => newMap("f1"))
  expect(mocks.navigate).toHaveBeenCalledWith("mindmap", "m9")
})
