/**
 * Mounts a database view under StrictMode against a mocked host, for the board and list tests. The host
 * answers each route the way the real one does for the fields the views read, including `previous`, so
 * the history records what the real app records.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { readFileSync } from "node:fs"
import path from "node:path"
import { act, StrictMode, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { vi } from "vitest"

import type { DatabaseDto, DatabaseRowDto } from "@/api/types"
import { DialogHost } from "@/components/shell/DialogHost"
import { getTopLayer } from "@/components/shell/top-layer"
import { useI18nStore } from "@/i18n/store"
import { useDialogStore } from "@/stores/dialog"

import { databaseKey, databaseRowsKey, rowFromDto } from "../api"
import { resetHistoryForTests } from "../history"
import { resetRowsCacheForTests } from "../rows-cache"
import { DatabaseView } from "../table/DatabaseView"

const EN_BUNDLE = JSON.parse(readFileSync(path.resolve("../Mnemo.Infrastructure/Languages/en.json"), "utf8")) as Record<string, Record<string, string>>

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

export const STAMP = "2026-12-05T08:00:00.0000000+00:00"
const LATER = "2026-12-05T09:00:00.0000000+00:00"

export interface Call {
  url: string
  method: string
  body: unknown
}

export function rowDto(index: number, values: Record<string, unknown> = {}, title = `Row ${String(index)}`): DatabaseRowDto {
  return {
    noteId: `r${String(index)}`,
    title,
    emoji: null,
    createdAt: STAMP,
    modifiedAt: null,
    updatedAt: STAMP,
    sortKey: String(index).padStart(6, "0"),
    values,
    held: false,
  }
}

export const created = (noteId = "n1"): DatabaseRowDto => ({ ...rowDto(9), noteId, title: "", sortKey: "000001a" })

type Json = Record<string, unknown>

export class ViewHarness {
  root: Root | null = null
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0, staleTime: Infinity, gcTime: Infinity } } })
  host = document.createElement("div")
  fetchMock: ReturnType<typeof vi.fn> = vi.fn()
  dto: DatabaseDto | null = null
  rows: DatabaseRowDto[] = []
  /** Answers a write before the defaults do; return undefined to fall through. */
  override: ((url: string, method: string, body: Json) => unknown) | null = null

  constructor() {
    useI18nStore.setState({ language: "en", bundle: EN_BUNDLE })
    document.body.appendChild(this.host)
  }

  mount(views: object[], options: { editable?: boolean; rows?: DatabaseRowDto[]; props: unknown[]; ui?: ReactNode }) {
    const dto: DatabaseDto = {
      id: "db",
      title: "Reading list",
      placement: "inline",
      hostNoteId: "host",
      isLive: true,
      properties: options.props,
      views,
      createdAt: STAMP,
      updatedAt: STAMP,
    }
    this.dto = dto
    this.rows = options.rows ?? []
    this.client.setQueryData(databaseKey("db"), dto)
    this.client.setQueryData(databaseRowsKey("db"), this.rows.map(rowFromDto))
    this.fetchMock = vi.fn((url: string, init?: RequestInit) => Promise.resolve(this.answer(String(url), init)))
    vi.stubGlobal("fetch", this.fetchMock)
    this.root = createRoot(this.host)
    act(() =>
      this.root!.render(
        <StrictMode>
          <QueryClientProvider client={this.client}>
            {options.ui ?? <DatabaseView databaseId="db" editable={options.editable ?? true} />}
            <DialogHost />
          </QueryClientProvider>
        </StrictMode>,
      ),
    )
  }

  private answer(url: string, init?: RequestInit): Response {
    const method = init?.method ?? "GET"
    const body = (typeof init?.body === "string" ? JSON.parse(init.body) : {}) as Json
    const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { "Content-Type": "application/json" } })
    const dto = this.dto!
    const single = method === "GET" ? /\/rows\/([^/?]+)$/.exec(url) : null
    if (single) {
      const row = this.rows.find((each) => each.noteId === single[1])
      return row ? json(row) : new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: { "Content-Type": "application/json" } })
    }
    const note = (row: DatabaseRowDto) => ({ id: row.noteId, title: row.title, emoji: row.emoji, ver: 1, databaseId: "db", tags: [] })
    const noteId = method === "GET" ? /\/notes\/([^/?]+)$/.exec(url)?.[1] : undefined
    const noteRow = this.rows.find((each) => each.noteId === noteId)
    if (noteRow) return json({ ...note(noteRow), content: "", blocks: [] })
    if (method === "GET" && /\/notes$/.test(url)) return json(this.rows.map(note))
    if (/\/proofing\/status/.test(url)) return json({ enabled: false, active: [], languages: [], personalWordCount: 0 })
    if (method === "GET") return json(/\/databases\/db$/.test(url) ? dto : /\/rows$/.test(url) ? this.rows : {})
    const special = this.override?.(url, method, body)
    if (special !== undefined) return json(special)
    if (/\/rows\/trash$/.test(url)) {
      const ids = (body.noteIds as string[] | undefined) ?? []
      return json({ action: { batchId: "b1", entries: ids.map((id) => ({ id: `e-${id}`, itemId: id })), skippedCount: 0 }, skipped: [] })
    }
    if (/\/rows$/.test(url) && method === "POST") {
      const made = { ...created(), values: Object.fromEntries(Object.entries((body.cells as Json | undefined) ?? {})) }
      return json(made)
    }
    if (/\/cells\/batch$/.test(url) && method === "POST") {
      const writes = (body.writes as { noteId: string; set?: Json; clear?: string[] }[] | undefined) ?? []
      const changed = writes.flatMap((write) => {
        const row = this.rows.find((each) => each.noteId === write.noteId)
        if (!row) return []
        const values: Json = { ...row.values, ...write.set }
        for (const id of write.clear ?? []) delete values[id]
        return [{ ...row, values }]
      })
      this.rows = this.rows.map((row) => changed.find((each) => each.noteId === row.noteId) ?? row)
      return json({ rows: changed, created: [], previous: [], skipped: [] })
    }
    const restore = /\/rows\/([^/]+)\/position\/restore$/.exec(url)
    if (restore) {
      const row = this.rows.find((each) => each.noteId === restore[1]) ?? rowDto(0)
      const viewId = body.viewId as string
      const now = row.orders?.[viewId] ?? null
      if (now !== (body.expect ?? null)) {
        return new Response(JSON.stringify({ error: "database_row_moved" }), { status: 409, headers: { "Content-Type": "application/json" } })
      }
      const orders: Record<string, string> = { ...row.orders }
      if (typeof body.set === "string") orders[viewId] = body.set
      else delete orders[viewId]
      const placed = { ...row, orders }
      this.rows = this.rows.map((each) => (each.noteId === row.noteId ? placed : each))
      return json({ row: placed, previousKey: now })
    }
    const rowPath = /\/rows\/([^/]+)\/(duplicate|position|cells)$/.exec(url)
    if (rowPath) {
      const row = this.rows.find((each) => each.noteId === rowPath[1]) ?? rowDto(0)
      if (rowPath[2] === "duplicate") return json({ ...rowDto(8), noteId: "copy1" })
      if (rowPath[2] === "position") {
        const viewId = body.viewId as string
        const placed = { ...row, orders: { ...row.orders, [viewId]: `${row.sortKey}m` } }
        this.rows = this.rows.map((each) => (each.noteId === row.noteId ? placed : each))
        return json({ row: placed, previousKey: row.orders?.[viewId] ?? null })
      }
      const set = (body.set as Json | undefined) ?? {}
      const clear = (body.clear as string[] | undefined) ?? []
      const values: Json = { ...row.values, ...set }
      for (const id of clear) delete values[id]
      const previous = [...Object.keys(set), ...clear].map((propertyId) => ({ noteId: row.noteId, propertyId, value: row.values[propertyId] ?? null }))
      this.rows = this.rows.map((each) => (each.noteId === row.noteId ? { ...row, values } : each))
      return json({ ...row, values, previous })
    }
    if (/\/notes\/[^/]+\/title$/.test(url) || /\/notes\/[^/]+$/.test(url)) return json({})
    // The history puts view fields back through the schema restore route.
    if (/\/schema\/restore$/.test(url)) {
      const changes = (body.changes as { kind: string; viewId?: string; set?: Json }[] | undefined) ?? []
      let views = dto.views as Json[]
      const applied: number[] = []
      changes.forEach((change, index) => {
        if (change.kind !== "view") return
        views = views.map((view) => {
          if (view.id !== change.viewId) return view
          const next: Json = { ...view }
          for (const [field, value] of Object.entries(change.set ?? {})) {
            if (value === null) delete next[field]
            else next[field] = value
          }
          return next
        })
        applied.push(index)
      })
      this.dto = { ...dto, views, updatedAt: LATER } as DatabaseDto
      return json({ database: this.dto, applied, skipped: [] })
    }
    // A view edit answers with what the changed fields held, as the host does.
    const viewPath = /\/views\/([^/]+)$/.exec(url)
    if (viewPath && method === "PUT") {
      const views = dto.views as Json[]
      const view = views.find((each) => each.id === viewPath[1]) ?? {}
      const set = (body.set as Json | undefined) ?? {}
      const clear = (body.clear as string[] | undefined) ?? []
      const fields = Object.fromEntries([...Object.keys(set), ...clear].map((field) => [field, view[field] ?? null]))
      const next = { ...view, ...set }
      for (const field of clear) delete next[field]
      this.dto = { ...dto, views: views.map((each) => (each === view ? next : each)), updatedAt: LATER, previous: { views: [{ id: viewPath[1], fields }] } } as DatabaseDto
      return json(this.dto)
    }
    if (/\/properties$/.test(url) && method === "POST") {
      const options = ((body.options as Json[] | undefined) ?? []).map((option, at) => ({ id: `pnew-o${String(at)}`, ...option }))
      const added = { id: "pnew", name: body.name, type: body.type, ...(options.length > 0 ? { config: { options } } : {}) }
      this.dto = { ...dto, properties: [...(dto.properties as Json[]), added], updatedAt: LATER, previous: { addedProperties: ["pnew"] } } as DatabaseDto
      return json(this.dto)
    }
    if (/\/views$/.test(url) && method === "POST") {
      const added = { id: "vnew", name: body.name, layout: body.layout, order: "z" }
      this.dto = { ...dto, views: [...(dto.views as Json[]), added], updatedAt: LATER, previous: { addedViews: ["vnew"] } } as DatabaseDto
      return json(this.dto)
    }
    return json({ ...dto, updatedAt: LATER })
  }

  writes(): Call[] {
    return (this.fetchMock.mock.calls as [string, RequestInit | undefined][])
      .filter(([, init]) => (init?.method ?? "GET") !== "GET")
      .map(([url, init]) => ({ url: String(url), method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined }))
  }

  writesTo(pattern: RegExp): Call[] {
    return this.writes().filter((call) => pattern.test(call.url))
  }

  dispose() {
    act(() => this.root?.unmount())
    this.root = null
    this.host.remove()
    this.client.clear()
    resetRowsCacheForTests()
    resetHistoryForTests()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    useI18nStore.setState({ bundle: {} })
    useDialogStore.setState({ queue: [] })
    for (const child of [...document.body.children]) if (child !== getTopLayer()) child.remove()
    getTopLayer().replaceChildren()
  }
}

export const settle = async () => {
  for (let round = 0; round < 4; round++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

/** Settles until `find` returns an element, so a slow render under load does not fail the test. */
export const found = async <T,>(what: string, find: () => T | null | undefined, timeout = 4000): Promise<T> => {
  const end = Date.now() + timeout
  for (;;) {
    const hit = find()
    if (hit) return hit
    if (Date.now() > end) throw new Error(`${what} did not appear.`)
    await settle()
  }
}

export const pointer = (target: EventTarget, type: string, init: PointerEventInit = {}) =>
  act(() => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...init }))
  })

export const key = (target: EventTarget, name: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

export const click = (target: Element, init: MouseEventInit = {}) =>
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init }))
  })

export const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.textContent?.trim() === label || el.getAttribute("aria-label") === label)

export const menuItem = (label: string) => [...document.querySelectorAll<HTMLElement>("[role^='menuitem']")].find((el) => el.textContent?.trim() === label)
