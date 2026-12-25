// @vitest-environment jsdom

import { QueryClient } from "@tanstack/react-query"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import type { DatabaseDto } from "@/api/types"

import { databaseKey, databaseQueryOptions, writeDatabaseIfNewer } from "./api"

const database = (name: string, updatedAt: string): DatabaseDto => ({
  id: "db",
  title: "",
  placement: "inline",
  hostNoteId: "host",
  isLive: true,
  properties: [],
  views: [{ id: "v1", name, layout: "table" }],
  createdAt: "2026-12-05T08:00:00.0000000+00:00",
  updatedAt,
})
const first = database("Table", "2026-12-05T08:00:00.0000000+00:00")
const edited = database("Renamed", "2026-12-05T09:00:00.0000000+00:00")

let client: QueryClient
let answer: ((dto: DatabaseDto) => void) | undefined

/** Returns once the request is on its way. The read itself is still running then. */
async function startRead(): Promise<{ read: Promise<DatabaseDto> }> {
  answer = undefined
  const read = client.fetchQuery({ ...databaseQueryOptions("db"), staleTime: 0 })
  await vi.waitFor(() => expect(answer).toBeDefined())
  return { read }
}

beforeEach(() => {
  client = new QueryClient()
  client.setQueryData(databaseKey("db"), first)
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => (answer = (dto) => resolve(Response.json(dto))))))
})

afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
})

it("keeps an edit that is answered before an older read of the database", async () => {
  const { read } = await startRead()
  writeDatabaseIfNewer(client, edited)
  answer?.(first)
  await read

  expect(client.getQueryData(databaseKey("db"))).toEqual(edited)
})

it("takes a read that is newer or as new as the cached copy", async () => {
  const sameAge = { ...first, title: "New title" }
  const { read } = await startRead()
  answer?.(sameAge)
  await read
  expect(client.getQueryData(databaseKey("db"))).toEqual(sameAge)

  const { read: later } = await startRead()
  answer?.(edited)
  await later
  expect(client.getQueryData(databaseKey("db"))).toEqual(edited)
})
