import { describe, expect, it } from "vitest"

import { purgeMany } from "./purge-many"
import type { TrashPurgeResultDto } from "./types"

const purged = (): TrashPurgeResultDto => ({ entryId: "x", title: "x", purged: true, blockingEntryIds: [] })
const blockedBy = (...ids: string[]): TrashPurgeResultDto => ({ entryId: "x", title: "x", purged: false, blockingEntryIds: ids })

describe("purgeMany", () => {
  it("purges each entry once when nothing blocks", async () => {
    const calls: string[] = []
    const result = await purgeMany(["a", "b"], async (id) => {
      calls.push(id)
      return purged()
    })
    expect(calls).toEqual(["a", "b"])
    expect(result).toEqual({ purged: 2, blocked: 0, failed: false })
  })

  it("retries a container once its child is gone", async () => {
    const calls: string[] = []
    let childGone = false
    const result = await purgeMany(["box", "child"], async (id) => {
      calls.push(id)
      if (id === "child") {
        childGone = true
        return purged()
      }
      return childGone ? purged() : blockedBy("child")
    })
    expect(calls).toEqual(["box", "child", "box"])
    expect(result).toEqual({ purged: 2, blocked: 0, failed: false })
  })

  it("does not retry an entry held by something outside the list", async () => {
    const calls: string[] = []
    const result = await purgeMany(["box"], async (id) => {
      calls.push(id)
      return blockedBy("elsewhere")
    })
    expect(calls).toEqual(["box"])
    expect(result).toEqual({ purged: 0, blocked: 1, failed: false })
  })

  it("keeps the counts reached before a request throws", async () => {
    const result = await purgeMany(["a", "b", "c"], async (id) => {
      if (id === "b") throw new Error("down")
      return purged()
    })
    expect(result).toEqual({ purged: 1, blocked: 0, failed: true })
  })
})
