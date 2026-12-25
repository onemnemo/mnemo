// @vitest-environment jsdom

/** Writing in a row's page beside its database and moving it to the page without losing text. */

import { StrictMode, act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { EditorView } from "prosemirror-view"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { invalidateNote } from "@/notes/api"
import { clearBuilt } from "@/notes/edit/built-note-cache"
import { block, span } from "@/notes/editor/mapper/fixtures"
import { serializeBlocks } from "@/notes/model/wire"
import { saveOpenNotes } from "@/notes/save/open-note"
import { NotePane } from "@/notes/workspace/NotePane"

import { NotePeek } from "./renderers/NotePeek"
import { usePeekStore } from "./store"

const views = vi.hoisted(() => ({ open: [] as unknown[] }))
vi.mock("@/notes/editor/view/mount", async (original) => {
  const real = await original<typeof import("@/notes/editor/view/mount")>()
  return {
    ...real,
    mountEditor: (options: Parameters<typeof real.mountEditor>[0]) => {
      const mounted = real.mountEditor(options)
      views.open.push(mounted.view)
      return mounted
    },
  }
})
vi.mock("@/notes/proofing/useProofing", () => ({ useProofing: () => ({ active: false, paused: false, language: null, languages: [], actions: null, dropWord: () => {} }) }))
vi.mock("@/databases/row/RowPeekHead", () => ({ RowPeekHead: () => null }))
const held = vi.hoisted(() => ({ row: false }))
vi.mock("@/databases/row/use-row", () => ({ useRow: () => ({ status: "ready", row: { held: held.row, title: "Granite", emoji: null }, schema: {} }) }))
// The page's surface is large. What matters here is the text it is opened with.
vi.mock("@/notes/workspace/NoteSurface", () => ({
  NoteSurface: ({ state, ver }: { state: { doc: { textContent: string } }; ver: number }) => (
    <div data-testid="page">{`${String(ver)}:${state.doc.textContent}`}</div>
  ),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root
let client: QueryClient
let stored: { ver: number; text: string }
let saves: number
let releaseSave: (() => void) | null
let holdSaves: boolean
let readStatus: number

const answer = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } })

async function respond(url: string, init?: RequestInit): Promise<Response> {
  if (init?.method === "PUT" || init?.method === "POST") {
    if (!/\/notes\/r1\/content/.test(url)) return answer({ sessionId: "s1" })
    saves += 1
    if (holdSaves) await new Promise<void>((resolve) => (releaseSave = resolve))
    const body = JSON.parse(String(init.body)) as { blocks: unknown }
    stored = { ver: stored.ver + 1, text: JSON.stringify(body.blocks) }
    return answer({ outcome: "Applied", ver: stored.ver })
  }
  if (/\/notes\/r1$/.test(url)) {
    if (readStatus !== 200) return answer({}, readStatus)
    return answer({ id: "r1", sid: "abc123", ver: stored.ver, title: "Granite", content: "", blocks: serializeBlocks([block("Text", [span(stored.text)])]), databaseId: "db", tags: [] })
  }
  return answer([])
}

const settle = async () => {
  for (let i = 0; i < 8; i += 1) await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))
}

let opened = 0
const render = (peek: boolean, page: boolean) =>
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          {page ? <NotePane noteId="r1" /> : null}
          <div data-peek="overlay" tabIndex={-1}>
            <div data-peek-scroll>{peek ? <NotePeek key={opened} noteId="r1" refresh={0} databaseId="db" /> : null}</div>
          </div>
        </QueryClientProvider>
      </StrictMode>,
    ),
  )

const editor = () => host.querySelector<HTMLElement>('.ProseMirror[contenteditable="true"]')
const type = (text: string) => {
  const view = (views.open as EditorView[]).findLast((each) => !each.isDestroyed)!
  act(() => view.dispatch(view.state.tr.insertText(text)))
}

beforeEach(() => {
  views.open.length = 0
  held.row = false
  stored = { ver: 1, text: "" }
  saves = 0
  holdSaves = false
  readStatus = 200
  releaseSave = null
  clearBuilt()
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => respond(String(url), init)))
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

afterEach(async () => {
  releaseSave?.()
  act(() => root.unmount())
  await settle()
  host.remove()
  vi.unstubAllGlobals()
})

describe("a row's page in the side peek", () => {
  it("takes text in an empty page and saves it", async () => {
    render(true, false)
    await settle()
    expect(editor()).not.toBeNull()

    type("Pink feldspar")
    await act(async () => void (await saveOpenNotes()))
    expect(stored.text).toContain("Pink feldspar")
  })

  it("leaves the keys with the panel until the text is clicked", async () => {
    render(true, false)
    await settle()
    expect(editor()!.contains(document.activeElement)).toBe(false)
  })

  it("saves what was typed when it closes", async () => {
    render(true, false)
    await settle()
    type("Quartz")
    render(false, false)
    await settle()
    expect(stored.text).toContain("Quartz")
  })

  it("keeps text not saved yet when the same row is opened again", async () => {
    render(true, false)
    await settle()
    type("Mica")
    opened += 1
    render(true, false)
    await settle()
    expect(editor()?.textContent).toContain("Mica")

    type("!")
    await act(async () => void (await saveOpenNotes()))
    expect(stored.ver).toBe(3)
    expect(stored.text).toContain("Mica")
  })

  it("is read only while the page itself is open, and editable again after", async () => {
    render(true, true)
    await settle()
    expect(host.querySelector('[data-testid="page"]')).not.toBeNull()
    expect(editor()).toBeNull()

    render(true, false)
    await settle()
    expect(editor()).not.toBeNull()
  })

  it("makes the page wait for text still being saved here", async () => {
    render(true, false)
    await settle()
    holdSaves = true
    type("Mica")
    render(true, true)
    await settle()
    expect(saves).toBe(1)
    expect(host.querySelector('[data-testid="page"]')).toBeNull()

    releaseSave!()
    await settle()
    expect(host.querySelector('[data-testid="page"]')?.textContent).toBe("2:Mica")
  })

  it("keeps unsaved text and shows the banner when the row is trashed elsewhere", async () => {
    render(true, false)
    await settle()
    type("Mica")
    held.row = true
    readStatus = 404
    render(true, false)
    await act(async () => void (await invalidateNote(client, "r1")))
    await settle()

    expect(host.querySelector('[data-testid="note-remote-banner"]')?.getAttribute("data-remote")).toBe("deleted")
    expect(host.querySelector(".ProseMirror")?.textContent).toBe("Mica")
  })

  it("closes when the row is deleted and nothing is unsaved", async () => {
    usePeekStore.setState({ item: { kind: "note", id: "r1" }, back: [] })
    render(true, false)
    await settle()
    readStatus = 404
    await act(async () => void (await invalidateNote(client, "r1")))
    await settle()
    expect(usePeekStore.getState().item).toBeNull()
  })

  it("does not take edits for a row in the trash", async () => {
    held.row = true
    render(true, false)
    await settle()
    expect(editor()).toBeNull()
  })
})
