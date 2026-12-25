import { beforeEach, describe, expect, it, vi } from "vitest"

import { restoreBatch } from "./api"
import { PartialRestoreError } from "./restore-error"

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }))

vi.mock("@/api/client", async (original) => ({ ...(await original<object>()), apiFetch: mocks.fetch, apiFetchExpecting: vi.fn() }))

const sent = () => mocks.fetch.mock.calls.map(([path]) => path)

beforeEach(() => {
  mocks.fetch.mockReset().mockResolvedValue({ pendingCount: 1 })
})

describe("restoring a delete made of several batches", () => {
  it("adds up what is still pending", async () => {
    await expect(restoreBatch("a,b")).resolves.toMatchObject({ pendingCount: 2 })
  })

  it("tries the later batches after one fails", async () => {
    mocks.fetch.mockRejectedValueOnce(new Error("offline"))
    await expect(restoreBatch("a,b,c")).rejects.toBeInstanceOf(PartialRestoreError)
    expect(sent()).toEqual(["/trash/batches/a/restore", "/trash/batches/b/restore", "/trash/batches/c/restore"])
  })

  it("passes the error on when nothing came back", async () => {
    mocks.fetch.mockRejectedValue(new Error("offline"))
    await expect(restoreBatch("a,b")).rejects.toThrow("offline")
  })
})
