import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { apiFetch, apiFetchResponse, ApiError } from "@/api/client"
import { queryClient } from "@/app/query-client"
import { getPageOrigin } from "@/events/origin"
import { EventType } from "@/events/types"
import { notifySubscribers, resetSubscribersForTests } from "@/events/subscribers"
import { useI18nStore } from "@/i18n/store"
import { useSettingsStore } from "@/settings/store"
import { useToastStore } from "@/stores/toast"

import { EditorState, TextSelection } from "prosemirror-state"

import { createEditorSchema } from "@/notes/editor/schema"
import { insertDatabaseInline } from "@/notes/editor/blocks/slash-insert"
import { resolveServices } from "@/notes/editor/view/nodeviews"

import * as api from "./api"
import { createDatabaseCreateServices, databaseReadServices } from "./editor-services"

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  createDatabase: vi.fn(),
}))

// The reads go through the real query options, so the network edge is what stands in.
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  apiFetch: vi.fn(),
  apiFetchResponse: vi.fn(),
}))

const EN = {
  NotesEditor: {
    DatabaseCreationOffToast: "Databases are off.",
    DatabaseSyncOnToast: "Sync is on.",
  },
  App: { MutationErrorTitle: "That change could not be saved" },
}

function created(id: string, hostNoteId: string) {
  return { database: { id }, hostNoteId, rows: [] } as never
}

function toastTitles(): string[] {
  return useToastStore.getState().toasts.map((toast) => toast.title)
}

function databaseDto(overrides: Record<string, unknown> = {}) {
  return {
    id: "db-1",
    title: "Books",
    placement: "inline",
    hostNoteId: "n",
    isLive: true,
    properties: [],
    views: [{ id: "v", layout: "board" }],
    createdAt: "",
    updatedAt: "",
    ...overrides,
  }
}

beforeEach(() => {
  useI18nStore.setState({ language: "en", bundle: EN })
  useToastStore.setState({ toasts: [] })
  vi.mocked(api.createDatabase).mockReset()
  vi.mocked(apiFetch).mockReset()
  vi.mocked(apiFetchResponse).mockReset()
  queryClient.clear()
})

function rowsResponse(rows: unknown[], total: number): Response {
  return new Response(JSON.stringify(rows), { headers: { "X-Total-Count": String(total) } })
}

const rowDto = (noteId: string, title: string) => ({
  noteId,
  title,
  emoji: null,
  createdAt: null,
  modifiedAt: null,
  updatedAt: "2026-01-01T00:00:00+00:00",
  sortKey: "a",
  values: {},
  held: false,
})

afterEach(() => {
  resetSubscribersForTests()
  useSettingsStore.setState({ values: {} })
  useI18nStore.setState({ bundle: {} })
})

describe("creation", () => {
  it("follows the developer mode setting live", () => {
    const services = createDatabaseCreateServices("note-1")
    expect(services.creationAllowed()).toBe(false)
    useSettingsStore.setState({ values: { "App.DeveloperMode": true } })
    expect(services.creationAllowed()).toBe(true)
    useSettingsStore.setState({ values: { "App.DeveloperMode": false } })
    expect(services.creationAllowed()).toBe(false)
  })

  it("makes an inline database held by the open note and gives back its id", async () => {
    vi.mocked(api.createDatabase).mockResolvedValue(created("db-9", "note-1"))
    expect(await createDatabaseCreateServices("note-1").createInline()).toBe("db-9")
    expect(api.createDatabase).toHaveBeenCalledWith({ placement: "inline", hostNoteId: "note-1" })
  })

  it("makes a page database under the open note and gives back the new note's id", async () => {
    vi.mocked(api.createDatabase).mockResolvedValue(created("db-9", "note-new"))
    expect(await createDatabaseCreateServices("note-1").createPage()).toBe("note-new")
    expect(api.createDatabase).toHaveBeenCalledWith({ placement: "page", parentNoteId: "note-1" })
  })

  it("shows the creation-off toast and rejects when developer mode is off", async () => {
    vi.mocked(api.createDatabase).mockRejectedValue(new ApiError("off", 403, "databases_creation_off"))
    await expect(createDatabaseCreateServices("note-1").createInline()).rejects.toBeInstanceOf(ApiError)
    expect(toastTitles()).toEqual(["Databases are off."])
  })

  it("shows the sync toast and rejects when sync is on", async () => {
    vi.mocked(api.createDatabase).mockRejectedValue(new ApiError("sync", 403, "databases_sync_on"))
    await expect(createDatabaseCreateServices("note-1").createPage()).rejects.toBeInstanceOf(ApiError)
    expect(toastTitles()).toEqual(["Sync is on."])
  })

  it("shows the general failure toast for any other failure", async () => {
    vi.mocked(api.createDatabase).mockRejectedValue(new ApiError("boom", 500, "database_failed"))
    await expect(createDatabaseCreateServices("note-1").createInline()).rejects.toBeInstanceOf(ApiError)
    expect(toastTitles()).toEqual(["That change could not be saved"])
  })
})

describe("a refused create through the slash row", () => {
  it("inserts nothing and shows the toast that matches the refusal", async () => {
    const { schema } = createEditorSchema()
    const doc = schema.nodes.doc.create(null, [schema.nodes.paragraph.create(null, schema.nodes.line.create())])
    const state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, 2) })
    const services = resolveServices({ databaseCreation: createDatabaseCreateServices("note-1") })
    const dispatch = vi.fn()

    vi.mocked(api.createDatabase).mockRejectedValueOnce(new ApiError("off", 403, "databases_creation_off"))
    await insertDatabaseInline(state, dispatch, { services, currentState: () => state })
    vi.mocked(api.createDatabase).mockRejectedValueOnce(new ApiError("sync", 403, "databases_sync_on"))
    await insertDatabaseInline(state, dispatch, { services, currentState: () => state })

    expect(dispatch).not.toHaveBeenCalled()
    expect(toastTitles()).toEqual(["Databases are off.", "Sync is on."])
  })
})

describe("reads", () => {
  it("gives the database with its views in stored order", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      databaseDto({ views: [{ id: "v", name: "Shelf", layout: "board" }, { id: "w", name: "All", layout: "table" }] }),
    )
    expect(await databaseReadServices.get("db-1")).toEqual({
      id: "db-1",
      title: "Books",
      placement: "inline",
      views: [
        { id: "v", name: "Shelf", layout: "board" },
        { id: "w", name: "All", layout: "table" },
      ],
    })
  })

  it("reads a view with no name or layout as empty strings, and leaves out one it cannot make sense of", async () => {
    vi.mocked(apiFetch).mockResolvedValue(databaseDto({ views: ["not a view", { name: "no id" }, { id: "v" }] }))
    expect((await databaseReadServices.get("db-1"))?.views).toEqual([{ id: "v", name: "", layout: "" }])
  })

  it("gives the views in the order of their order keys, ties in stored order", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      databaseDto({
        views: [
          { id: "c", name: "Third", layout: "list", order: "b" },
          { id: "a", name: "First", layout: "table", order: "a0" },
          { id: "b", name: "Second", layout: "board", order: "a0" },
        ],
      }),
    )
    expect((await databaseReadServices.get("db-1"))?.views.map((view) => view.id)).toEqual(["a", "b", "c"])
  })

  it("keeps the first of two views that share an id", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      databaseDto({ views: [{ id: "v", name: "First", layout: "table" }, { id: "v", name: "Second", layout: "board" }] }),
    )
    expect((await databaseReadServices.get("db-1"))?.views).toEqual([{ id: "v", name: "First", layout: "table" }])
  })

  it("gives null for a database this device does not have, and rethrows any other failure", async () => {
    vi.mocked(apiFetch).mockRejectedValueOnce(new ApiError("gone", 404, "unknown_database"))
    expect(await databaseReadServices.get("db-1")).toBeNull()
    vi.mocked(apiFetch).mockRejectedValueOnce(new ApiError("down", 500))
    await expect(databaseReadServices.get("db-1")).rejects.toBeInstanceOf(ApiError)
  })

  it("asks for the limit it is given and gives back the rows and the total", async () => {
    vi.mocked(apiFetchResponse).mockResolvedValue(rowsResponse([rowDto("r1", "Dune")], 80))
    expect(await databaseReadServices.firstRows("db-1", 50)).toEqual({ rows: [{ noteId: "r1", title: "Dune" }], total: 80 })
    expect(apiFetchResponse).toHaveBeenCalledWith("/databases/db-1/rows?limit=50")
  })

  it("gives no rows for a database that is gone", async () => {
    vi.mocked(apiFetchResponse).mockRejectedValue(new ApiError("gone", 404))
    expect(await databaseReadServices.firstRows("db-1", 50)).toEqual({ rows: [], total: 0 })
  })

  it("answers blocks that ask for the same database together with one request", async () => {
    vi.mocked(apiFetch).mockResolvedValue(databaseDto())
    vi.mocked(apiFetchResponse).mockImplementation(() => Promise.resolve(rowsResponse([rowDto("r1", "Dune")], 1)))

    await Promise.all([
      databaseReadServices.get("db-1"),
      databaseReadServices.get("db-1"),
      databaseReadServices.firstRows("db-1", 50),
      databaseReadServices.firstRows("db-1", 50),
    ])

    expect(apiFetch).toHaveBeenCalledTimes(1)
    expect(apiFetchResponse).toHaveBeenCalledTimes(1)
  })

  it("reads again on every call, so a refetch after a notice is never answered from the cache", async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(databaseDto({ title: "Books" }))
      .mockResolvedValueOnce(databaseDto({ title: "Reading" }))
    expect((await databaseReadServices.get("db-1"))?.title).toBe("Books")
    expect((await databaseReadServices.get("db-1"))?.title).toBe("Reading")
  })

  it("keeps a row page per limit, under the database's own key", async () => {
    vi.mocked(apiFetchResponse).mockImplementation(() => Promise.resolve(rowsResponse([], 0)))
    await databaseReadServices.firstRows("db-1", 50)
    await databaseReadServices.firstRows("db-1", 10)
    expect(apiFetchResponse).toHaveBeenCalledTimes(2)
    expect(queryClient.getQueryData(api.databaseRowsPageKey("db-1", 50))).toBeDefined()
    expect(queryClient.getQueryData(api.databaseRowsPageKey("db-1", 10))).toBeDefined()

    await api.invalidateDatabase(queryClient, "db-1")
    expect(queryClient.getQueryState(api.databaseRowsPageKey("db-1", 50))?.isInvalidated).toBe(true)
  })

  it("shares the database record with the database page", async () => {
    vi.mocked(apiFetch).mockResolvedValue(databaseDto())
    await databaseReadServices.get("db-1")
    expect(queryClient.getQueryData(api.databaseKey("db-1"))).toMatchObject({ id: "db-1" })
  })
})

describe("subscribing", () => {
  const notice = (scope: string) => ({ type: EventType.LibraryChanged, data: { scope, origins: [], unknown: false } }) as never
  const noteNotice = (noteId: string, kind = "metadata") =>
    ({ type: EventType.NoteChanged, data: { noteId, ver: 2, kind, origin: null } }) as never
  const shown = (noteId: string) => noteId === "row-1"

  it("calls back for the databases scope and for a reconnect, and for nothing else", () => {
    const listener = vi.fn()
    const off = databaseReadServices.subscribe(listener, shown)
    notifySubscribers(notice("library"))
    notifySubscribers(notice("flashcards"))
    notifySubscribers(notice("notes"))
    expect(listener).not.toHaveBeenCalled()
    notifySubscribers(notice("databases"))
    expect(listener).toHaveBeenCalledTimes(1)
    notifySubscribers({ type: EventType.Reconnected, data: {} } as never)
    expect(listener).toHaveBeenCalledTimes(2)

    off()
    notifySubscribers(notice("databases"))
    notifySubscribers(noteNotice("row-1"))
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it("makes no read for the save of a note that is not a shown row", () => {
    const listener = vi.fn()
    databaseReadServices.subscribe(listener, shown)
    notifySubscribers(noteNotice("other-note", "content"))
    notifySubscribers(notice("notes"))
    expect(listener).not.toHaveBeenCalled()
  })

  it("makes one read for a rename or a trash of a shown row note", () => {
    const listener = vi.fn()
    databaseReadServices.subscribe(listener, shown)
    notifySubscribers(noteNotice("row-1", "metadata"))
    expect(listener).toHaveBeenCalledTimes(1)
    notifySubscribers(noteNotice("row-1", "deleted"))
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it("reads again for a note change this window made itself, as a rename here must show", () => {
    const listener = vi.fn()
    databaseReadServices.subscribe(listener, shown)
    notifySubscribers({
      type: EventType.NoteChanged,
      data: { noteId: "row-1", ver: 2, kind: "metadata", origin: getPageOrigin() },
    } as never)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
