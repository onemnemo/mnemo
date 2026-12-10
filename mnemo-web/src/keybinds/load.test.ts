import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { loadKeybinds } from "./load"
import type { Keybind } from "./types"

const catalog = [{ actionId: "app.search" }] as unknown as Keybind[]

describe("loadKeybinds", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("applies the list after failed loads, waiting longer each time", async () => {
    const fetcher = vi
      .fn<() => Promise<Keybind[]>>()
      .mockRejectedValueOnce(new Error("down"))
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue(catalog)
    const apply = vi.fn()

    loadKeybinds(fetcher, apply)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetcher).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(999)
    expect(fetcher).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetcher).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(1999)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(apply).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(apply).toHaveBeenCalledExactlyOnceWith(catalog)

    await vi.advanceTimersByTimeAsync(60000)
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it("caps the wait between retries at 15 seconds", async () => {
    const fetcher = vi.fn<() => Promise<Keybind[]>>().mockRejectedValue(new Error("down"))

    loadKeybinds(fetcher, vi.fn())
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000)
    expect(fetcher).toHaveBeenCalledTimes(5)
    await vi.advanceTimersByTimeAsync(14999)
    expect(fetcher).toHaveBeenCalledTimes(5)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetcher).toHaveBeenCalledTimes(6)
    await vi.advanceTimersByTimeAsync(15000)
    expect(fetcher).toHaveBeenCalledTimes(7)
  })

  it("stops retrying and ignores a late answer once disposed", async () => {
    let resolveLate: (keybinds: Keybind[]) => void = () => {}
    const fetcher = vi
      .fn<() => Promise<Keybind[]>>()
      .mockRejectedValueOnce(new Error("down"))
      .mockImplementationOnce(() => new Promise((resolve) => (resolveLate = resolve)))
    const apply = vi.fn()

    const dispose = loadKeybinds(fetcher, apply)
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetcher).toHaveBeenCalledTimes(2)
    dispose()
    resolveLate(catalog)
    await vi.advanceTimersByTimeAsync(60000)
    expect(apply).not.toHaveBeenCalled()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it("does not retry after a dispose during a failing load", async () => {
    let rejectLoad: (error: Error) => void = () => {}
    const fetcher = vi
      .fn<() => Promise<Keybind[]>>()
      .mockImplementationOnce(() => new Promise((_, reject) => (rejectLoad = reject)))
    const dispose = loadKeybinds(fetcher, vi.fn())
    dispose()
    rejectLoad(new Error("down"))
    await vi.advanceTimersByTimeAsync(60000)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})
