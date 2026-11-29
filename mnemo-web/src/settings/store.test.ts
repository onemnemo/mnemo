// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { useNavStore } from "@/nav/store"

import { useSettingsStore } from "./store"

function respondWith(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  useSettingsStore.setState({ values: {}, secrets: {}, loaded: false, failed: false })
  useNavStore.setState({ categories: [] })
})

describe("setValue", () => {
  it("refetches the nav model after a successful write", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes("/nav")) {
        return Promise.resolve(
          respondWith(200, [
            { key: "app", namespace: "Sidebar", order: 0, footer: false, items: [] },
          ]),
        )
      }
      // A 204 cannot carry a body.
      return Promise.resolve(new Response(null, { status: 204 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    await useSettingsStore.getState().setValue("Editor.AutoSave", true)
    await vi.waitFor(() => expect(useNavStore.getState().categories).toHaveLength(1))

    expect(useNavStore.getState().categories[0]?.key).toBe("app")
  })

  it("does not touch the nav model when the write itself fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(respondWith(500, { error: "boom" }))),
    )

    await useSettingsStore.getState().setValue("Editor.AutoSave", true)

    expect(useNavStore.getState().categories).toEqual([])
  })

  it("does not undo a newer write to the same key when an older one fails", async () => {
    let failFirst: () => void = () => {}
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/nav")) return Promise.resolve(respondWith(200, []))
      if (String(init?.body).includes("first")) {
        return new Promise<Response>((resolve) => {
          failFirst = () => resolve(respondWith(500, { error: "boom" }))
        })
      }
      return Promise.resolve(new Response(null, { status: 204 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    const first = useSettingsStore.getState().setValue("Editor.Width", "first")
    await useSettingsStore.getState().setValue("Editor.Width", "second")
    failFirst()
    await first

    expect(useSettingsStore.getState().values["Editor.Width"]).toBe("second")
  })
})
