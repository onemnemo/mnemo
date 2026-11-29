// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { notifySubscribers, resetSubscribersForTests } from "@/events/subscribers"
import { EventType } from "@/events/types"

import { mapKey, type EditOutcome, type MindmapOpsResult, type MindmapRestoreResult } from "../api"
import type { MindmapDocument, MindmapElement } from "../model/document"
import type { MindmapChangedNotice } from "../model/live-revision"
import type { MindmapOp } from "../model/ops"

import { useMindmapEditor, type MindmapEditor } from "./useMindmapEditor"

const ID = "map-1"

const mocks = vi.hoisted(() => ({
  applyMindmapOps: vi.fn(),
  restoreMindmap: vi.fn(),
}))

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  applyMindmapOps: mocks.applyMindmapOps,
  restoreMindmap: mocks.restoreMindmap,
}))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

function node(id: string, text = id): MindmapElement {
  return { id, kind: "node", content: { $type: "text", text } }
}

function document(revision: number, text: string): MindmapDocument {
  return { id: ID, title: "Draft", revision, elements: [node("a", text)], edges: [] }
}

const MOVE: MindmapOp = { op: "set", id: "a", t: "renamed" }

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

function applied(revision: number, baseRevision: number): EditOutcome {
  const result: MindmapOpsResult = {
    revision,
    baseRevision,
    createdIds: {},
    deletedCount: 0,
    undo: { elements: [node("a")] },
    redo: { elements: [node("a", "renamed")] },
    order: { elements: ["a"], edges: [] },
  }
  return { status: "applied", result }
}

function restored(revision: number, baseRevision: number): { status: "applied"; result: MindmapRestoreResult } {
  return { status: "applied", result: { revision, baseRevision, order: { elements: ["a"], edges: [] } } }
}

function notice(revision: number): void {
  const data: MindmapChangedNotice = { mapId: ID, revision, baseRevision: revision - 1, kind: "edited" }
  notifySubscribers({ type: EventType.MindmapChanged, data })
}

let client: QueryClient
let container: HTMLElement
let root: Root
let editor: MindmapEditor
let refetch: ReturnType<typeof deferred<MindmapDocument>>
let fetches: number

function Harness() {
  const query = useQuery({
    queryKey: mapKey(ID),
    queryFn: () => {
      fetches += 1
      return fetches === 1 ? Promise.resolve(document(5, "a")) : refetch.promise
    },
  })
  editor = useMindmapEditor(ID, query.data?.revision)
  return null
}

function cached(): MindmapDocument | undefined {
  return client.getQueryData<MindmapDocument>(mapKey(ID))
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

beforeEach(async () => {
  vi.clearAllMocks()
  resetSubscribersForTests()
  fetches = 0
  refetch = deferred<MindmapDocument>()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  container = window.document.createElement("div")
  window.document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <Harness />
        </QueryClientProvider>
      </StrictMode>,
    )
  })
  await settle()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  client.clear()
  resetSubscribersForTests()
})

async function sendHeldWrite(): Promise<ReturnType<typeof deferred<EditOutcome>>> {
  const answer = deferred<EditOutcome>()
  mocks.applyMindmapOps.mockReturnValue(answer.promise)
  await act(async () => {
    void editor.apply([MOVE], { label: "Move" })
  })
  await settle()
  expect(mocks.applyMindmapOps).toHaveBeenCalledWith(ID, 5, [MOVE])
  return answer
}

async function overtake(): Promise<void> {
  await act(async () => {
    notice(6)
    notice(7)
  })
  await settle()
  expect(editor.reloaded).toBe(true)
  expect(editor.canUndo).toBe(false)
  expect(fetches).toBe(2)
  expect(cached()!.revision).toBe(5)
}

describe("a write whose answer lands after the map was reloaded", () => {
  it("is neither folded nor recorded, and leaves the reload notice up", async () => {
    const answer = await sendHeldWrite()
    await overtake()

    await act(async () => {
      answer.resolve(applied(6, 5))
    })
    await settle()

    expect(editor.reloaded).toBe(true)
    expect(editor.canUndo).toBe(false)
    expect(cached()!.revision).toBe(5)

    await act(async () => {
      refetch.resolve(document(7, "external"))
    })
    await settle()

    expect(cached()!.revision).toBe(7)
    expect(editor.canUndo).toBe(false)
    expect(editor.reloaded).toBe(true)
  })

  it("is refused when the refetch arrives first", async () => {
    const answer = await sendHeldWrite()
    await overtake()

    await act(async () => {
      refetch.resolve(document(7, "external"))
    })
    await settle()
    expect(cached()!.revision).toBe(7)

    await act(async () => {
      answer.resolve(applied(6, 5))
    })
    await settle()

    expect(editor.canUndo).toBe(false)
    expect(editor.reloaded).toBe(true)
    expect(cached()!.revision).toBe(7)
  })

  it("does not put the dropped stack back when the overtaken write was an undo", async () => {
    mocks.applyMindmapOps.mockResolvedValue(applied(6, 5))
    await act(async () => {
      await editor.apply([MOVE], { label: "Move" })
    })
    await settle()
    expect(editor.canUndo).toBe(true)
    expect(cached()!.revision).toBe(6)

    const answer = deferred<ReturnType<typeof restored>>()
    mocks.restoreMindmap.mockReturnValue(answer.promise)
    await act(async () => {
      editor.undo()
    })
    await settle()
    expect(mocks.restoreMindmap).toHaveBeenCalledWith(ID, 6, expect.anything())

    await act(async () => {
      notice(7)
      notice(8)
    })
    await settle()
    expect(editor.reloaded).toBe(true)
    expect(editor.canUndo).toBe(false)
    expect(editor.canRedo).toBe(false)

    await act(async () => {
      answer.resolve(restored(7, 6))
    })
    await settle()

    expect(editor.canRedo).toBe(false)
    expect(editor.canUndo).toBe(false)
    expect(editor.reloaded).toBe(true)
    expect(cached()!.revision).toBe(6)
  })
})
