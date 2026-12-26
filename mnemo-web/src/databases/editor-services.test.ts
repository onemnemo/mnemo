import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { apiFetch, apiFetchResponse, ApiError } from "@/api/client"
import { queryClient } from "@/app/query-client"
import { resetSubscribersForTests } from "@/events/subscribers"
import { useI18nStore } from "@/i18n/store"
import { useSettingsStore } from "@/settings/store"
import { useDialogStore } from "@/stores/dialog"
import { useToastStore } from "@/stores/toast"

import { EditorState, TextSelection } from "prosemirror-state"

import { noteListKey } from "@/notes/api"
import { createEditorSchema } from "@/notes/editor/schema"
import { insertDatabaseInline } from "@/notes/editor/blocks/slash-insert"
import { registerOpenNote } from "@/notes/save/open-note"
import { resolveServices } from "@/notes/editor/view/nodeviews"

import * as api from "./api"
import { createDatabaseBlockServices, createDatabaseCreateServices } from "./editor-services"
import { clearFresh, isFresh } from "./fresh"
import { newDatabasePage } from "./new-database"

const navigate = vi.hoisted(() => vi.fn())
vi.mock("@/app/router", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/app/router")>()), navigate }))

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  createDatabase: vi.fn(),
}))

// Only the network calls are mocked. Reads use the real query options.
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  apiFetch: vi.fn(),
  apiFetchResponse: vi.fn(),
}))

const EN = {
  NotesEditor: {
    DatabaseSyncOnToast: "Sync is on.",
    DatabaseUntitled: "Untitled database",
    DatabaseDeleteTitle: "Delete {name}?",
    DatabasesDeleteTitle: "Delete {count} databases?",
  },
  Trash: { DeletedOneFormat: "Moved {0} to the trash", DeletedManyFormat: "Moved {0} items to the trash" },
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
  it("makes an inline database held by the open note and gives back its id", async () => {
    vi.mocked(api.createDatabase).mockResolvedValue(created("db-9", "note-1"))
    expect(await createDatabaseCreateServices("note-1").createInline()).toBe("db-9")
    expect(isFresh("db-9")).toBe(true)
    clearFresh("db-9")
    expect(api.createDatabase).toHaveBeenCalledWith({ placement: "inline", hostNoteId: "note-1" })
  })

  it("makes a page database under the open note and gives back the new note's id", async () => {
    vi.mocked(api.createDatabase).mockResolvedValue(created("db-9", "note-new"))
    expect(await createDatabaseCreateServices("note-1").createPage()).toBe("note-new")
    expect(isFresh("db-9")).toBe(false)
    expect(api.createDatabase).toHaveBeenCalledWith({ placement: "page", parentNoteId: "note-1" })
  })

  it("makes a database page in a folder from a New menu and opens it", async () => {
    vi.mocked(api.createDatabase).mockResolvedValue(created("db-9", "note-new"))
    await newDatabasePage("folder-1")
    expect(api.createDatabase).toHaveBeenCalledWith({ placement: "page", folderId: "folder-1" })
    expect(navigate).toHaveBeenCalledWith("notes", "note-new")
  })

  it("says why a New menu made no database, and opens nothing", async () => {
    navigate.mockClear()
    vi.mocked(api.createDatabase).mockRejectedValue(new ApiError("sync", 403, "databases_sync_on"))
    await newDatabasePage(null)
    expect(toastTitles()).toEqual(["Sync is on."])
    expect(navigate).not.toHaveBeenCalled()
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

describe("deleting and copying with the block", () => {
  const services = createDatabaseBlockServices("note-1")
  const calls: string[] = []
  let databases: Record<string, unknown>
  let trash: (id: string) => Promise<unknown>
  let stop: () => void

  const text = { id: "p", name: "Notes", type: "text" }
  const taken = (id: string) => ({ batchId: `batch-${id}`, entries: [{ id: `e-${id}`, title: id }], skippedCount: 0 })

  beforeEach(() => {
    calls.length = 0
    databases = {}
    trash = (id) => Promise.resolve(taken(id))
    useDialogStore.setState({ queue: [] })
    stop = registerOpenNote("note-1", async () => void calls.push("save"))
    vi.mocked(apiFetch).mockImplementation(async (path, init) => {
      const [, , id, verb] = path.split("/")
      if (init?.method !== "POST") {
        if (!(id in databases)) throw new ApiError("gone", 404, "unknown_database")
        return databases[id] as never
      }
      calls.push(`${verb} ${id}`)
      if (path.startsWith("/trash/batches/")) return { pendingCount: 0 } as never
      if (verb === "duplicate") return { id: `${id}-copy` } as never
      return (await trash(id)) as never
    })
  })

  afterEach(() => stop())

  const blocks = (putBack: () => boolean = () => true, isBack: (id: string) => boolean = () => false) => ({ putBack, isBack })

  /** Confirms the dialog and returns its title, or null if no dialog showed. */
  async function ask(...ids: string[]): Promise<string | null> {
    const answer = services.confirmDelete(ids)
    await new Promise((resolve) => setTimeout(resolve, 0))
    const [request] = useDialogStore.getState().queue
    if (request) useDialogStore.getState().settle(request.id, true)
    expect(await answer).toBe(true)
    return request?.title ?? null
  }

  it("asks by name, and once for several", async () => {
    databases = {
      a: databaseDto({ id: "a", hostNoteId: "note-1", properties: [text] }),
      b: databaseDto({ id: "b", hostNoteId: "note-1", title: "", properties: [text] }),
    }
    expect(await ask("a")).toBe("Delete Books?")
    expect(await ask("b")).toBe("Delete Untitled database?")
    expect(await ask("a", "b")).toBe("Delete 2 databases?")
  })

  it("does not ask about an empty, foreign or missing database", async () => {
    databases = {
      empty: databaseDto({ hostNoteId: "note-1", properties: [{ ...text, type: "title" }, { ...text, id: "q", deleted: true }] }),
      other: databaseDto({ hostNoteId: "note-2", properties: [text] }),
    }
    vi.mocked(apiFetchResponse).mockImplementation(async () => rowsResponse([rowDto("r", "")], 1))
    queryClient.setQueryData(noteListKey, [{ id: "r", isEmpty: true, tags: [] }])
    expect(await ask("empty", "other", "gone")).toBeNull()

    vi.mocked(apiFetchResponse).mockImplementation(async () => rowsResponse([rowDto("r", ""), rowDto("s", "Dune")], 2))
    expect(await ask("empty")).toBe("Delete Books?")
  })

  it("asks about a database whose only content is on untitled row pages", async () => {
    databases = { empty: databaseDto({ hostNoteId: "note-1", properties: [{ ...text, type: "title" }] }) }
    vi.mocked(apiFetchResponse).mockImplementation(async () => rowsResponse([rowDto("r", ""), rowDto("s", "")], 2))
    queryClient.setQueryData(noteListKey, [{ id: "r", isEmpty: true, tags: [] }, { id: "s", isEmpty: false }])
    expect(await ask("empty")).toBe("Delete Books?")

    queryClient.setQueryData(noteListKey, [{ id: "r", isEmpty: true, tags: [] }, { id: "s", isEmpty: true, tags: [] }])
    expect(await ask("empty")).toBeNull()

    for (const mark of [{ emoji: "📌" }, { cover: "color:blue" }, { tags: ["later"] }]) {
      queryClient.setQueryData(noteListKey, [{ id: "r", isEmpty: true, tags: [] }, { id: "s", isEmpty: true, tags: [], ...mark }])
      expect(await ask("empty")).toBe("Delete Books?")
    }

    // The note list read fails here. The row pages may have text.
    queryClient.removeQueries({ queryKey: noteListKey })
    expect(await ask("empty")).toBe("Delete Books?")
  })

  it("asks when the database cannot be read", async () => {
    vi.mocked(apiFetch).mockRejectedValue(new ApiError("boom", 500, "database_failed"))
    expect(await ask("a")).toBe("Delete Untitled database?")
  })

  it("puts the blocks back and stops copying when the editor cannot save", async () => {
    stop()
    stop = registerOpenNote("note-1", async () => ({ status: "failed", error: new Error("offline") }))
    const putBack = vi.fn(() => true)
    await services.moveToTrash(["a"], blocks(putBack))
    await expect(services.copy(["a"])).rejects.toBeInstanceOf(Error)
    expect(putBack).toHaveBeenCalledOnce()
    expect(calls).toEqual([])
    expect(toastTitles()).toContain("That change could not be saved")
  })

  it("refuses to decide whether another host still shows a block if its save failed", async () => {
    databases = { a: databaseDto({ hostNoteId: "note-2" }) }
    const stopOther = registerOpenNote("note-2", async () => ({ status: "conflict", ver: 5 }))
    try {
      await expect(services.shownElsewhere(["a"])).rejects.toBeInstanceOf(Error)
      expect(toastTitles()).toContain("That change could not be saved")
    } finally {
      stopOther()
    }
  })

  it("saves the note before it moves the databases, and offers one undo", async () => {
    await services.moveToTrash(["a", "b"], blocks())
    expect(calls).toEqual(["save", "trash a", "trash b"])
    expect(toastTitles()).toEqual(["Moved 2 items to the trash"])
  })

  it("undoes by putting the blocks back", async () => {
    const putBack = vi.fn(() => true)
    await services.moveToTrash(["a"], blocks(putBack))
    calls.length = 0
    useToastStore.getState().toasts[0].primary!.onClick()
    expect(putBack).toHaveBeenCalledOnce()
    expect(calls).toEqual([])
  })

  it("saves the note and reads the lists again when a block is back", async () => {
    const invalidate = vi.spyOn(queryClient, "invalidateQueries")
    await services.returned()
    expect(calls).toEqual(["save"])
    expect(invalidate).toHaveBeenCalled()
    invalidate.mockRestore()
  })

  it("saves again and offers no undo when every block came back on the way", async () => {
    let back = false
    trash = (id) => {
      back = true
      return Promise.resolve(taken(id))
    }
    await services.moveToTrash(["a", "b"], blocks(undefined, () => back))
    expect(calls).toEqual(["save", "trash a", "save"])
    expect(toastTitles()).toEqual([])
  })

  it("still takes the others when one block came back on the way", async () => {
    await services.moveToTrash(["a", "b", "c"], blocks(undefined, (id) => id === "b"))
    expect(calls).toEqual(["save", "trash a", "trash c", "save"])
    expect(toastTitles()).toHaveLength(1)
  })

  it("restores from Trash instead when the note is closed", async () => {
    await services.moveToTrash(["a"], blocks(() => false))
    calls.length = 0
    useToastStore.getState().toasts[0].primary!.onClick()
    await vi.waitFor(() => expect(calls).toEqual(["batch-a batches"]))
  })

  it("skips a missing database and says nothing when none was taken", async () => {
    trash = async (id) => {
      if (id === "gone") throw new ApiError("gone", 404, "unknown_database")
      return id === "empty" ? { batchId: "", entries: [], skippedCount: 0 } : taken(id)
    }
    await services.moveToTrash(["empty"], blocks())
    expect(toastTitles()).toEqual([])
    await services.moveToTrash(["gone", "a"], blocks())
    expect(toastTitles()).toEqual(["Moved a to the trash"])
  })

  it("puts the blocks back when a database could not be moved", async () => {
    trash = () => Promise.reject(new ApiError("boom", 500, "database_failed"))
    const putBack = vi.fn(() => true)
    await services.moveToTrash(["a", "b"], blocks(putBack))
    expect(putBack).toHaveBeenCalledOnce()
    expect(toastTitles()).toEqual(["That change could not be saved"])
  })

  it("copies into the open note, and says why when it is refused", async () => {
    expect([...(await services.copy(["a", "b"]))]).toEqual([["a", "a-copy"], ["b", "b-copy"]])
    expect(vi.mocked(apiFetch).mock.calls[0][1]?.body).toBe('{"hostNoteId":"note-1"}')

    vi.mocked(apiFetch).mockRejectedValue(new ApiError("sync", 403, "databases_sync_on"))
    await expect(services.copy(["a"])).rejects.toBeInstanceOf(ApiError)
    expect(toastTitles()).toEqual(["Sync is on."])
  })

  it("keeps the id of a database that no longer exists", async () => {
    vi.mocked(apiFetch).mockRejectedValue(new ApiError("gone", 404, "unknown_database"))
    expect([...(await services.copy(["a"]))]).toEqual([["a", "a"]])
    expect(toastTitles()).toEqual([])
  })

  it("finds a database another note shows, and not one held here, dropped or gone", async () => {
    databases = {
      other: databaseDto({ hostNoteId: "note-2" }),
      here: databaseDto({ hostNoteId: "note-1" }),
      dropped: databaseDto({ hostNoteId: "note-2", isLive: false }),
    }
    expect([...(await services.shownElsewhere(["other", "here", "dropped", "gone"]))]).toEqual(["other"])
    expect(calls).toEqual([])
  })

  it("saves the host note before checking for the block", async () => {
    databases = { a: databaseDto({ hostNoteId: "note-2" }) }
    const stopOther = registerOpenNote("note-2", async () => {
      databases = { a: databaseDto({ hostNoteId: "note-2", isLive: false }) }
    })
    expect([...(await services.shownElsewhere(["a"]))]).toEqual([])
    stopOther()
  })

  it("saves the host even if its stored body has no block yet", async () => {
    databases = { a: databaseDto({ hostNoteId: "note-2", isLive: false }) }
    const stopOther = registerOpenNote("note-2", async () => {
      databases = { a: databaseDto({ hostNoteId: "note-2" }) }
    })
    expect([...(await services.shownElsewhere(["a"]))]).toEqual(["a"])
    stopOther()
  })

  it("reports that the check failed", async () => {
    vi.mocked(apiFetch).mockRejectedValue(new ApiError("boom", 500, "database_failed"))
    await expect(services.shownElsewhere(["a"])).rejects.toBeInstanceOf(ApiError)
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

    vi.mocked(api.createDatabase).mockRejectedValueOnce(new ApiError("sync", 403, "databases_sync_on"))
    await insertDatabaseInline(state, dispatch, { services, currentState: () => state })

    expect(dispatch).not.toHaveBeenCalled()
    expect(toastTitles()).toEqual(["Sync is on."])
  })
})
