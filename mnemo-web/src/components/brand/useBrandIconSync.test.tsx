// @vitest-environment jsdom
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { resetBrandIconSync, useBrandIconSync } from "./useBrandIconSync"

const api = vi.hoisted(() => ({
  host: { key: null as string | null },
  calls: [] as string[],
}))

vi.mock("@/api/client", () => ({
  apiFetch: vi.fn(async () => ({ ...api.host })),
  apiSend: vi.fn(async (_path: string, init: RequestInit) => {
    api.calls.push(init.method ?? "GET")
    api.host.key = null
  }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Harness() {
  useBrandIconSync()
  return null
}

let root: Root | null = null

function mount() {
  root = createRoot(document.createElement("div"))
  act(() =>
    root!.render(
      <StrictMode>
        <Harness />
      </StrictMode>,
    ),
  )
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

beforeEach(() => {
  api.host = { key: null }
  api.calls = []
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  resetBrandIconSync()
})

describe("the app icon", () => {
  it("removes a custom icon an older build stored, once", async () => {
    api.host.key = "v1:forest"
    mount()
    await settle()
    expect(api.calls).toEqual(["DELETE"])
  })

  it("leaves the shipped icon alone", async () => {
    mount()
    await settle()
    expect(api.calls).toEqual([])
  })
})
