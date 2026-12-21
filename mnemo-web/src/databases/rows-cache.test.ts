import { QueryClient } from "@tanstack/react-query"
import { afterEach, describe, expect, it } from "vitest"

import type { DatabaseRow } from "./api"
import { copyViewOrder, mergeFetchedRows, resetRowsCacheForTests, writeRowToCaches } from "./rows-cache"
import { makeRow } from "./view/test-support"

const keys = { rows: ["rows"], row: ["row"] }

function cached(...rows: DatabaseRow[]): QueryClient {
  const client = new QueryClient()
  client.setQueryData(keys.rows, rows)
  return client
}

const list = (client: QueryClient) => client.getQueryData<DatabaseRow[]>(keys.rows)!

afterEach(() => resetRowsCacheForTests())

describe("the places of a row", () => {
  it("takes from a move answer only the place in the view it moved in", () => {
    const client = cached(makeRow("n1", { orders: { v1: "a", v2: "b" } }))

    writeRowToCaches(client, "d1", makeRow("n1", { orders: { v1: "z", v3: "c" } }), keys, { viewId: "v1" })
    expect(list(client)[0].orders).toEqual({ v1: "z", v2: "b" })

    writeRowToCaches(client, "d1", makeRow("n1", { orders: {} }), keys, { viewId: "v2" })
    expect(list(client)[0].orders).toEqual({ v1: "z" })
  })

  it("keeps the cached places when a cells answer lands", () => {
    const client = cached(makeRow("n1", { orders: { v1: "a" } }))

    writeRowToCaches(client, "d1", makeRow("n1", { orders: {}, updatedAt: "2026-02-01T00:00:00.000Z", title: "New" }), keys, "cells")

    expect(list(client)[0]).toMatchObject({ title: "New", orders: { v1: "a" } })
  })

  it("counts a fetched copy with other places as different, so the list is read again", () => {
    const local = makeRow("n1", { orders: { v1: "b" } })

    const { rows, kept } = mergeFetchedRows([local], [makeRow("n1", { orders: { v1: "a" } })], new Map([["n1", local]]))

    expect(kept).toBe(true)
    expect(rows[0].orders).toEqual({ v1: "b" })
  })

  it("gives a new view the places of the view it copies, and no place where that one has none", () => {
    const client = cached(makeRow("n1", { orders: { v1: "a" } }), makeRow("n2", { orders: { v2: "x" } }))

    copyViewOrder(client, keys.rows, "v1", "v2")

    expect(list(client).map((row) => row.orders)).toEqual([{ v1: "a", v2: "a" }, {}])
  })
})
