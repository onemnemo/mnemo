// @vitest-environment jsdom

import { QueryClient } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  countArrange,
  foldEditIntoCache,
  foldNoticeIntoCache,
  foldRestoreIntoCache,
  mapKey,
  restoreMindmap,
  type MindmapOpsResult,
} from "./api"
import type { MindmapDocument, MindmapElement } from "./model/document"

const ID = "map-1"

function node(id: string, text = id): MindmapElement {
  return { id, kind: "node", content: { $type: "text", text } }
}

function document(revision: number): MindmapDocument {
  return { id: ID, title: "Draft", revision, elements: [node("a")], edges: [] }
}

function opsResult(over: Partial<MindmapOpsResult> = {}): MindmapOpsResult {
  return {
    revision: 5,
    baseRevision: 4,
    createdIds: {},
    deletedCount: 0,
    undo: { removeElementIds: ["b"] },
    redo: { elements: [node("b")] },
    order: { elements: ["a", "b"], edges: [] },
    ...over,
  }
}

let client: QueryClient

beforeEach(() => {
  client = new QueryClient()
})

function cached(): MindmapDocument | undefined {
  return client.getQueryData<MindmapDocument>(mapKey(ID))
}

describe("folding an accepted edit", () => {
  it("patches the cached document when we hold the revision it applied against", () => {
    client.setQueryData(mapKey(ID), document(4))

    expect(foldEditIntoCache(client, ID, opsResult())).toBe(true)
    expect(cached()!.revision).toBe(5)
    expect(cached()!.elements!.map((e) => e.id)).toEqual(["a", "b"])
  })

  it("dates the map to the edit, so the bar does not keep the time it was opened with", () => {
    client.setQueryData(mapKey(ID), { ...document(4), modifiedAt: "2020-01-01T00:00:00Z" })
    foldEditIntoCache(client, ID, opsResult())
    expect(Date.now() - Date.parse(cached()!.modifiedAt!)).toBeLessThan(60_000)
  })

  it("refuses a batch the server rebased onto a revision we never saw", () => {
    client.setQueryData(mapKey(ID), document(2))

    expect(foldEditIntoCache(client, ID, opsResult({ baseRevision: 4, revision: 5 }))).toBe(false)
    expect(cached()!.revision).toBe(2)
    expect(cached()!.elements!.map((e) => e.id)).toEqual(["a"])
  })

  it("refuses when somebody committed between our write leaving and its answer coming back", () => {
    client.setQueryData(mapKey(ID), document(4))
    client.setQueryData(mapKey(ID), document(5))

    expect(foldEditIntoCache(client, ID, opsResult({ baseRevision: 4, revision: 5 }))).toBe(false)
  })

  it("refuses when there is nothing cached to fold into", () => {
    expect(foldEditIntoCache(client, ID, opsResult())).toBe(false)
  })

  it("refuses a write that reported no delta, so the caller refetches instead of guessing", () => {
    client.setQueryData(mapKey(ID), document(4))

    expect(foldEditIntoCache(client, ID, opsResult({ redo: null }))).toBe(false)
    expect(foldEditIntoCache(client, ID, opsResult({ order: null }))).toBe(false)
    expect(cached()!.revision).toBe(4)
  })

  it("carries a rename through, because a rename is an edit with a title on its delta", () => {
    client.setQueryData(mapKey(ID), document(4))

    foldEditIntoCache(client, ID, opsResult({ redo: { title: "Final" }, undo: { title: "Draft" } }))

    expect(cached()!.title).toBe("Final")
    expect(cached()!.revision).toBe(5)
  })
})

describe("folding a replayed undo", () => {
  it("applies the delta the caller sent, against the revision the replay landed on", () => {
    client.setQueryData(mapKey(ID), document(4))

    const folded = foldRestoreIntoCache(
      client,
      ID,
      { removeElementIds: ["a"] },
      { revision: 5, baseRevision: 4, order: { elements: [], edges: [] } },
    )

    expect(folded).toBe(true)
    expect(cached()!.elements).toEqual([])
  })

  it("refuses when the cache moved on under the replay", () => {
    client.setQueryData(mapKey(ID), document(6))

    const folded = foldRestoreIntoCache(
      client,
      ID,
      { removeElementIds: ["a"] },
      { revision: 5, baseRevision: 4, order: null },
    )

    expect(folded).toBe(false)
    expect(cached()!.elements!.map((e) => e.id)).toEqual(["a"])
  })
})

describe("asking the server to replay a delta", () => {
  function answering(status: number, body: unknown) {
    return vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
    )
  }

  afterEach(() => vi.restoreAllMocks())

  it("reads a stale replay as a conflict", async () => {
    answering(409, { code: "rev_conflict", message: "moved on", revision: 9 })

    const outcome = await restoreMindmap("m", 4, {})

    expect(outcome.status).toBe("conflict")
  })

  it("reads a delta the server would not accept as a refusal, not a thrown request", async () => {
    answering(400, { code: "validation_error", message: "edge would be stranded", revision: 9 })

    const outcome = await restoreMindmap("m", 4, {})

    expect(outcome.status).toBe("rejected")
    expect(outcome.status !== "applied" && outcome.error.revision).toBe(9)
  })

  it("reads a map that is gone as a refusal too", async () => {
    answering(404, { code: "not_found", message: "no such map", revision: 0 })

    expect((await restoreMindmap("m", 4, {})).status).toBe("rejected")
  })

  it("still throws for a status the protocol has no answer for", async () => {
    answering(500, { error: "mindmap_error", message: "boom" })

    await expect(restoreMindmap("m", 4, {})).rejects.toThrow()
  })
})

describe("counting an arrange", () => {
  afterEach(() => vi.restoreAllMocks())

  it("asks for a dry run with the sizes and reads back the count", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ revision: 4, moves: 3 }), { status: 200, headers: { "Content-Type": "application/json" } }),
    )

    const aborter = new AbortController()
    expect(await countArrange("m", 4, { a: [120, 32] }, aborter.signal)).toEqual({ revision: 4, moves: 3 })
    const body = JSON.parse(String(fetch.mock.calls[0][1]!.body))
    expect(body).toEqual({ expectedRevision: 4, sizes: { a: [120, 32] }, dryRun: true })
    expect(fetch.mock.calls[0][1]!.signal).toBe(aborter.signal)
  })

  it("reads a count the server left out as zero", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ revision: 4 }), { status: 200, headers: { "Content-Type": "application/json" } }),
    )
    expect(await countArrange("m", 4, {})).toEqual({ revision: 4, moves: 0 })
  })

  it("answers nothing for a revision the map has moved past", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ code: "rev_conflict", message: "moved on", revision: 9 }), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      }),
    )

    expect(await countArrange("m", 4, {})).toBeNull()
  })
})

describe("folding somebody else's write", () => {
  it("absorbs it when we hold exactly the revision it landed on", () => {
    client.setQueryData(mapKey(ID), document(4))

    const folded = foldNoticeIntoCache(client, ID, { elements: [node("b")] }, 4, 5, {
      elements: ["a", "b"],
      edges: [],
    })

    expect(folded).toBe(true)
    expect(cached()!.revision).toBe(5)
  })

  it("refuses on any other revision, same rule as our own writes", () => {
    client.setQueryData(mapKey(ID), document(3))

    const folded = foldNoticeIntoCache(client, ID, { elements: [node("b")] }, 4, 5, {
      elements: ["a", "b"],
      edges: [],
    })

    expect(folded).toBe(false)
    expect(cached()!.revision).toBe(3)
  })
})
