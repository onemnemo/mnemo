// @vitest-environment jsdom

import { QueryClient } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { saveOnLeave } from "@/lib/leaving"

import { waitForMutations } from "./running-mutations"
import { completeShutdown, onShutdown, resetShutdownForTests, runShutdown } from "./shutdown"

let client: QueryClient
let fetchMock: ReturnType<typeof vi.fn>

const ready = () => fetchMock.mock.calls.some(([path]) => path === "/api/app/shutdown-ready")

function mutate(mutationFn: () => Promise<unknown>, scope?: string): Promise<unknown> {
  return client
    .getMutationCache()
    .build(client, { mutationFn, ...(scope === undefined ? {} : { scope: { id: scope } }) })
    .execute(undefined)
}

function held(): { send: () => Promise<void>; answer: () => void } {
  let answer!: () => void
  const gate = new Promise<void>((resolve) => (answer = resolve))
  return { send: () => gate, answer }
}

beforeEach(() => {
  vi.useFakeTimers()
  client = new QueryClient()
  resetShutdownForTests()
  onShutdown(() => waitForMutations(client))
  fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })))
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  client.clear()
  resetShutdownForTests()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("closing while writes are running", () => {
  it("reports ready at once when nothing is being written", async () => {
    void completeShutdown()
    await vi.advanceTimersByTimeAsync(10)

    expect(ready()).toBe(true)
  })

  it("waits for a running write", async () => {
    const write = held()
    void mutate(write.send)
    void completeShutdown()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(ready()).toBe(false)

    write.answer()
    await vi.advanceTimersByTimeAsync(10)
    expect(ready()).toBe(true)
  })

  it("waits for a write that an open editor starts as the window closes", async () => {
    const write = held()
    const forget = saveOnLeave(() => void mutate(write.send))
    void completeShutdown()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(ready()).toBe(false)

    write.answer()
    await vi.advanceTimersByTimeAsync(10)
    expect(ready()).toBe(true)
    forget()
  })

  it("waits for a write that starts when another one finishes", async () => {
    const first = held()
    const second = held()
    void mutate(first.send).then(() => mutate(second.send))
    void completeShutdown()
    first.answer()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(ready()).toBe(false)

    second.answer()
    await vi.advanceTimersByTimeAsync(10)
    expect(ready()).toBe(true)
  })

  it("sends a queued write before it reports ready", async () => {
    const first = held()
    const second = vi.fn(() => Promise.resolve())
    void mutate(first.send, "view")
    void mutate(second, "view")
    void completeShutdown()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(second).not.toHaveBeenCalled()

    first.answer()
    await vi.advanceTimersByTimeAsync(10)
    expect(second).toHaveBeenCalledOnce()
    expect(ready()).toBe(true)
  })

  it("goes on after a write fails", async () => {
    void mutate(() => Promise.reject(new Error("disk full"))).catch(() => undefined)
    void completeShutdown()
    await vi.advanceTimersByTimeAsync(10)

    expect(ready()).toBe(true)
  })

  it("closes at the deadline when a write never finishes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    void mutate(() => new Promise(() => undefined))
    void completeShutdown()
    await vi.advanceTimersByTimeAsync(9_900)
    expect(ready()).toBe(false)

    await vi.advanceTimersByTimeAsync(200)
    expect(ready()).toBe(true)
  })

  it("covers every write of the app", async () => {
    vi.resetModules()
    const [app, shutdown] = await Promise.all([import("./query-client"), import("./shutdown")])
    const write = held()
    void app.queryClient.getMutationCache().build(app.queryClient, { mutationFn: write.send }).execute(undefined)
    const saved = vi.fn()
    void shutdown.runShutdown().then(saved)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(saved).not.toHaveBeenCalled()

    write.answer()
    await vi.advanceTimersByTimeAsync(10)
    expect(saved).toHaveBeenCalledOnce()
  })

  it("lets an update restart go on when a write never finishes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    void mutate(() => new Promise(() => undefined))
    const saved = vi.fn()
    void runShutdown().then(saved)

    await vi.advanceTimersByTimeAsync(10_000)
    expect(saved).toHaveBeenCalledOnce()
  })
})
