// @vitest-environment jsdom

import { QueryClientProvider } from "@tanstack/react-query"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ reportError: vi.fn(), apiFetch: vi.fn() }))
vi.mock("@/stores/report-error", () => ({ reportError: mocks.reportError, errorText: () => "why" }))
vi.mock("@/api/client", async (original) => ({ ...(await original<object>()), apiFetch: mocks.apiFetch }))

import { queryClient } from "@/app/query-client"

import { useCreateMindmap, useDuplicateMindmap } from "./api"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let create: ReturnType<typeof useCreateMindmap>
let duplicateQuiet: ReturnType<typeof useDuplicateMindmap>
let duplicateLoud: ReturnType<typeof useDuplicateMindmap>

function Probe() {
  create = useCreateMindmap()
  duplicateQuiet = useDuplicateMindmap({ silentError: true })
  duplicateLoud = useDuplicateMindmap()
  return null
}

beforeEach(() => {
  mocks.reportError.mockReset()
  mocks.apiFetch.mockReset().mockRejectedValue(new Error("down"))
  vi.spyOn(console, "error").mockImplementation(() => undefined)
  root = createRoot(document.createElement("div"))
  act(() =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <Probe />
      </QueryClientProvider>,
    ),
  )
})
afterEach(() => act(() => root.unmount()))

describe("failed map writes", () => {
  it("leaves the report of a failed new map to its caller", async () => {
    await act(() => create.mutateAsync({ title: "Map", folderId: null }).catch(() => undefined))
    expect(mocks.reportError).not.toHaveBeenCalled()
  })

  it("leaves the report of a failed duplicate to a caller that asks for it", async () => {
    await act(() => duplicateQuiet.mutateAsync({ id: "m1" }).catch(() => undefined))
    expect(mocks.reportError).not.toHaveBeenCalled()
  })

  it("still reports a failed duplicate for a caller that shows nothing itself", async () => {
    await act(() => duplicateLoud.mutateAsync({ id: "m1" }).catch(() => undefined))
    expect(mocks.reportError).toHaveBeenCalledTimes(1)
  })
})
